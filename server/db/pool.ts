import dns from "node:dns";
import { Pool, type PoolConfig } from "pg";
import { UserRole } from "../../src/types";
import { isDatabaseConfigured } from "../config/env";

// Prefer IPv4 DNS records on dual-stack hosts (e.g. Render outbound networking does not support IPv6)
if (typeof dns.setDefaultResultOrder === "function") {
  try {
    dns.setDefaultResultOrder("ipv4first");
  } catch {
    // Ignore on runtimes that disallow changing result order
  }
}

export interface DatabaseUrlMetadata {
  configured: boolean;
  host?: string;
  port?: number;
  isDirectSupabaseHost: boolean;
  isSupabasePooler: boolean;
  poolerMode: "session" | "transaction" | "unknown" | "none";
}

export interface DatabaseErrorDiagnostic {
  isDatabaseError: boolean;
  isConnectivityError: boolean;
  isIpv6Unreachable: boolean;
  code: string;
  hint: string;
  publicMessage: string;
}

export interface DatabaseHealthCheckResult {
  connected: boolean;
  configured: boolean;
  host?: string;
  port?: number;
  poolerType?: "session" | "transaction" | "unknown" | "none";
  isDirectSupabaseHost?: boolean;
  latencyMs?: number;
  errorCode?: string;
  hint?: string;
  error?: string;
}

export function inspectDatabaseUrl(
  connectionString: string | undefined = process.env.DATABASE_URL
): DatabaseUrlMetadata {
  const raw = connectionString?.trim();
  if (!raw || !/^postgres(ql)?:\/\//i.test(raw)) {
    return {
      configured: false,
      isDirectSupabaseHost: false,
      isSupabasePooler: false,
      poolerMode: "none",
    };
  }
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const port = parsed.port ? Number(parsed.port) : 5432;
    const isDirectSupabaseHost = /^db\.[^.]+\.supabase\.co$/i.test(host);
    const isSupabasePooler = host.endsWith(".pooler.supabase.com");
    let poolerMode: DatabaseUrlMetadata["poolerMode"] = "none";
    if (isSupabasePooler) {
      if (port === 5432) poolerMode = "session";
      else if (port === 6543) poolerMode = "transaction";
      else poolerMode = "unknown";
    }
    return {
      configured: true,
      host,
      port,
      isDirectSupabaseHost,
      isSupabasePooler,
      poolerMode,
    };
  } catch {
    return {
      configured: true,
      isDirectSupabaseHost: false,
      isSupabasePooler: false,
      poolerMode: "none",
    };
  }
}

