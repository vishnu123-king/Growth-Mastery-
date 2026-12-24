import { Pool, type PoolConfig } from "pg";
import { UserRole } from "../../src/types";
import { isDatabaseConfigured } from "../config/env";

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
}

function buildPoolConfig(connectionString: string): PoolConfig {
  let useSsl = false;
  try {
    const parsed = new URL(connectionString);
    const isLocalHost =
      parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    const sslMode = parsed.searchParams.get("sslmode");
    if (sslMode === "disable" || process.env.PGSSLMODE === "disable") {
      useSsl = false;
    } else if (!isLocalHost || sslMode === "require" || sslMode === "verify-full") {
      useSsl = true;
    }
  } catch {
    useSsl = connectionString.includes("supabase");
  }

  return {
    connectionString,
    max: Number(process.env.PG_POOL_MAX || 10),
    min: 0,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: useSsl
      ? {
          rejectUnauthorized: process.env.DB_SSL_STRICT === "true",
        }
      : undefined,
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

  sharedPool = new Pool(buildPoolConfig(connectionString));
  sharedPool.on("error", (err) => {
    console.error("[PG POOL ERROR] Unexpected idle client error:", err.message);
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
    console.error("[PG POOL ERROR]", err.message);
  });
  return sharedPool;
}

export async function checkDatabaseConnectivity(): Promise<{
  connected: boolean;
  configured: boolean;
  error?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      connected: false,
      configured: false,
      error: "DATABASE_URL is not configured",
    };
  }
  try {
    const pool = getPgPool();
    await pool.query("SELECT 1");
    return { connected: true, configured: true };
  } catch (err: any) {
    return {
      connected: false,
      configured: true,
      error: err?.message || "Database connectivity check failed",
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
}

let activeAccessStore: UserAccessStore = new PostgresUserAccessStore(getPgPool);

export function getUserAccessStore(): UserAccessStore {
  return activeAccessStore;
}

export function setUserAccessStoreForTests(store: UserAccessStore): void {
  activeAccessStore = store;
}
