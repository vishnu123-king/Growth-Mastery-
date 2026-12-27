import "dotenv/config";
import crypto from "node:crypto";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { PostgresDialect, type Dialect } from "kysely";
import {
  describeDatabaseError,
  getPgPoolForAuth,
  getUserAccessStore,
  safeLogDatabaseError,
  type UserAccessStore,
} from "../db/pool";
import { getAuthBaseUrl, getTrustedOrigins } from "../config/env";

let cachedDevAuthSecret: string | null = null;
function getEphemeralDevAuthSecret(): string {
  if (!cachedDevAuthSecret) {
    cachedDevAuthSecret = crypto.randomBytes(32).toString("hex");
    if (process.env.NODE_ENV !== "test") {
      console.warn(
        "[AUTH CONFIG] BETTER_AUTH_SECRET is not set; using an ephemeral random secret for this dev process. Set BETTER_AUTH_SECRET in .env to persist sessions across restarts."
      );
    }
  }
  return cachedDevAuthSecret;
}

export interface CreateAuthParams {
  dialect?: Dialect;
  databaseType?: "postgres" | "sqlite";
  schemaName?: string;
  baseURL?: string;
  secret?: string;
  trustedOrigins?: string[];
  googleClientId?: string;
  googleClientSecret?: string;
  accessStore?: UserAccessStore;
  rateLimitEnabled?: boolean;
}

export function buildBetterAuthOptions(params: CreateAuthParams = {}): BetterAuthOptions {
  const baseURL = params.baseURL || getAuthBaseUrl();
  const isProdOrHttps =
    process.env.NODE_ENV === "production" || baseURL.startsWith("https://");

  const secret =
    params.secret ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    // Development-only ephemeral secret; production startup validates >=32-char BETTER_AUTH_SECRET
    (process.env.NODE_ENV === "production"
      ? ""
      : getEphemeralDevAuthSecret());

  const googleClientId =
    params.googleClientId || process.env.GOOGLE_CLIENT_ID?.trim() || "";
  const googleClientSecret =
    params.googleClientSecret || process.env.GOOGLE_CLIENT_SECRET?.trim() || "";

  const accessStore = params.accessStore || getUserAccessStore();

  const dbConfig: BetterAuthOptions["database"] = params.dialect
    ? {
        dialect: params.dialect,
        type: params.databaseType || "postgres",
        ...(params.schemaName ? { schemaName: params.schemaName } : {}),
      }
    : {
        dialect: new PostgresDialect({
          pool: getPgPoolForAuth(),
        }),
        type: "postgres",
        schemaName: "better_auth",
      };

  const socialProviders: BetterAuthOptions["socialProviders"] =
    googleClientId && googleClientSecret
      ? {
          google: {
            clientId: googleClientId,
            clientSecret: googleClientSecret,
            scope: ["openid", "email", "profile"],
            disableDefaultScope: true,
            includeGrantedScopes: false,
            accessType: "online",
            prompt: "select_account",
          },
        }
      : undefined;

  return {
    appName: "Growth-Mastery",
    baseURL,
    secret,
    trustedOrigins: params.trustedOrigins || getTrustedOrigins(),
    database: dbConfig,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true,
    },
    ...(socialProviders ? { socialProviders } : {}),
    account: {
      updateAccountOnSignIn: true,
      accountLinking: {
        enabled: true,
        // Never auto-merge accounts solely by email address on OAuth sign-in
        disableImplicitLinking: true,
        allowDifferentEmails: false,
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh daily on activity
      cookieCache: {
        enabled: false, // Persistent PostgreSQL-backed sessions only
      },
    },
    rateLimit: {
      enabled: params.rateLimitEnabled ?? process.env.NODE_ENV !== "test",
      window: 60,
      max: 60,
    },
    advanced: {
      useSecureCookies: isProdOrHttps,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: isProdOrHttps,
      },
    },
    onAPIError: {
      onError: (error, ctx) => {
        const path = (ctx as { path?: string } | undefined)?.path || "unknown";
        const diag = describeDatabaseError(error);
        if (diag.isDatabaseError) {
          safeLogDatabaseError(`better-auth:${path}`, error);
          return;
        }
        const errObj = error as { status?: number; statusCode?: number; code?: string; name?: string; message?: string } | null;
        const safeMeta = {
          path,
          status: errObj?.status || errObj?.statusCode || null,
          code: errObj?.code || errObj?.name || "AUTH_ERROR",
          message: typeof errObj?.message === "string" ? errObj.message.slice(0, 200) : "Authentication request error",
        };
        console.error("[AUTH API ERROR]", JSON.stringify(safeMeta));
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            // Social OAuth registrations must have a provider-verified email address
            const isOAuthFlow = Boolean(ctx?.path?.includes("/callback"));
            if (isOAuthFlow && user.emailVerified !== true) {
              return false;
            }
            return { data: user };
          },
          after: async (user) => {
            try {
              // Idempotently provision application authorization row with default role 'student'
              await accessStore.ensureUserAccess(user.id);
            } catch (err) {
              safeLogDatabaseError(`auth-hook-provision:${user.id}`, err);
            }
          },
        },
      },
    },
  };
}

export function createAuth(params: CreateAuthParams = {}) {
  return betterAuth(buildBetterAuthOptions(params));
}

export const auth = createAuth();
export default auth;