export function describeDatabaseError(
  err: unknown,
  connectionString: string | undefined = process.env.DATABASE_URL
): DatabaseErrorDiagnostic {
  const e = err as { code?: string; errno?: string | number; message?: string; address?: string } | null;
  const code = String(e?.code || e?.errno || "").trim();
  const msg = String(e?.message || "").trim();
  const addr = String(e?.address || "");
  const meta = inspectDatabaseUrl(connectionString);

  const isIpv6Unreachable =
    code === "ENETUNREACH" &&
    (addr.includes(":") || msg.includes(":") || /:::0/.test(msg) || meta.isDirectSupabaseHost);

  const connectivityCodes = new Set([
    "ENETUNREACH",
    "EHOSTUNREACH",
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "ENOTFOUND",
    "EAI_AGAIN",
    "57P03", // cannot_connect_now
    "08001", // sqlclient_unable_to_establish_sqlconnection
    "08006", // connection_failure
  ]);

  const isConnectivityError =
    connectivityCodes.has(code) ||
    /ENETUNREACH|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|DATABASE_URL is not configured|connection terminated/i.test(
      msg
    );

  const isDatabaseError =
    isConnectivityError ||
    code === "28P01" ||
    code === "42P01" ||
    code === "3D000" ||
    /SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF|password authentication failed|relation .* does not exist/i.test(
      msg
    );

  if (isIpv6Unreachable || (code === "ENETUNREACH" && meta.isDirectSupabaseHost)) {
    return {
      isDatabaseError: true,
      isConnectivityError: true,
      isIpv6Unreachable: true,
      code: code || "ENETUNREACH",
      hint:
        "Render cannot reach Supabase's IPv6-only direct host (db.<ref>.supabase.co). Switch DATABASE_URL to Supabase's IPv4-compatible Session Pooler URI (aws-0-<region>.pooler.supabase.com:5432, username postgres.<project-ref>).",
      publicMessage:
        "Authentication database is unreachable over the current network path. Please contact the administrator to verify the IPv4 Session Pooler DATABASE_URL.",
    };
  }

  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return {
      isDatabaseError: true,
      isConnectivityError: true,
      isIpv6Unreachable: false,
      code,
      hint: "Database hostname could not be resolved via DNS. Verify DATABASE_URL host in Render environment variables.",
      publicMessage: "Authentication database host could not be resolved. Please try again later.",
    };
  }

  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "EHOSTUNREACH" || code === "ECONNRESET") {
    return {
      isDatabaseError: true,
      isConnectivityError: true,
      isIpv6Unreachable: false,
      code,
      hint: "Connection to PostgreSQL timed out or was refused. Verify Supabase project status and Session Pooler port 5432.",
      publicMessage: "Authentication database connection timed out. Please try again shortly.",
    };
  }

  if (/SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF/i.test(msg) || code === "DEPTH_ZERO_SELF_SIGNED_CERT") {
    return {
      isDatabaseError: true,
      isConnectivityError: false,
      isIpv6Unreachable: false,
      code: code || "SSL_ERROR",
      hint: "TLS certificate verification failed. Set DB_SSL_STRICT=false for Supabase pooler connections without a custom CA bundle.",
      publicMessage: "Authentication database TLS handshake failed. Please contact the administrator.",
    };
  }

  if (code === "28P01") {
    return {
      isDatabaseError: true,
      isConnectivityError: false,
      isIpv6Unreachable: false,
      code,
      hint: "PostgreSQL password authentication failed. For Supabase Session Pooler, ensure the username is postgres.<project-ref> and special characters in the password are URL-encoded.",
      publicMessage: "Authentication database credentials are invalid. Please contact the administrator.",
    };
  }

  if (code === "42P01") {
    return {
      isDatabaseError: true,
      isConnectivityError: false,
      isIpv6Unreachable: false,
      code,
      hint: "Required Better Auth or gm_user_access tables are missing. Run `npm run db:migrate:access` and `npm run auth:migrate`.",
      publicMessage: "Authentication database schema is not initialized yet. Please contact the administrator.",
    };
  }

  if (/DATABASE_URL is not configured/i.test(msg)) {
    return {
      isDatabaseError: true,
      isConnectivityError: true,
      isIpv6Unreachable: false,
      code: "DB_UNCONFIGURED",
      hint: "DATABASE_URL is not set. Configure Supabase PostgreSQL Session Pooler URL in environment variables.",
      publicMessage: "Authentication database is not configured yet.",
    };
  }

  return {
    isDatabaseError,
    isConnectivityError,
    isIpv6Unreachable: false,
    code: code || "UNKNOWN",
    hint: "",
    publicMessage: "An authentication database error occurred. Please try again shortly.",
  };
}

export function safeLogDatabaseError(
  context: string,
  err: unknown,
  connectionString: string | undefined = process.env.DATABASE_URL
): DatabaseErrorDiagnostic {
  const meta = inspectDatabaseUrl(connectionString);
  const diag = describeDatabaseError(err, connectionString);
  const safePayload: Record<string, unknown> = {
    context,
    code: diag.code,
    host: meta.host || "unconfigured",
    port: meta.port || null,
    poolerMode: meta.poolerMode,
    isDirectSupabaseHost: meta.isDirectSupabaseHost,
  };
  if (diag.hint) safePayload.hint = diag.hint;
  console.error("[DB ERROR]", JSON.stringify(safePayload));
  return diag;
}

export interface GmUserAccessRecord {
  id?: number;
  authUserId: string;
  legacyUserId: string | null;
  role: UserRole;
  disabled: boolean;
  pendingClaimLegacyId: string | null;
  pendingClaimRole: UserRole | null;
  claimVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export class LegacyAccountConflictError extends Error {
  statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = "LegacyAccountConflictError";
  }
}

