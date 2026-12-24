import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { SqliteDialect, type SqliteDatabase } from "kysely";
import { getMigrations } from "better-auth/db/migration";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { buildBetterAuthOptions, createAuth } from "../auth/index";
import { createServerApp } from "../app";
import { db } from "../db";
import {
  buildPoolConfig,
  describeDatabaseError,
  inspectDatabaseUrl,
  LegacyAccountConflictError,
  PostgresUserAccessStore,
  type GmUserAccessRecord,
  type UserAccessStore,
} from "../db/pool";
import { createAuthMiddlewareFactory } from "../auth/middleware";
import { validateProductionConfig } from "../config/env";
import type { UserRole } from "../../src/types";

// ---------------------------------------------------------------------------
// Minimal Kysely SqliteDatabase wrapper around Node 22 built-in node:sqlite
// (TEST-ONLY: runtime/production uses Supabase PostgreSQL exclusively)
// ---------------------------------------------------------------------------
function wrapNodeSqliteForKysely(rawDb: DatabaseSync): SqliteDatabase {
  return {
    close() {
      rawDb.close();
    },
    prepare(sql: string) {
      const stmt = rawDb.prepare(sql);
      const normalizeParams = (params: readonly unknown[]) => {
        const flat = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
        return flat.map((v) => {
          if (v instanceof Date) return v.getTime();
          if (typeof v === "boolean") return v ? 1 : 0;
          if (v === undefined) return null;
          return v;
        });
      };
      return {
        reader: !/^\s*(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|PRAGMA)/i.test(sql) || /\bRETURNING\b/i.test(sql),
        all(...parameters: readonly unknown[]) {
          return stmt.all(...(normalizeParams(parameters) as any[])) as unknown[];
        },
        run(...parameters: readonly unknown[]) {
          const info = stmt.run(...(normalizeParams(parameters) as any[]));
          return {
            insertId: info.lastInsertRowid,
            numAffectedRows: info.changes,
            lastInsertRowid: info.lastInsertRowid,
            changes: info.changes,
          };
        },
        iterate(...parameters: readonly unknown[]) {
          return stmt.iterate(...(normalizeParams(parameters) as any[])) as IterableIterator<unknown>;
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// SQLite test implementation mirroring public.gm_user_access constraints
// ---------------------------------------------------------------------------
class SqliteTestUserAccessStore implements UserAccessStore {
  constructor(private readonly sqlite: DatabaseSync) {}

  async ensureAccessSchema(): Promise<void> {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS gm_user_access (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        auth_user_id TEXT NOT NULL UNIQUE,
        legacy_user_id TEXT,
        role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'admin')),
        disabled INTEGER NOT NULL DEFAULT 0,
        pending_claim_legacy_id TEXT,
        pending_claim_role TEXT CHECK (pending_claim_role IN ('student', 'teacher', 'admin') OR pending_claim_role IS NULL),
        claim_verified_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS gm_user_access_legacy_user_id_uq
        ON gm_user_access (legacy_user_id)
        WHERE legacy_user_id IS NOT NULL;
    `);
  }

  private mapRow(row: any): GmUserAccessRecord {
    return {
      id: Number(row.id),
      authUserId: String(row.auth_user_id),
      legacyUserId: row.legacy_user_id ? String(row.legacy_user_id) : null,
      role: row.role as UserRole,
      disabled: Boolean(row.disabled),
      pendingClaimLegacyId: row.pending_claim_legacy_id ? String(row.pending_claim_legacy_id) : null,
      pendingClaimRole: row.pending_claim_role ? (String(row.pending_claim_role) as UserRole) : null,
      claimVerifiedAt: row.claim_verified_at ? String(row.claim_verified_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async ensureUserAccess(authUserId: string): Promise<GmUserAccessRecord> {
    await this.ensureAccessSchema();
    this.sqlite
      .prepare(
        `INSERT OR IGNORE INTO gm_user_access (auth_user_id, role, disabled) VALUES (?, 'student', 0)`
      )
      .run(authUserId);
    const row = this.sqlite
      .prepare(`SELECT * FROM gm_user_access WHERE auth_user_id = ? LIMIT 1`)
      .get(authUserId);
    return this.mapRow(row);
  }

  async getByAuthUserId(authUserId: string): Promise<GmUserAccessRecord | null> {
    await this.ensureAccessSchema();
    const row = this.sqlite
      .prepare(`SELECT * FROM gm_user_access WHERE auth_user_id = ? LIMIT 1`)
      .get(authUserId);
    return row ? this.mapRow(row) : null;
  }

  async getByLegacyUserId(legacyUserId: string): Promise<GmUserAccessRecord | null> {
    await this.ensureAccessSchema();
    const row = this.sqlite
      .prepare(`SELECT * FROM gm_user_access WHERE legacy_user_id = ? LIMIT 1`)
      .get(legacyUserId);
    return row ? this.mapRow(row) : null;
  }

  async listAll(): Promise<GmUserAccessRecord[]> {
    await this.ensureAccessSchema();
    const rows = this.sqlite
      .prepare(`SELECT * FROM gm_user_access ORDER BY created_at ASC`)
      .all();
    return rows.map((r) => this.mapRow(r));
  }

  async updateRoleAndStatus(
    authUserId: string,
    updates: { role?: UserRole; disabled?: boolean }
  ): Promise<GmUserAccessRecord> {
    const existing = await this.ensureUserAccess(authUserId);
    const nextRole = updates.role ?? existing.role;
    const nextDisabled = updates.disabled ?? existing.disabled;
    this.sqlite
      .prepare(
        `UPDATE gm_user_access SET role = ?, disabled = ?, updated_at = datetime('now') WHERE auth_user_id = ?`
      )
      .run(nextRole, nextDisabled ? 1 : 0, authUserId);
    return (await this.getByAuthUserId(authUserId))!;
  }

  async linkLegacyAccount(
    authUserId: string,
    legacyUserId: string,
    newRole?: UserRole
  ): Promise<GmUserAccessRecord> {
    const current = await this.ensureUserAccess(authUserId);
    const conflict = await this.getByLegacyUserId(legacyUserId);
    if (conflict && conflict.authUserId !== authUserId) {
      throw new LegacyAccountConflictError(
        "This legacy Growth-Mastery account is already linked to another authenticated user."
      );
    }
    if (current.legacyUserId && current.legacyUserId !== legacyUserId) {
      throw new LegacyAccountConflictError(
        "Your authenticated account is already linked to a different legacy Growth-Mastery profile."
      );
    }
    const safeRole: UserRole = newRole || current.role || "student";
    this.sqlite
      .prepare(
        `UPDATE gm_user_access
         SET legacy_user_id = ?, role = ?, pending_claim_legacy_id = NULL, pending_claim_role = NULL,
             claim_verified_at = datetime('now'), updated_at = datetime('now')
         WHERE auth_user_id = ?`
      )
      .run(legacyUserId, safeRole, authUserId);
    return (await this.getByAuthUserId(authUserId))!;
  }

  async requestPrivilegedClaim(
    authUserId: string,
    legacyUserId: string,
    requestedRole: UserRole
  ): Promise<GmUserAccessRecord> {
    await this.ensureUserAccess(authUserId);
    const conflict = await this.getByLegacyUserId(legacyUserId);
    if (conflict && conflict.authUserId !== authUserId) {
      throw new LegacyAccountConflictError(
        "This legacy Growth-Mastery account is already linked to another authenticated user."
      );
    }
    this.sqlite
      .prepare(
        `UPDATE gm_user_access
         SET pending_claim_legacy_id = ?, pending_claim_role = ?,
             claim_verified_at = datetime('now'), updated_at = datetime('now')
         WHERE auth_user_id = ?`
      )
      .run(legacyUserId, requestedRole, authUserId);
    return (await this.getByAuthUserId(authUserId))!;
  }

  async approvePendingClaim(authUserId: string): Promise<GmUserAccessRecord> {
    const record = await this.getByAuthUserId(authUserId);
    if (!record || !record.pendingClaimLegacyId) {
      throw new Error("No pending account claim found for this user.");
    }
    const conflict = await this.getByLegacyUserId(record.pendingClaimLegacyId);
    if (conflict && conflict.authUserId !== authUserId) {
      throw new LegacyAccountConflictError("Target legacy account is already claimed by another user.");
    }
    this.sqlite
      .prepare(
        `UPDATE gm_user_access
         SET legacy_user_id = ?, role = ?, pending_claim_legacy_id = NULL, pending_claim_role = NULL,
             updated_at = datetime('now')
         WHERE auth_user_id = ?`
      )
      .run(record.pendingClaimLegacyId, record.pendingClaimRole || "student", authUserId);
    return (await this.getByAuthUserId(authUserId))!;
  }

  async rejectPendingClaim(authUserId: string): Promise<GmUserAccessRecord> {
    this.sqlite
      .prepare(
        `UPDATE gm_user_access
         SET pending_claim_legacy_id = NULL, pending_claim_role = NULL, claim_verified_at = NULL,
             updated_at = datetime('now')
         WHERE auth_user_id = ?`
      )
      .run(authUserId);
    const updated = await this.getByAuthUserId(authUserId);
    if (!updated) throw new Error("User access record not found");
    return updated;
  }

  async bootstrapAdmin(authUserId: string): Promise<GmUserAccessRecord> {
    return this.updateRoleAndStatus(authUserId, { role: "admin", disabled: false });
  }
}

// Tiny cookie jar helper
class CookieJar {
  private readonly cookies = new Map<string, string>();

  store(res: Response): void {
    const headers = (res.headers as any).getSetCookie?.() || [];
    for (const raw of headers) {
      const first = String(raw).split(";")[0];
      const eqIdx = first.indexOf("=");
      if (eqIdx === -1) continue;
      const name = first.slice(0, eqIdx).trim();
      const val = first.slice(eqIdx + 1).trim();
      if (!val || /Max-Age=0/i.test(raw)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  rawSetCookies(res: Response): string[] {
    return (res.headers as any).getSetCookie?.() || [];
  }

  clear(): void {
    this.cookies.clear();
  }
}

const TEST_GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
const TEST_GOOGLE_CLIENT_SECRET = "test-google-client-secret-value";
const TEST_SECRET = "test-better-auth-secret-minimum-32-characters-long!";

describe("Growth-Mastery Better Auth + Google OAuth + RBAC Security Suite", () => {
  const dbJsonPath = path.resolve(process.cwd(), "db.json");
  let originalDbJson: Buffer;
  let sqlite: DatabaseSync;
  let accessStore: SqliteTestUserAccessStore;
  let auth: ReturnType<typeof createAuth>;
  let server: http.Server;
  let baseUrl: string;
  let originalFetch: typeof globalThis.fetch;
  let originalDbSave: typeof db.save;

  // Test RSA keypair for real OIDC ID token signing/verification
  let privateKey: CryptoKey;
  let publicJwk: Record<string, any>;
  let mockTokenBehaviour: (code: string) => Promise<{
    status: number;
    body: Record<string, any>;
  }>;
  let mockHealthState = { connected: true, configured: true };

  // Session jars reused across sequential tests
  let studentCookieJar: CookieJar;
  let teacherCookieJar: CookieJar;
  let adminCookieJar: CookieJar;
  let googleUserId = "";
  let emailStudentUserId = "";
  let teacherUserId = "";
  let adminUserId = "";

  async function signGoogleIdToken(claims: {
    sub: string;
    email: string;
    email_verified: boolean;
    name: string;
    picture?: string;
    nonce?: string;
  }): Promise<string> {
    return new SignJWT({
      sub: claims.sub,
      email: claims.email,
      email_verified: claims.email_verified,
      name: claims.name,
      picture: claims.picture || "https://example.com/avatar.png",
      ...(claims.nonce ? { nonce: claims.nonce } : {}),
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-google-key-1", typ: "JWT" })
      .setIssuer("https://accounts.google.com")
      .setAudience(TEST_GOOGLE_CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);
  }

  before(async () => {
    process.env.NODE_ENV = "test";
    originalDbJson = fs.readFileSync(dbJsonPath);
    originalDbSave = db.save.bind(db);
    db.save = () => {};

    // Generate RS256 key pair for authentic Google OIDC JWT signature checks
    const keyPair = await generateKeyPair("RS256");
    privateKey = keyPair.privateKey;
    const exported = await exportJWK(keyPair.publicKey);
    publicJwk = { ...exported, kid: "test-google-key-1", use: "sig", alg: "RS256" };

    // Intercept ONLY Google OAuth endpoints; forward all local requests to real fetch
    originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://www.googleapis.com/oauth2/v3/certs")) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        const bodyText = typeof init?.body === "string"
          ? init.body
          : init?.body instanceof URLSearchParams
          ? init.body.toString()
          : "";
        const params = new URLSearchParams(bodyText);
        const code = params.get("code") || "";
        const resp = await mockTokenBehaviour(code);
        return new Response(JSON.stringify(resp.body), {
          status: resp.status,
          headers: { "content-type": "application/json" },
        });
      }
      return originalFetch(input as any, init);
    }) as typeof globalThis.fetch;

    mockTokenBehaviour = async () => ({
      status: 400,
      body: { error: "invalid_grant", error_description: "Unexpected OAuth code" },
    });

    // Spin up isolated SQLite DB & run Better Auth's official migrations
    sqlite = new DatabaseSync(":memory:");
    accessStore = new SqliteTestUserAccessStore(sqlite);
    await accessStore.ensureAccessSchema();

    const dialect = new SqliteDialect({ database: wrapNodeSqliteForKysely(sqlite) });

    // Start ephemeral server first so we know exact baseURL
    const tempServer = http.createServer();
    await new Promise<void>((resolve) => tempServer.listen(0, "127.0.0.1", resolve));
    const port = (tempServer.address() as { port: number }).port;
    await new Promise<void>((resolve) => tempServer.close(() => resolve()));

    baseUrl = `http://127.0.0.1:${port}`;

    const authOptions = buildBetterAuthOptions({
      dialect,
      databaseType: "sqlite",
      baseURL: baseUrl,
      secret: TEST_SECRET,
      trustedOrigins: [baseUrl],
      googleClientId: TEST_GOOGLE_CLIENT_ID,
      googleClientSecret: TEST_GOOGLE_CLIENT_SECRET,
      accessStore,
      rateLimitEnabled: false,
    });

    const { runMigrations } = await getMigrations(authOptions);
    await runMigrations();

    auth = createAuth({
      dialect,
      databaseType: "sqlite",
      baseURL: baseUrl,
      secret: TEST_SECRET,
      trustedOrigins: [baseUrl],
      googleClientId: TEST_GOOGLE_CLIENT_ID,
      googleClientSecret: TEST_GOOGLE_CLIENT_SECRET,
      accessStore,
      rateLimitEnabled: false,
    });

    const app = await createServerApp({
      authInstance: auth as any,
      accessStore,
      checkDbFn: async () => mockHealthState,
      enableRateLimit: false,
      serveFrontend: false,
    });

    server = app.listen(port, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));

    studentCookieJar = new CookieJar();
    teacherCookieJar = new CookieJar();
    adminCookieJar = new CookieJar();
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (sqlite) {
      sqlite.close();
    }
    // Keep db.json untouched even if background promises settle after test teardown
    if (originalDbJson) {
      fs.writeFileSync(dbJsonPath, originalDbJson);
    }
    void originalDbSave;
  });

  async function initiateGoogleOAuth(jar: CookieJar) {
    const res = await fetch(`${baseUrl}/api/auth/sign-in/social`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: baseUrl,
      },
      body: JSON.stringify({ provider: "google", callbackURL: `${baseUrl}/dashboard` }),
    });
    jar.store(res);
    assert.equal(res.status, 200, `Expected 200 from social sign-in, got ${res.status}`);
    const data = (await res.json()) as { url: string; redirect: boolean };
    assert.ok(data.url.startsWith("https://accounts.google.com/o/oauth2/v2/auth"));
    const authUrl = new URL(data.url);
    assert.equal(authUrl.searchParams.get("client_id"), TEST_GOOGLE_CLIENT_ID);
    assert.equal(authUrl.searchParams.get("redirect_uri"), `${baseUrl}/api/auth/callback/google`);
    assert.ok(authUrl.searchParams.get("code_challenge"), "PKCE code_challenge must be present");
    assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
    const scopes = (authUrl.searchParams.get("scope") || "").split(/\s+/).sort();
    assert.deepEqual(scopes, ["email", "openid", "profile"]);
    return { state: authUrl.searchParams.get("state")!, authUrl };
  }

  // -------------------------------------------------------------------------
  // 1. New Google user registration
  // -------------------------------------------------------------------------
  it("1. New Google user registration creates verified session and defaults role to student", async () => {
    const jar = new CookieJar();
    const { state } = await initiateGoogleOAuth(jar);

    mockTokenBehaviour = async (code) => {
      assert.equal(code, "valid-new-google-code");
      const idToken = await signGoogleIdToken({
        sub: "google-sub-alice-001",
        email: "alice.google@example.edu",
        email_verified: true,
        name: "Alice Scholar",
      });
      return {
        status: 200,
        body: {
          access_token: "google-at-alice",
          token_type: "Bearer",
          expires_in: 3600,
          id_token: idToken,
        },
      };
    };

    const cbRes = await fetch(
      `${baseUrl}/api/auth/callback/google?code=valid-new-google-code&state=${encodeURIComponent(state)}`,
      {
        headers: { Cookie: jar.header() },
        redirect: "manual",
      }
    );
    jar.store(cbRes);
    assert.equal(cbRes.status, 302);
    assert.ok(
      (cbRes.headers.get("location") || "").endsWith("/dashboard"),
      `Expected redirect to /dashboard, got ${cbRes.headers.get("location")}`
    );

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: jar.header() },
    });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()) as any;
    assert.equal(me.email, "alice.google@example.edu");
    assert.equal(me.role, "student");
    assert.equal(me.disabled, false);
    assert.equal(me.emailVerified, true);
    assert.equal("passwordHash" in me, false);
    googleUserId = me.authUserId;

    const accessRow = await accessStore.getByAuthUserId(googleUserId);
    assert.ok(accessRow);
    assert.equal(accessRow!.role, "student");
    assert.equal(accessRow!.disabled, false);
  });

  // -------------------------------------------------------------------------
  // 2. Google login (returning linked user)
  // -------------------------------------------------------------------------
  it("2. Returning linked Google user logs in and maps to existing auth_user_id", async () => {
    const jar = new CookieJar();
    const { state } = await initiateGoogleOAuth(jar);

    mockTokenBehaviour = async () => {
      const idToken = await signGoogleIdToken({
        sub: "google-sub-alice-001",
        email: "alice.google@example.edu",
        email_verified: true,
        name: "Alice Scholar",
      });
      return {
        status: 200,
        body: { access_token: "google-at-alice-2", token_type: "Bearer", expires_in: 3600, id_token: idToken },
      };
    };

    const cbRes = await fetch(
      `${baseUrl}/api/auth/callback/google?code=returning-code&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: jar.header() }, redirect: "manual" }
    );
    jar.store(cbRes);
    assert.equal(cbRes.status, 302);

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: jar.header() },
    });
    assert.equal(meRes.status, 200);
    const me = (await meRes.json()) as any;
    assert.equal(me.authUserId, googleUserId);
  });

  // -------------------------------------------------------------------------
  // 3. Invalid OAuth callback
  // -------------------------------------------------------------------------
  it("3. Invalid OAuth callback code is rejected safely without creating a session", async () => {
    const jar = new CookieJar();
    const { state } = await initiateGoogleOAuth(jar);

    mockTokenBehaviour = async () => ({
      status: 400,
      body: { error: "invalid_grant", error_description: "Malformed auth code." },
    });

    const cbRes = await fetch(
      `${baseUrl}/api/auth/callback/google?code=bad-code&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: jar.header() }, redirect: "manual" }
    );
    jar.store(cbRes);
    assert.ok(cbRes.status >= 300 && cbRes.status < 500);
    if (cbRes.status === 302) {
      assert.ok((cbRes.headers.get("location") || "").includes("error="));
    }

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: jar.header() },
    });
    assert.equal(meRes.status, 401);
  });

  // -------------------------------------------------------------------------
  // 4. Invalid OAuth state
  // -------------------------------------------------------------------------
  it("4. Tampered or invalid OAuth state parameter is rejected", async () => {
    const jar = new CookieJar();
    await initiateGoogleOAuth(jar);

    const cbRes = await fetch(
      `${baseUrl}/api/auth/callback/google?code=any-code&state=forged-tampered-state`,
      { headers: { Cookie: jar.header() }, redirect: "manual" }
    );
    jar.store(cbRes);
    assert.ok(cbRes.status >= 300 && cbRes.status < 500);
    if (cbRes.status === 302) {
      assert.ok((cbRes.headers.get("location") || "").includes("error="));
    }

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: jar.header() },
    });
    assert.equal(meRes.status, 401);
  });

  // -------------------------------------------------------------------------
  // 5. Account-linking conflicts (disableImplicitLinking + legacy claim 409)
  // -------------------------------------------------------------------------
  it("5. Unlinked same-email Google sign-in is rejected (implicit linking disabled) and legacy claim conflicts return 409", async () => {
    // Sign up email/password account first
    const signUpRes = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "linked.test@example.edu",
        password: "StrongPassword123!",
        name: "Email Owner",
      }),
    });
    studentCookieJar.store(signUpRes);
    assert.equal(signUpRes.status, 200);
    const signUpData = (await signUpRes.json()) as any;
    emailStudentUserId = signUpData.user.id;

    // Attempt Google sign-in with identical email without prior linking
    const oauthJar = new CookieJar();
    const { state } = await initiateGoogleOAuth(oauthJar);
    mockTokenBehaviour = async () => {
      const idToken = await signGoogleIdToken({
        sub: "google-sub-conflict-999",
        email: "linked.test@example.edu",
        email_verified: true,
        name: "Impostor Google",
      });
      return {
        status: 200,
        body: { access_token: "at-conflict", token_type: "Bearer", expires_in: 3600, id_token: idToken },
      };
    };

    const cbRes = await fetch(
      `${baseUrl}/api/auth/callback/google?code=conflict-code&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: oauthJar.header() }, redirect: "manual" }
    );
    oauthJar.store(cbRes);
    assert.equal(cbRes.status, 302);
    const loc = cbRes.headers.get("location") || "";
    assert.ok(loc.includes("account_not_linked") || loc.includes("error="), `Expected account_not_linked redirect, got ${loc}`);

    // Verify no session was granted to the unlinked Google callback
    const unauthMe = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: oauthJar.header() },
    });
    assert.equal(unauthMe.status, 401);

    // Verify duplicate legacy claim returns 409 Conflict
    await accessStore.linkLegacyAccount(googleUserId, "student-demo", "student");
    const claimConflictRes = await fetch(`${baseUrl}/api/v1/auth/claim-legacy-account`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: studentCookieJar.header() },
      body: JSON.stringify({ email: "vishnutech10@gmail.com", password: "vishnu12@#3" }),
    });
    assert.equal(claimConflictRes.status, 409);
  });

  // -------------------------------------------------------------------------
  // 6. Session creation (HttpOnly cookie)
  // -------------------------------------------------------------------------
  it("6. Sign-in creates a persistent HttpOnly Better Auth session cookie", async () => {
    const loginJar = new CookieJar();
    const res = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "linked.test@example.edu",
        password: "StrongPassword123!",
      }),
    });
    assert.equal(res.status, 200);
    const setCookies = loginJar.rawSetCookies(res);
    assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
    const sessionCookie = setCookies.find((c) => c.includes("better-auth.session_token"));
    assert.ok(sessionCookie, "Expected better-auth.session_token cookie");
    assert.match(sessionCookie!, /HttpOnly/i);
    assert.match(sessionCookie!, /SameSite=Lax/i);
  });

  // -------------------------------------------------------------------------
  // 7. Session persistence
  // -------------------------------------------------------------------------
  it("7. Authenticated session persists across subsequent API requests", async () => {
    const res1 = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    const res2 = await fetch(`${baseUrl}/api/v1/domains`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(res1.status, 200);
    assert.equal(res2.status, 200);
    const me = (await res1.json()) as any;
    assert.equal(me.authUserId, emailStudentUserId);
  });

  // -------------------------------------------------------------------------
  // 8. Logout
  // -------------------------------------------------------------------------
  it("8. Sign-out revokes the DB session so subsequent API calls return 401", async () => {
    const tempJar = new CookieJar();
    const loginRes = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "linked.test@example.edu",
        password: "StrongPassword123!",
      }),
    });
    tempJar.store(loginRes);
    const oldCookieHeader = tempJar.header();

    const logoutRes = await fetch(`${baseUrl}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: baseUrl,
        Cookie: oldCookieHeader,
      },
      body: JSON.stringify({}),
    });
    assert.equal(logoutRes.status, 200);

    // Even replaying the old cookie header must fail because DB row was deleted
    const afterLogout = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: oldCookieHeader },
    });
    assert.equal(afterLogout.status, 401);
  });

  // -------------------------------------------------------------------------
  // 9. Expired sessions
  // -------------------------------------------------------------------------
  it("9. Expired database sessions are rejected with 401 Unauthorized", async () => {
    const expJar = new CookieJar();
    const loginRes = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "linked.test@example.edu",
        password: "StrongPassword123!",
      }),
    });
    expJar.store(loginRes);

    // Force-expire the latest session row in SQLite
    const rawCookie = expJar.header();
    assert.ok(rawCookie.includes("better-auth.session_token="));
    sqlite
      .prepare(`UPDATE session SET expiresAt = ? WHERE userId = ?`)
      .run(Date.now() - 60_000, emailStudentUserId);

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: expJar.header() },
    });
    assert.equal(meRes.status, 401);

    // Re-login studentCookieJar because update affected all sessions for emailStudentUserId
    studentCookieJar.clear();
    const relogin = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "linked.test@example.edu",
        password: "StrongPassword123!",
      }),
    });
    studentCookieJar.store(relogin);
    assert.equal(relogin.status, 200);
  });

  // -------------------------------------------------------------------------
  // 10. Spoofed x-user-id headers
  // -------------------------------------------------------------------------
  it("10. Spoofed x-user-id headers are strictly rejected with 401", async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { "x-user-id": "admin-root" },
    });
    assert.equal(res.status, 401);

    const adminRes = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: { "x-user-id": "admin-root" },
    });
    assert.equal(adminRes.status, 401);
  });

  // -------------------------------------------------------------------------
  // 11. Spoofed Bearer tokens & forged session_user cookies
  // -------------------------------------------------------------------------
  it("11. Spoofed Authorization Bearer user IDs and legacy session_user cookies are rejected with 401", async () => {
    const bearerRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: "Bearer admin-root" },
    });
    assert.equal(bearerRes.status, 401);

    const cookieRes = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: { Cookie: "session_user=admin-root; userId=admin-root" },
    });
    assert.equal(cookieRes.status, 401);

    // Legacy bypass routes must not exist as auth endpoints
    const removedSwitch = await fetch(`${baseUrl}/api/v1/auth/switch-role`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "admin" }),
    });
    assert.equal(removedSwitch.status, 401);
  });

  // -------------------------------------------------------------------------
  // 12. Public role escalation blocked
  // -------------------------------------------------------------------------
  it("12. Public sign-up ignores injected role=admin and privileged legacy claims stay pending until admin approval", async () => {
    const escJar = new CookieJar();
    const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "wannabe.admin@example.edu",
        password: "StrongPassword123!",
        name: "Escalation Attempt",
        role: "admin",
      }),
    });
    escJar.store(res);
    assert.equal(res.status, 200);
    const data = (await res.json()) as any;
    const escUserId = data.user.id;

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: escJar.header() },
    });
    const me = (await meRes.json()) as any;
    assert.equal(me.role, "student", "Public sign-up must NEVER grant admin role");

    // Claiming a legacy teacher account with valid password keeps role at 'student' (202 pending)
    const claimRes = await fetch(`${baseUrl}/api/v1/auth/claim-legacy-account`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: escJar.header() },
      body: JSON.stringify({ email: "teacher@skillgap.ai", password: "teacher123" }),
    });
    assert.equal(claimRes.status, 202);
    const claimData = (await claimRes.json()) as any;
    assert.equal(claimData.status, "pending_admin_review");
    assert.equal(claimData.access.role, "student");
    assert.equal(claimData.access.pendingClaimRole, "teacher");

    const accessRow = await accessStore.getByAuthUserId(escUserId);
    assert.equal(accessRow?.role, "student");
    assert.equal(accessRow?.pendingClaimLegacyId, "teacher-1");
  });

  // -------------------------------------------------------------------------
  // 13. Student access control
  // -------------------------------------------------------------------------
  it("13. Student can access student endpoints but receives 403 on teacher & admin routes", async () => {
    const allowedProgress = await fetch(`${baseUrl}/api/v1/progress`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(allowedProgress.status, 200);

    const deniedTeacher = await fetch(`${baseUrl}/api/v1/teacher/reports`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(deniedTeacher.status, 403);

    const deniedReports = await fetch(`${baseUrl}/api/v1/reports/students`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(deniedReports.status, 403);

    const deniedAdminUsers = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(deniedAdminUsers.status, 403);

    const deniedAiConfig = await fetch(`${baseUrl}/api/v1/ai/config`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(deniedAiConfig.status, 403);
  });

  // -------------------------------------------------------------------------
  // 14. Teacher access control
  // -------------------------------------------------------------------------
  it("14. Teacher can access instructor routes but receives 403 on admin routes", async () => {
    const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "faculty@example.edu",
        password: "StrongPassword123!",
        name: "Faculty Member",
      }),
    });
    teacherCookieJar.store(res);
    const data = (await res.json()) as any;
    teacherUserId = data.user.id;
    await accessStore.updateRoleAndStatus(teacherUserId, { role: "teacher" });

    const allowedReports = await fetch(`${baseUrl}/api/v1/teacher/reports`, {
      headers: { Cookie: teacherCookieJar.header() },
    });
    assert.equal(allowedReports.status, 200);

    const deniedUsers = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: { Cookie: teacherCookieJar.header() },
    });
    assert.equal(deniedUsers.status, 403);

    const deniedFeatures = await fetch(`${baseUrl}/api/v1/admin/features`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: teacherCookieJar.header() },
      body: JSON.stringify({ enableAITutor: false }),
    });
    assert.equal(deniedFeatures.status, 403);

    const deniedAiConfig = await fetch(`${baseUrl}/api/v1/ai/config`, {
      headers: { Cookie: teacherCookieJar.header() },
    });
    assert.equal(deniedAiConfig.status, 403);
  });

  // -------------------------------------------------------------------------
  // 15. Admin access control
  // -------------------------------------------------------------------------
  it("15. Admin can manage users, feature flags, AI config, and approve pending claims", async () => {
    const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "owner.admin@example.edu",
        password: "StrongPassword123!",
        name: "Platform Owner",
      }),
    });
    adminCookieJar.store(res);
    const data = (await res.json()) as any;
    adminUserId = data.user.id;
    await accessStore.bootstrapAdmin(adminUserId);

    const usersRes = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: { Cookie: adminCookieJar.header() },
    });
    assert.equal(usersRes.status, 200);
    const users = (await usersRes.json()) as any[];
    assert.ok(Array.isArray(users) && users.length > 0);
    assert.ok(users.every((u) => !("passwordHash" in u)));

    const aiConfigRes = await fetch(`${baseUrl}/api/v1/ai/config`, {
      headers: { Cookie: adminCookieJar.header() },
    });
    assert.equal(aiConfigRes.status, 200);

    const claimsRes = await fetch(`${baseUrl}/api/v1/admin/claims`, {
      headers: { Cookie: adminCookieJar.header() },
    });
    assert.equal(claimsRes.status, 200);
    const pendingClaims = (await claimsRes.json()) as any[];
    assert.equal(pendingClaims.length, 1);

    const approveRes = await fetch(
      `${baseUrl}/api/v1/admin/claims/${pendingClaims[0].authUserId}/approve`,
      { method: "POST", headers: { Cookie: adminCookieJar.header() } }
    );
    assert.equal(approveRes.status, 200);
    const approved = (await approveRes.json()) as any;
    assert.equal(approved.access.role, "teacher");
    assert.equal(approved.access.legacyUserId, "teacher-1");
  });

  // -------------------------------------------------------------------------
  // 16. Disabled accounts
  // -------------------------------------------------------------------------
  it("16. Disabled user accounts are immediately blocked with 403 even with a valid session", async () => {
    const disJar = new CookieJar();
    const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({
        email: "suspended@example.edu",
        password: "StrongPassword123!",
        name: "Suspended User",
      }),
    });
    disJar.store(res);
    const data = (await res.json()) as any;
    await accessStore.updateRoleAndStatus(data.user.id, { disabled: true });

    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: disJar.header() },
    });
    assert.equal(meRes.status, 403);

    const domainsRes = await fetch(`${baseUrl}/api/v1/domains`, {
      headers: { Cookie: disJar.header() },
    });
    assert.equal(domainsRes.status, 403);
  });

  // -------------------------------------------------------------------------
  // 17. Database connectivity & parameterized PostgreSQL store verification
  // -------------------------------------------------------------------------
  it("17. /healthz reports DB state accurately and PostgresUserAccessStore uses parameterized SQL", async () => {
    mockHealthState = { connected: true, configured: true };
    const okHealth = await fetch(`${baseUrl}/healthz`);
    assert.equal(okHealth.status, 200);
    const okBody = (await okHealth.json()) as any;
    assert.equal(okBody.database, "connected");

    mockHealthState = { connected: false, configured: true };
    const downHealth = await fetch(`${baseUrl}/healthz`);
    assert.equal(downHealth.status, 503);
    const downBody = (await downHealth.json()) as any;
    assert.equal(downBody.database, "disconnected");
    mockHealthState = { connected: true, configured: true };

    // Verify PostgresUserAccessStore issues strictly parameterized queries against Pool
    const queries: Array<{ text: string; values?: unknown[] }> = [];
    const fakePool = {
      query: async (text: string, values?: unknown[]) => {
        queries.push({ text, values });
        return {
          rows: [
            {
              id: 1,
              auth_user_id: "pg-user-1",
              legacy_user_id: null,
              role: "student",
              disabled: false,
              pending_claim_legacy_id: null,
              pending_claim_role: null,
              claim_verified_at: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          ],
        };
      },
    } as any;

    const pgStore = new PostgresUserAccessStore(() => fakePool);
    const row = await pgStore.ensureUserAccess("pg-user-1");
    assert.equal(row.authUserId, "pg-user-1");
    assert.equal(row.role, "student");
    assert.ok(queries.some((q) => q.text.includes("$1") && q.values?.[0] === "pg-user-1"));
  });

  // -------------------------------------------------------------------------
  // 18. Production configuration validation
  // -------------------------------------------------------------------------
  it("18. validateProductionConfig rejects missing/placeholder/HTTP values and accepts valid HTTPS config", () => {
    const invalid = validateProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "MY_DATABASE_URL",
      BETTER_AUTH_SECRET: "short",
      BETTER_AUTH_URL: "http://growth-mastery.onrender.com",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "YOUR_SECRET",
    } as any);
    assert.equal(invalid.valid, false);
    assert.ok(invalid.errors.length >= 5);

    const valid = validateProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
      BETTER_AUTH_SECRET: "x".repeat(48),
      BETTER_AUTH_URL: "https://growth-mastery.onrender.com",
      GOOGLE_CLIENT_ID: "123456.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "GOCSPX-real-format-secret",
    } as any);
    assert.equal(valid.valid, true);
    assert.equal(valid.errors.length, 0);
  });

  // -------------------------------------------------------------------------
  // 19. Existing application functionality (end-to-end authenticated)
  // -------------------------------------------------------------------------
  it("19. Authenticated student retains full course, assessment grading, skill-gap, recommendation, and AI tutor flows", async () => {
    const domRes = await fetch(`${baseUrl}/api/v1/domains`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(domRes.status, 200);
    const domains = (await domRes.json()) as any[];
    assert.ok(domains.length > 0);
    const firstDomainId = domains[0].id;

    // Start assessment
    const startRes = await fetch(`${baseUrl}/api/v1/assessments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: studentCookieJar.header() },
      body: JSON.stringify({ domainId: firstDomainId, aiGenerated: false, count: 10 }),
    });
    assert.equal(startRes.status, 200);
    const assessment = (await startRes.json()) as any;
    assert.ok(assessment.id && assessment.questions.length > 0);
    // Ensure answer keys are stripped before submission
    assert.equal(assessment.questions[0].correctAnswer, "");

    // Submit assessment
    const answers: Record<string, string> = {};
    for (const q of assessment.questions) {
      answers[q.id] = q.options?.[0] || "test";
    }
    const submitRes = await fetch(`${baseUrl}/api/v1/assessments/${assessment.id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: studentCookieJar.header() },
      body: JSON.stringify({ answers }),
    });
    assert.equal(submitRes.status, 200);
    const result = (await submitRes.json()) as any;
    assert.equal(typeof result.overallScore, "number");
    assert.equal(result.assessment.status, "completed");

    // Verify skill gaps & recommendations readable
    const gapsRes = await fetch(`${baseUrl}/api/v1/skill-gaps`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(gapsRes.status, 200);
    const recRes = await fetch(`${baseUrl}/api/v1/recommendations`, {
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(recRes.status, 200);

    // Verify AI Tutor conversation creation + deletion works for authenticated user
    const convRes = await fetch(`${baseUrl}/api/v1/ai-tutor/conversations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: studentCookieJar.header() },
      body: JSON.stringify({ title: "Auth Regression Tutor Check" }),
    });
    assert.equal(convRes.status, 200);
    const conv = (await convRes.json()) as any;
    const delRes = await fetch(`${baseUrl}/api/v1/ai-tutor/conversations/${conv.id}`, {
      method: "DELETE",
      headers: { Cookie: studentCookieJar.header() },
    });
    assert.equal(delRes.status, 200);
  });

  // -------------------------------------------------------------------------
  // 20. Render production bundle structure check
  // -------------------------------------------------------------------------
  it("20. Package scripts target ESM production bundle (dist/server.mjs) for Better Auth Express compatibility", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8"));
    assert.equal(pkg.type, "module");
    assert.ok(pkg.scripts.build.includes("--format=esm"));
    assert.ok(pkg.scripts.build.includes("--outfile=dist/server.mjs"));
    assert.equal(pkg.scripts.start, "node dist/server.mjs");
  });

  // -------------------------------------------------------------------------
  // 21. Supabase IPv4 Session Pooler URL inspection & ENETUNREACH diagnostics
  // -------------------------------------------------------------------------
  it("21. inspectDatabaseUrl and describeDatabaseError accurately classify IPv6 ENETUNREACH and Supabase pooler hosts", () => {
    const directUrl = "postgresql://postgres:secret@db.abcdefghijklmnop.supabase.co:5432/postgres";
    const directMeta = inspectDatabaseUrl(directUrl);
    assert.equal(directMeta.configured, true);
    assert.equal(directMeta.isDirectSupabaseHost, true);
    assert.equal(directMeta.isSupabasePooler, false);
    assert.equal(directMeta.poolerMode, "none");

    const sessionPoolerUrl =
      "postgresql://postgres.abcdefghijklmnop:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require";
    const sessionMeta = inspectDatabaseUrl(sessionPoolerUrl);
    assert.equal(sessionMeta.isDirectSupabaseHost, false);
    assert.equal(sessionMeta.isSupabasePooler, true);
    assert.equal(sessionMeta.poolerMode, "session");

    const txPoolerMeta = inspectDatabaseUrl(
      "postgresql://postgres.abcdefghijklmnop:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres"
    );
    assert.equal(txPoolerMeta.poolerMode, "transaction");

    const enetunreach = Object.assign(
      new Error("connect ENETUNREACH 2406:da18:100::1:5432 - Local (:::0)"),
      { code: "ENETUNREACH", address: "2406:da18:100::1" }
    );
    const diag = describeDatabaseError(enetunreach, directUrl);
    assert.equal(diag.isDatabaseError, true);
    assert.equal(diag.isConnectivityError, true);
    assert.equal(diag.isIpv6Unreachable, true);
    assert.equal(diag.code, "ENETUNREACH");
    assert.match(diag.hint, /Session Pooler/i);
    assert.ok(!diag.publicMessage.includes("secret"));
    assert.ok(!diag.hint.includes("secret"));

    const authFail = describeDatabaseError(Object.assign(new Error("password authentication failed"), { code: "28P01" }), sessionPoolerUrl);
    assert.equal(authFail.isDatabaseError, true);
    assert.equal(authFail.code, "28P01");

    const missingTable = describeDatabaseError(Object.assign(new Error("relation does not exist"), { code: "42P01" }), sessionPoolerUrl);
    assert.equal(missingTable.isDatabaseError, true);
    assert.equal(missingTable.code, "42P01");

    const sslErr = describeDatabaseError(new Error("SELF_SIGNED_CERT_IN_CHAIN"), sessionPoolerUrl);
    assert.equal(sslErr.isDatabaseError, true);
    assert.match(sslErr.hint, /DB_SSL_STRICT/i);
  });

  // -------------------------------------------------------------------------
  // 22. PostgreSQL pool SSL mode normalization
  // -------------------------------------------------------------------------
  it("22. buildPoolConfig strips sslmode=require when DB_SSL_STRICT is false and enforces verify-full when requested", () => {
    const prevStrict = process.env.DB_SSL_STRICT;
    try {
      delete process.env.DB_SSL_STRICT;
      const requireConfig = buildPoolConfig(
        "postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require"
      );
      assert.ok(requireConfig.connectionString && !requireConfig.connectionString.includes("sslmode=require"));
      assert.deepEqual(requireConfig.ssl, { rejectUnauthorized: false });

      const verifyFullConfig = buildPoolConfig(
        "postgresql://postgres.ref:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full"
      );
      assert.ok(verifyFullConfig.connectionString && verifyFullConfig.connectionString.includes("sslmode=verify-full"));
      assert.deepEqual(verifyFullConfig.ssl, { rejectUnauthorized: true });
    } finally {
      if (prevStrict === undefined) delete process.env.DB_SSL_STRICT;
      else process.env.DB_SSL_STRICT = prevStrict;
    }
  });

  // -------------------------------------------------------------------------
  // 23. Production config warnings & enriched /healthz + middleware 503
  // -------------------------------------------------------------------------
  it("23. validateProductionConfig warns on direct Supabase host; /healthz reports app & DB independently; requireAuth returns 503 on DB error", async () => {
    const warnResult = validateProductionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://postgres:pw@db.abcdefghijklmnop.supabase.co:5432/postgres",
      BETTER_AUTH_SECRET: "x".repeat(48),
      BETTER_AUTH_URL: "https://growth-mastery.onrender.com",
      GOOGLE_CLIENT_ID: "123456.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "GOCSPX-real-format-secret",
    } as any);
    assert.equal(warnResult.valid, true);
    assert.ok((warnResult.warnings || []).some((w) => /IPv6-only/i.test(w)));

    const healthRes = await fetch(`${baseUrl}/healthz`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as any;
    assert.equal(healthJson.app, "ok");
    assert.equal(healthJson.database, "connected");
    assert.equal(healthJson.checks?.app?.status, "ok");
    assert.equal(healthJson.checks?.database?.status, "connected");

    // Middleware returns 503 (not 401) when session lookup hits a DB connectivity failure
    const failingFactory = createAuthMiddlewareFactory({
      getSessionFromHeaders: async () => {
        throw Object.assign(new Error("connect ENETUNREACH 2406:da18::1:5432 - Local (:::0)"), {
          code: "ENETUNREACH",
          address: "2406:da18::1",
        });
      },
      getAccessStore: () => accessStore,
      syncAppProfile: () => {
        throw new Error("should not be called");
      },
    });
    const handler = failingFactory.requireAuth();
    let capturedStatus = 0;
    let capturedBody: any = null;
    const mockReq = { headers: {} } as any;
    const mockRes = {
      status(code: number) {
        capturedStatus = code;
        return this;
      },
      json(body: any) {
        capturedBody = body;
        return this;
      },
    } as any;
    await handler(mockReq, mockRes, () => {
      throw new Error("next() must not be called on DB error");
    });
    assert.equal(capturedStatus, 503);
    assert.equal(capturedBody?.code, "ENETUNREACH");
  });
});
