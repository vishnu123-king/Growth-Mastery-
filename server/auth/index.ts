import "dotenv/config";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { PostgresDialect, type Dialect } from "kysely";
import { getPgPoolForAuth, getUserAccessStore, type UserAccessStore } from "../db/pool";
import { getAuthBaseUrl, getTrustedOrigins } from "../config/env";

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
    // Development-only ephemeral fallback; production startup validates >=32-char BETTER_AUTH_SECRET
    (process.env.NODE_ENV === "production"
      ? ""
      : "dev-only-better-auth-secret-change-in-production-32chars");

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
              console.error(
                "[AUTH HOOK] Failed to provision gm_user_access for user:",
                user.id,
                err
              );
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