export interface UserAccessStore {
  ensureAccessSchema(): Promise<void>;
  ensureUserAccess(authUserId: string): Promise<GmUserAccessRecord>;
  getByAuthUserId(authUserId: string): Promise<GmUserAccessRecord | null>;
  getByLegacyUserId(legacyUserId: string): Promise<GmUserAccessRecord | null>;
  listAll(): Promise<GmUserAccessRecord[]>;
  updateRoleAndStatus(
    authUserId: string,
    updates: { role?: UserRole; disabled?: boolean }
  ): Promise<GmUserAccessRecord>;
  linkLegacyAccount(
    authUserId: string,
    legacyUserId: string,
    newRole?: UserRole
  ): Promise<GmUserAccessRecord>;
  requestPrivilegedClaim(
    authUserId: string,
    legacyUserId: string,
    requestedRole: UserRole
  ): Promise<GmUserAccessRecord>;
  approvePendingClaim(authUserId: string): Promise<GmUserAccessRecord>;
  rejectPendingClaim(authUserId: string): Promise<GmUserAccessRecord>;
  bootstrapAdmin(authUserId: string): Promise<GmUserAccessRecord>;
  revokeUserSessions?(authUserId: string): Promise<number>;
  deleteAccessRecord?(authUserId: string): Promise<boolean>;
  listAuthUsers?(): Promise<AuthUserDirectoryRow[]>;
}

export interface AuthUserDirectoryRow {
  authUserId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
  googleLinked: boolean;
  credentialLinked: boolean;
}

function resolveDbSslCa(): string | undefined {
  const raw = process.env.DB_SSL_CA?.trim();
  if (!raw) return undefined;
  if (raw.includes("BEGIN CERTIFICATE")) {
    return raw.replace(/\\n/g, "\n");
  }
  try {
    const decoded = Buffer.from(raw, "base64").toString("utf8");
    if (decoded.includes("BEGIN CERTIFICATE")) return decoded;
  } catch {
    // Fall through to raw string
  }
  return raw;
}

export function buildPoolConfig(connectionString: string): PoolConfig {
  const isProd = process.env.NODE_ENV === "production";
  let useSsl = false;
  // Verify TLS certificates by default in production; allow explicit DB_SSL_STRICT="false" opt-out only.
  // Outside production, preserve backward-compatible non-strict default unless DB_SSL_STRICT="true".
  let strictSsl = isProd
    ? process.env.DB_SSL_STRICT !== "false"
    : process.env.DB_SSL_STRICT === "true";
  let effectiveConnectionString = connectionString.trim();

  try {
    const parsed = new URL(effectiveConnectionString);
    const isLocalHost =
      parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();

    if (sslMode === "disable" || process.env.PGSSLMODE === "disable") {
      useSsl = false;
    } else if (!isLocalHost || sslMode === "require" || sslMode === "verify-full" || sslMode === "verify-ca") {
      useSsl = true;
    }

    if (sslMode === "verify-full" || sslMode === "verify-ca") {
      strictSsl = true;
    }

    // In pg v8.x, leaving sslmode=require in the URL triggers pg-connection-string's
    // verify-full override and ignores rejectUnauthorized: false. Strip sslmode only when
    // strict verification is explicitly not requested.
    if (useSsl && !strictSsl && parsed.searchParams.has("sslmode")) {
      parsed.searchParams.delete("sslmode");
      effectiveConnectionString = parsed.toString();
    }
  } catch {
    useSsl = effectiveConnectionString.includes("supabase");
  }

  const ca = resolveDbSslCa();
  const sslConfig = useSsl
    ? {
        rejectUnauthorized: strictSsl,
        ...(ca ? { ca } : {}),
      }
    : undefined;

  return {
    connectionString: effectiveConnectionString,
    max: Number(process.env.PG_POOL_MAX || 10),
    min: 0,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: sslConfig,
  };
}

let sharedPool: Pool | null = null;

export function getPgPool(): Pool {
  if (sharedPool) return sharedPool;

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString || !isDatabaseConfigured()) {
    throw new Error(
      "Supabase PostgreSQL DATABASE_URL is not configured."
    );
  }

  const meta = inspectDatabaseUrl(connectionString);
  if (meta.isDirectSupabaseHost) {
    console.warn(
      `[DB CONFIG WARNING] DATABASE_URL points to Supabase direct host (${meta.host}:${meta.port}), which is IPv6-only unless the paid IPv4 add-on is enabled. On Render, use Supabase's IPv4 Session Pooler (aws-0-<region>.pooler.supabase.com:5432, username postgres.<project-ref>).`
    );
  }

  sharedPool = new Pool(buildPoolConfig(connectionString));
  sharedPool.on("error", (err) => {
    safeLogDatabaseError("pg-pool-idle", err, connectionString);
  });
  return sharedPool;
}

/**
 * Used during module initialization of Better Auth so CLI tools or Vite startup
 * can instantiate PostgresDialect without eagerly opening sockets until queried.
 */
