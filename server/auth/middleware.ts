import type express from "express";
import { fromNodeHeaders } from "better-auth/node";
import { User, UserRole } from "../../src/types";
import { auth as defaultAuth } from "./index";
import {
  describeDatabaseError,
  getUserAccessStore,
  safeLogDatabaseError,
  type GmUserAccessRecord,
  type UserAccessStore,
} from "../db/pool";
import { db } from "../db";
import { hasRole, sanitizeUserForClient } from "./permissions";

export interface BetterAuthSessionUser {
  id: string;
  email: string;
  name: string;
  emailVerified?: boolean;
  image?: string | null;
  createdAt?: string | Date;
}

export interface BetterAuthSessionResult {
  session: {
    id: string;
    userId: string;
    expiresAt: string | Date;
  };
  user: BetterAuthSessionUser;
}

export interface AuthenticatedRequest extends express.Request {
  authSession?: BetterAuthSessionResult;
  userAccess?: GmUserAccessRecord;
  appUserId?: string;
  currentUser?: User;
}

export interface AuthMiddlewareDeps {
  getSessionFromHeaders: (headers: Headers) => Promise<BetterAuthSessionResult | null>;
  getAccessStore: () => UserAccessStore;
  syncAppProfile: (params: {
    appUserId: string;
    authUser: BetterAuthSessionUser;
    access: GmUserAccessRecord;
  }) => User;
}

const defaultDeps: AuthMiddlewareDeps = {
  getSessionFromHeaders: async (headers) => {
    const result = await defaultAuth.api.getSession({ headers });
    if (!result || !result.user || !result.session) return null;
    return result as unknown as BetterAuthSessionResult;
  },
  getAccessStore: getUserAccessStore,
  syncAppProfile: ({ appUserId, authUser, access }) => {
    return db.ensureSyncedAppUser({
      id: appUserId,
      email: authUser.email,
      name: authUser.name || authUser.email.split("@")[0],
      role: access.role,
      disabled: access.disabled,
    });
  },
};

export function createAuthMiddlewareFactory(deps: AuthMiddlewareDeps = defaultDeps) {
  function requireAuth(): express.RequestHandler {
    return async (req: AuthenticatedRequest, res, next) => {
      try {
        // Better Auth strictly validates signed/DB-backed session cookies via fromNodeHeaders.
        // Raw x-user-id headers, arbitrary Bearer user IDs, and unsigned cookies are NEVER trusted.
        const headers = fromNodeHeaders(req.headers);
        const session = await deps.getSessionFromHeaders(headers);

        if (!session || !session.user?.id) {
          return res.status(401).json({
            error: "Authentication required. Please sign in to continue.",
          });
        }

        const accessStore = deps.getAccessStore();
        const access = await accessStore.ensureUserAccess(session.user.id);
        const appUserId = access.legacyUserId || session.user.id;
        const appUser = deps.syncAppProfile({
          appUserId,
          authUser: session.user,
          access,
        });

        req.authSession = session;
        req.userAccess = access;
        req.appUserId = appUserId;
        req.currentUser = sanitizeUserForClient({
          ...appUser,
          role: access.role,
          disabled: access.disabled,
          authUserId: session.user.id,
          legacyUserId: access.legacyUserId || undefined,
          pendingClaimRole: access.pendingClaimRole || undefined,
          pendingClaimLegacyId: access.pendingClaimLegacyId || undefined,
          emailVerified: Boolean(session.user.emailVerified),
          image: session.user.image || undefined,
        });

        return next();
      } catch (err: unknown) {
        const diag = describeDatabaseError(err);
        if (diag.isDatabaseError) {
          safeLogDatabaseError("auth-middleware", err);
          return res.status(503).json({
            error: diag.publicMessage,
            code: diag.code,
          });
        }
        const safeMsg =
          err instanceof Error && err.message
            ? err.message.slice(0, 200)
            : "Authentication verification failed";
        console.error("[AUTH MIDDLEWARE ERROR]", safeMsg);
        return res.status(401).json({
          error: "Invalid or expired session. Please sign in again.",
        });
      }
    };
  }

  function requireActiveAccount(): express.RequestHandler {
    return (req: AuthenticatedRequest, res, next) => {
      if (!req.authSession || !req.userAccess) {
        return res.status(401).json({ error: "Authentication required." });
      }
      if (req.userAccess.disabled) {
        return res.status(403).json({
          error: "This account has been disabled by an administrator.",
        });
      }
      return next();
    };
  }

  function requireRole(...allowedRoles: UserRole[]): express.RequestHandler {
    return (req: AuthenticatedRequest, res, next) => {
      if (!req.authSession || !req.userAccess) {
        return res.status(401).json({ error: "Authentication required." });
      }
      if (req.userAccess.disabled) {
        return res.status(403).json({
          error: "This account has been disabled by an administrator.",
        });
      }
      if (!hasRole(req.userAccess.role, allowedRoles)) {
        return res.status(403).json({
          error: "Access denied. Insufficient role permissions.",
        });
      }
      return next();
    };
  }

  return {
    requireAuth,
    requireActiveAccount,
    requireRole,
  };
}

const defaultMiddlewares = createAuthMiddlewareFactory();

export const requireAuth = defaultMiddlewares.requireAuth;
export const requireActiveAccount = defaultMiddlewares.requireActiveAccount;
export const requireRole = defaultMiddlewares.requireRole;