export function getPgPoolForAuth(): Pool {
  if (sharedPool) return sharedPool;

  const connectionString = process.env.DATABASE_URL?.trim();
  if (connectionString && isDatabaseConfigured()) {
    return getPgPool();
  }

  // Lazy non-connecting placeholder pool when DATABASE_URL is not set in local dev preview;
  // any query immediately fails cleanly rather than opening invalid connections.
  sharedPool = new Pool({
    connectionString: "postgresql://unconfigured:unconfigured@127.0.0.1:1/unconfigured",
    max: 1,
    connectionTimeoutMillis: 500,
  });
  sharedPool.on("error", (err) => {
    safeLogDatabaseError("pg-pool-placeholder", err, undefined);
  });
  return sharedPool;
}

export async function checkDatabaseConnectivity(): Promise<DatabaseHealthCheckResult> {
  const meta = inspectDatabaseUrl();
  if (!isDatabaseConfigured()) {
    return {
      connected: false,
      configured: false,
      poolerType: "none",
      errorCode: "DB_UNCONFIGURED",
      hint: "Set DATABASE_URL to your Supabase IPv4 Session Pooler connection string (port 5432).",
      error: "DATABASE_URL is not configured",
    };
  }
  const start = Date.now();
  try {
    const pool = getPgPool();
    await pool.query("SELECT 1");
    return {
      connected: true,
      configured: true,
      host: meta.host,
      port: meta.port,
      poolerType: meta.poolerMode,
      isDirectSupabaseHost: meta.isDirectSupabaseHost,
      latencyMs: Date.now() - start,
    };
  } catch (err: unknown) {
    const diag = safeLogDatabaseError("health-check", err);
    return {
      connected: false,
      configured: true,
      host: meta.host,
      port: meta.port,
      poolerType: meta.poolerMode,
      isDirectSupabaseHost: meta.isDirectSupabaseHost,
      latencyMs: Date.now() - start,
      errorCode: diag.code,
      hint: diag.hint || undefined,
      error: diag.publicMessage,
    };
  }
}

export async function closeDatabasePool(): Promise<void> {
  if (sharedPool) {
    const toClose = sharedPool;
    sharedPool = null;
    await toClose.end();
  }
}

function mapPgRow(row: any): GmUserAccessRecord {
  return {
    id: row.id !== undefined ? Number(row.id) : undefined,
    authUserId: String(row.auth_user_id),
    legacyUserId: row.legacy_user_id ? String(row.legacy_user_id) : null,
    role: row.role as UserRole,
    disabled: Boolean(row.disabled),
    pendingClaimLegacyId: row.pending_claim_legacy_id
      ? String(row.pending_claim_legacy_id)
      : null,
    pendingClaimRole: row.pending_claim_role
      ? (String(row.pending_claim_role) as UserRole)
      : null,
    claimVerifiedAt: row.claim_verified_at
      ? new Date(row.claim_verified_at).toISOString()
      : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export class PostgresUserAccessStore implements UserAccessStore {
  private schemaEnsured = false;

  constructor(private readonly getPoolFn: () => Pool = getPgPool) {}

  async ensureAccessSchema(): Promise<void> {
    if (this.schemaEnsured) return;
    const pool = this.getPoolFn();
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS better_auth;
      CREATE TABLE IF NOT EXISTS public.gm_user_access (
        id BIGSERIAL PRIMARY KEY,
        auth_user_id TEXT NOT NULL UNIQUE,
        legacy_user_id TEXT,
        role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'admin')),
        disabled BOOLEAN NOT NULL DEFAULT FALSE,
        pending_claim_legacy_id TEXT,
        pending_claim_role TEXT CHECK (pending_claim_role IN ('student', 'teacher', 'admin') OR pending_claim_role IS NULL),
        claim_verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS gm_user_access_legacy_user_id_uq
        ON public.gm_user_access (legacy_user_id)
        WHERE legacy_user_id IS NOT NULL;
    `);
    this.schemaEnsured = true;
  }

  async ensureUserAccess(authUserId: string): Promise<GmUserAccessRecord> {
    await this.ensureAccessSchema();
    const pool = this.getPoolFn();
    await pool.query(
      `INSERT INTO public.gm_user_access (auth_user_id, role, disabled)
       VALUES ($1, 'student', FALSE)
       ON CONFLICT (auth_user_id) DO NOTHING`,
      [authUserId]
    );
    const { rows } = await pool.query(
      `SELECT * FROM public.gm_user_access WHERE auth_user_id = $1 LIMIT 1`,
      [authUserId]
    );
    return mapPgRow(rows[0]);
  }

  async getByAuthUserId(authUserId: string): Promise<GmUserAccessRecord | null> {
    await this.ensureAccessSchema();
    const pool = this.getPoolFn();
    const { rows } = await pool.query(
      `SELECT * FROM public.gm_user_access WHERE auth_user_id = $1 LIMIT 1`,
      [authUserId]
    );
    return rows[0] ? mapPgRow(rows[0]) : null;
  }

  async getByLegacyUserId(legacyUserId: string): Promise<GmUserAccessRecord | null> {
    await this.ensureAccessSchema();
    const pool = this.getPoolFn();
    const { rows } = await pool.query(
      `SELECT * FROM public.gm_user_access WHERE legacy_user_id = $1 LIMIT 1`,
      [legacyUserId]
    );
    return rows[0] ? mapPgRow(rows[0]) : null;
  }

  async listAll(): Promise<GmUserAccessRecord[]> {
    await this.ensureAccessSchema();
    const pool = this.getPoolFn();
    const { rows } = await pool.query(
      `SELECT * FROM public.gm_user_access ORDER BY created_at ASC`
    );
    return rows.map(mapPgRow);
  }

  async updateRoleAndStatus(
    authUserId: string,
    updates: { role?: UserRole; disabled?: boolean }
  ): Promise<GmUserAccessRecord> {
    await this.ensureUserAccess(authUserId);
    const pool = this.getPoolFn();
    const existing = await this.getByAuthUserId(authUserId);
    if (!existing) throw new Error("User access record not found");

    const nextRole = updates.role ?? existing.role;
    const nextDisabled = updates.disabled ?? existing.disabled;
    if (!["student", "teacher", "admin"].includes(nextRole)) {
      throw new Error("Invalid role specified");
    }

    const { rows } = await pool.query(
      `UPDATE public.gm_user_access
       SET role = $2, disabled = $3, updated_at = NOW()
       WHERE auth_user_id = $1
       RETURNING *`,
      [authUserId, nextRole, nextDisabled]
    );
    return mapPgRow(rows[0]);
  }

  async linkLegacyAccount(
    authUserId: string,
    legacyUserId: string,
    newRole?: UserRole
  ): Promise<GmUserAccessRecord> {
    await this.ensureUserAccess(authUserId);
    const pool = this.getPoolFn();

    const conflict = await this.getByLegacyUserId(legacyUserId);
    if (conflict && conflict.authUserId !== authUserId) {
      throw new LegacyAccountConflictError(
        "This legacy Growth-Mastery account is already linked to another authenticated user."
      );
    }

    const current = await this.getByAuthUserId(authUserId);
    if (current?.legacyUserId && current.legacyUserId !== legacyUserId) {
      throw new LegacyAccountConflictError(
        "Your authenticated account is already linked to a different legacy Growth-Mastery profile."
      );
    }

    const safeRole: UserRole =
      newRole && ["student", "teacher", "admin"].includes(newRole)
        ? newRole
        : current?.role || "student";

    const { rows } = await pool.query(
      `UPDATE public.gm_user_access
       SET legacy_user_id = $2,
           role = $3,
           pending_claim_legacy_id = NULL,
           pending_claim_role = NULL,
           claim_verified_at = NOW(),
           updated_at = NOW()
       WHERE auth_user_id = $1
       RETURNING *`,
      [authUserId, legacyUserId, safeRole]
    );
    return mapPgRow(rows[0]);
  }

  async requestPrivilegedClaim(
    authUserId: string,
    legacyUserId: string,
    requestedRole: UserRole
  ): Promise<GmUserAccessRecord> {
    await this.ensureUserAccess(authUserId);
    const pool = this.getPoolFn();

    const conflict = await this.getByLegacyUserId(legacyUserId);
    if (conflict && conflict.authUserId !== authUserId) {
      throw new LegacyAccountConflictError(
        "This legacy Growth-Mastery account is already linked to another authenticated user."
      );
    }

    // Prevent concurrent pending privileged claims on the same legacy account
    const pendingConflict = await pool.query(
      `SELECT auth_user_id FROM public.gm_user_access
       WHERE pending_claim_legacy_id = $1 AND auth_user_id <> $2
       LIMIT 1`,
      [legacyUserId, authUserId]
    );
    if (pendingConflict.rows.length > 0) {
      throw new LegacyAccountConflictError(
        "A pending ownership claim already exists for this legacy account."
      );
    }

    // Link student learning data safely ONLY if administrator review approves, or store pending claim
    // while keeping role at least-privilege ('student') until admin approval.
    const { rows } = await pool.query(
      `UPDATE public.gm_user_access
       SET pending_claim_legacy_id = $2,
           pending_claim_role = $3,
           claim_verified_at = NOW(),
           updated_at = NOW()
       WHERE auth_user_id = $1
       RETURNING *`,
      [authUserId, legacyUserId, requestedRole]
    );
    return mapPgRow(rows[0]);
  }

  async approvePendingClaim(authUserId: string): Promise<GmUserAccessRecord> {
    await this.ensureAccessSchema();
    const pool = this.getPoolFn();
    const record = await this.getByAuthUserId(authUserId);
    if (!record || !record.pendingClaimLegacyId) {
      throw new Error("No pending account claim found for this user.");
    }

    const conflict = await this.getByLegacyUserId(record.pendingClaimLegacyId);
    if (conflict && conflict.authUserId !== authUserId) {
      throw new LegacyAccountConflictError(
        "Target legacy account is already claimed by another user."
      );
    }

    const approvedRole = record.pendingClaimRole || "student";
    const { rows } = await pool.query(
      `UPDATE public.gm_user_access
       SET legacy_user_id = $2,
           role = $3,
           pending_claim_legacy_id = NULL,
           pending_claim_role = NULL,
           updated_at = NOW()
       WHERE auth_user_id = $1
       RETURNING *`,
      [authUserId, record.pendingClaimLegacyId, approvedRole]
    );
    return mapPgRow(rows[0]);
  }

  async rejectPendingClaim(authUserId: string): Promise<GmUserAccessRecord> {
    await this.ensureAccessSchema();
    const pool = this.getPoolFn();
    const { rows } = await pool.query(
      `UPDATE public.gm_user_access
       SET pending_claim_legacy_id = NULL,
           pending_claim_role = NULL,
           claim_verified_at = NULL,
           updated_at = NOW()
       WHERE auth_user_id = $1
       RETURNING *`,
      [authUserId]
    );
    if (!rows[0]) throw new Error("User access record not found");
    return mapPgRow(rows[0]);
  }

  async bootstrapAdmin(authUserId: string): Promise<GmUserAccessRecord> {
    await this.ensureUserAccess(authUserId);
    return this.updateRoleAndStatus(authUserId, { role: "admin", disabled: false });
  }

  async revokeUserSessions(authUserId: string): Promise<number> {
    const pool = this.getPoolFn();
    const res = await pool.query(
      `DELETE FROM better_auth."session" WHERE "userId" = $1`,
      [authUserId]
    );
    return res.rowCount || 0;
  }

  async deleteAccessRecord(authUserId: string): Promise<boolean> {
    await this.ensureAccessSchema();
    const pool = this.getPoolFn();
    await this.revokeUserSessions(authUserId).catch(() => 0);
    const res = await pool.query(
      `DELETE FROM public.gm_user_access WHERE auth_user_id = $1`,
      [authUserId]
    );
    return (res.rowCount || 0) > 0;
  }

  async listAuthUsers(): Promise<AuthUserDirectoryRow[]> {
    const pool = this.getPoolFn();
    const { rows } = await pool.query(
      `SELECT
         u.id AS auth_user_id,
         COALESCE(u.name, '') AS name,
         COALESCE(u.email, '') AS email,
         COALESCE(u."emailVerified", FALSE) AS email_verified,
         u."createdAt" AS created_at,
         COALESCE(BOOL_OR(a."providerId" = 'google'), FALSE) AS google_linked,
         COALESCE(BOOL_OR(a."providerId" = 'credential'), FALSE) AS credential_linked
       FROM better_auth."user" u
       LEFT JOIN better_auth.account a ON a."userId" = u.id
       GROUP BY u.id, u.name, u.email, u."emailVerified", u."createdAt"
       ORDER BY u."createdAt" DESC`
    );
    return rows.map((row: any) => ({
      authUserId: String(row.auth_user_id),
      name: String(row.name || ""),
      email: String(row.email || ""),
      emailVerified: Boolean(row.email_verified),
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
      googleLinked: Boolean(row.google_linked),
      credentialLinked: Boolean(row.credential_linked),
    }));
  }
}

let activeAccessStore: UserAccessStore = new PostgresUserAccessStore(getPgPool);

export function getUserAccessStore(): UserAccessStore {
  return activeAccessStore;
}

export function setUserAccessStoreForTests(store: UserAccessStore): void {
  activeAccessStore = store;
}
