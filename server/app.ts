import express from "express";
import path from "node:path";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { toNodeHandler } from "better-auth/node";
import { auth as defaultAuth } from "./auth/index";
import {
  AuthenticatedRequest,
  createAuthMiddlewareFactory,
} from "./auth/middleware";
import { normalizeRole, sanitizeUserForClient } from "./auth/permissions";
import {
  checkDatabaseConnectivity,
  describeDatabaseError,
  getPgPool,
  getUserAccessStore,
  LegacyAccountConflictError,
  safeLogDatabaseError,
  type DatabaseHealthCheckResult,
  type UserAccessStore,
} from "./db/pool";
import { isDatabaseConfigured } from "./config/env";
import { db } from "./db";
import { Question, QuizQuestion } from "../src/types";

// AI & curriculum services
import { QuestionGeneratorService } from "./ai/question_generator";
import { CourseGeneratorService, parseTopicsInput } from "./ai/course_generator";
import { ResourceFinderService } from "./ai/resource_finder";
import { QuizGeneratorService } from "./ai/quiz_generator";
import { SkillGapAnalyzerService } from "./ai/skill_gap_analyzer";
import { AITutorService } from "./ai/tutor";
import { aiConfigManager } from "./ai/config";
import { AIProviderFactory } from "./ai/factory";
import { practiceSourcesStore } from "./practice_sources";
import { masteryService } from "./mastery/mastery.service";
import {
  buildPublicUserProfile,
  listProfileDirectory,
  ProfileValidationError,
  sanitizeProfileUpdate,
} from "./profiles/profile.service";
import { plannerService } from "./planner/planner.service";
import {
  PlannerAccessError,
  PlannerValidationError,
} from "./planner/planner.types";

// Security helper: strip answer keys and explanations from active assessments
function toStudentSafeAssessment(assessment: any) {
  if (assessment.status === "completed") {
    return assessment;
  }
  return {
    ...assessment,
    questions: (assessment.questions || []).map((q: any) => ({
      ...q,
      correctAnswer: "",
      acceptedAnswers: [],
      explanation: "",
    })),
  };
}

export interface CreateServerAppOptions {
  authHandler?: express.RequestHandler;
  authInstance?: typeof defaultAuth;
  accessStore?: UserAccessStore;
  authMiddlewares?: ReturnType<typeof createAuthMiddlewareFactory>;
  checkDbFn?: () => Promise<Partial<DatabaseHealthCheckResult> & { connected: boolean; configured: boolean }>;
  enableRateLimit?: boolean;
  serveFrontend?: boolean;
}

export async function createServerApp(options: CreateServerAppOptions = {}) {
  const app = express();

  // Render reverse proxy support (X-Forwarded-For, X-Forwarded-Proto)
  app.set("trust proxy", 1);

  // Security headers via Helmet (iframe-safe for AI Studio preview, strict HSTS/noSniff/referrer)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    })
  );

  // Health probe for Render & uptime monitoring (before auth & heavy middleware)
  const checkDb = options.checkDbFn || checkDatabaseConnectivity;
  app.get("/healthz", async (_req, res) => {
    const dbState = await checkDb();
    const isProd = process.env.NODE_ENV === "production";
    const dbStatus = dbState.connected
      ? "connected"
      : dbState.configured
      ? "disconnected"
      : "unconfigured";

    const payload = {
      status: dbState.connected ? "ok" : "degraded",
      app: "ok",
      database: dbStatus,
      checks: {
        app: { status: "ok" },
        database: {
          status: dbStatus,
          configured: dbState.configured,
          host: dbState.host,
          port: dbState.port,
          poolerType: dbState.poolerType,
          isDirectSupabaseHost: dbState.isDirectSupabaseHost,
          latencyMs: dbState.latencyMs,
          errorCode: dbState.errorCode,
          hint: dbState.hint,
        },
      },
      timestamp: new Date().toISOString(),
    };

    if (!dbState.connected && (isProd || dbState.configured)) {
      return res.status(503).json(payload);
    }
    return res.status(200).json(payload);
  });

  // Rate limiting on auth and sensitive mutation routes
  const useRateLimit = options.enableRateLimit ?? process.env.NODE_ENV !== "test";
  if (useRateLimit) {
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 120,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Too many authentication requests. Please wait and try again." },
    });
    app.use("/api/auth", authLimiter);

    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Rate limit exceeded. Please slow down." },
    });
    app.use("/api/v1", apiLimiter);
  }

  // CRITICAL (Express 4 + Better Auth): Mount Better Auth handler BEFORE express.json()!
  const authInstance = options.authInstance || defaultAuth;
  const authHandler = options.authHandler || toNodeHandler(authInstance);
  app.all("/api/auth/*", async (req, res, next) => {
    const usingDefaultAuth = !options.authHandler && !options.authInstance;
    const authPath = req.path.toLowerCase();

    if (usingDefaultAuth) {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({
          code: "DB_UNCONFIGURED",
          message: "Authentication database is not configured yet.",
          error: "Supabase DATABASE_URL is not configured. Configure PostgreSQL before signing in.",
        });
      }

      if (req.method === "POST" && authPath === "/api/auth/sign-in/social") {
        const gClientId = process.env.GOOGLE_CLIENT_ID?.trim() || "";
        const gClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || "";
        const placeholderRe = /^(MY_|YOUR_|REPLACE_|CHANGEME|example)/i;
        if (
          !gClientId ||
          !gClientSecret ||
          placeholderRe.test(gClientId) ||
          placeholderRe.test(gClientSecret)
        ) {
          return res.status(503).json({
            code: "GOOGLE_OAUTH_NOT_CONFIGURED",
            message:
              "Google Sign-In is not configured on the server yet (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).",
          });
        }
      }

      if (
        req.method === "POST" &&
        (authPath === "/api/auth/sign-in/social" ||
          authPath === "/api/auth/sign-in/email" ||
          authPath === "/api/auth/sign-up/email")
      ) {
        const dbState = await checkDb();
        if (!dbState.connected) {
          return res.status(503).json({
            code: dbState.errorCode || "DATABASE_UNREACHABLE",
            message:
              dbState.error ||
              "Authentication database is currently unreachable. Please try again later.",
          });
        }
      }
    }

    try {
      return await authHandler(req, res, next);
    } catch (err) {
      const diag = describeDatabaseError(err);
      if (diag.isDatabaseError) {
        safeLogDatabaseError(`auth-route:${req.method}:${authPath}`, err);
        if (req.method === "GET" && authPath.startsWith("/api/auth/callback/")) {
          return res.redirect("/?error=database_unreachable");
        }
        return res.status(503).json({
          code: diag.code,
          message: diag.publicMessage,
        });
      }
      return next(err);
    }
  });

  // JSON body parser mounted strictly AFTER Better Auth route handler
  app.use(express.json({ limit: "15mb" }));

  const accessStore = options.accessStore || getUserAccessStore();
  const middlewares =
    options.authMiddlewares ||
    createAuthMiddlewareFactory({
      getSessionFromHeaders: async (headers) => {
        const res = await authInstance.api.getSession({ headers });
        return res && res.user && res.session ? (res as any) : null;
      },
      getAccessStore: () => accessStore,
      syncAppProfile: ({ appUserId, authUser, access }) =>
        db.ensureSyncedAppUser({
          id: appUserId,
          email: authUser.email,
          name: authUser.name || authUser.email.split("@")[0],
          role: access.role,
          disabled: access.disabled,
        }),
    });

  const { requireAuth, requireActiveAccount, requireRole } = middlewares;

  // Enforce authenticated, non-disabled session across all /api/v1 routes
  app.use("/api/v1", requireAuth(), requireActiveAccount());

  // ==================== AUTHENTICATED SESSION & LEGACY ACCOUNT CLAIM ====================

  app.get("/api/v1/auth/me", (req: AuthenticatedRequest, res) => {
    res.json(req.currentUser);
  });

  app.patch("/api/v1/auth/me", (req: AuthenticatedRequest, res) => {
    const { learningPreferences } = req.body || {};
    const updated = db.updateUserPreferences(
      req.appUserId!,
      typeof learningPreferences === "string" ? learningPreferences : ""
    );
    res.json(
      sanitizeUserForClient({
        ...(updated || req.currentUser!),
        role: req.userAccess!.role,
        disabled: req.userAccess!.disabled,
        authUserId: req.userAccess!.authUserId,
        legacyUserId: req.userAccess!.legacyUserId || undefined,
      })
    );
  });

  // Safe account-claim mechanism for existing Growth-Mastery db.json profiles:
  // User must prove ownership with existing account credentials while authenticated via Better Auth.
  // Historical privileged roles (teacher/admin) require Admin review before role elevation.
  app.post("/api/v1/auth/claim-legacy-account", async (req: AuthenticatedRequest, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "Legacy email and password are required to verify ownership." });
    }

    const legacyUser = db.verifyLegacyAccountOwnership(String(email), String(password));
    if (!legacyUser) {
      return res.status(401).json({ error: "Invalid legacy account credentials." });
    }

    if (legacyUser.disabled) {
      return res.status(403).json({ error: "This legacy account has been disabled." });
    }

    try {
      const authUserId = req.userAccess!.authUserId;
      if (legacyUser.role === "teacher" || legacyUser.role === "admin") {
        const pending = await accessStore.requestPrivilegedClaim(
          authUserId,
          legacyUser.id,
          legacyUser.role
        );
        return res.status(202).json({
          status: "pending_admin_review",
          message:
            "Legacy account ownership verified. Privileged role restoration requires administrator approval; your active role remains student until reviewed.",
          access: pending,
        });
      }

      const linked = await accessStore.linkLegacyAccount(authUserId, legacyUser.id, "student");
      return res.json({
        status: "linked",
        message: "Your historical Growth-Mastery learning records have been linked safely.",
        access: linked,
      });
    } catch (err: any) {
      if (err instanceof LegacyAccountConflictError || err?.statusCode === 409) {
        return res.status(409).json({ error: err.message });
      }
      return res.status(400).json({ error: err?.message || "Account claim failed." });
    }
  });

  // ==================== FEATURE FLAGS ====================

  app.get(["/api/v1/features", "/api/v1/admin/features"], (_req, res) => {
    res.json(db.getFeatureFlags());
  });

  app.patch(["/api/v1/features", "/api/v1/admin/features"], requireRole("admin"), (req, res) => {
    const updated = db.updateFeatureFlags(req.body || {});
    res.json(updated);
  });

  app.post(["/api/v1/features", "/api/v1/admin/features"], requireRole("admin"), (req, res) => {
    const updated = db.updateFeatureFlags(req.body || {});
    res.json(updated);
  });

  // ==================== ADMIN USER & ROLE MANAGEMENT ====================

  app.get(["/api/v1/users", "/api/v1/admin/users"], requireRole("admin"), async (_req, res) => {
    try {
      const accessRows = await accessStore.listAll().catch(() => []);
      const accessByAnyId = new Map<string, typeof accessRows[number]>();
      for (const row of accessRows) {
        accessByAnyId.set(row.authUserId, row);
        if (row.legacyUserId) accessByAnyId.set(row.legacyUserId, row);
      }

      const dbUsers = db.getAllUsers().map((u) => {
        const access = accessByAnyId.get(u.id);
        return sanitizeUserForClient({
          ...u,
          role: access ? access.role : u.role,
          disabled: access ? access.disabled : Boolean(u.disabled),
          authUserId: access?.authUserId,
          legacyUserId: access?.legacyUserId || undefined,
          pendingClaimRole: access?.pendingClaimRole || undefined,
          pendingClaimLegacyId: access?.pendingClaimLegacyId || undefined,
        });
      });

      // Also expose Better Auth users from PostgreSQL not yet materialized in db.json
      const knownIds = new Set(dbUsers.flatMap((u) => [u.id, u.authUserId].filter(Boolean)));
      for (const row of accessRows) {
        if (!knownIds.has(row.authUserId) && (!row.legacyUserId || !knownIds.has(row.legacyUserId))) {
          dbUsers.push({
            id: row.authUserId,
            authUserId: row.authUserId,
            email: row.authUserId,
            name: "Authenticated User",
            role: row.role,
            disabled: row.disabled,
            createdAt: row.createdAt,
            pendingClaimRole: row.pendingClaimRole || undefined,
            pendingClaimLegacyId: row.pendingClaimLegacyId || undefined,
          });
        }
      }

      res.json(dbUsers);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to list users" });
    }
  });

  app.post(["/api/v1/users", "/api/v1/admin/users"], requireRole("admin"), async (req, res) => {
    const { name, email, password, role, learningPreferences } = req.body || {};
    if (!name || !email) {
      return res.status(400).json({ error: "Name and email are required." });
    }
    const targetRole = normalizeRole(role);

    try {
      // Provision credential identity inside Better Auth when configured, then set role in gm_user_access
      let authUserId: string | undefined;
      if (isDatabaseConfigured() || options.authInstance) {
        try {
          const signUpResult = await authInstance.api.signUpEmail({
            body: {
              email: String(email).trim(),
              name: String(name).trim(),
              password: String(password || "Welcome123!"),
            },
          });
          authUserId = (signUpResult as any)?.user?.id;
        } catch (baErr: any) {
          return res.status(400).json({
            error: baErr?.message || "Failed to provision user identity in Better Auth.",
          });
        }
      }

      if (authUserId) {
        const access = await accessStore.updateRoleAndStatus(authUserId, {
          role: targetRole,
          disabled: false,
        });
        const synced = db.ensureSyncedAppUser({
          id: authUserId,
          email: String(email).trim(),
          name: String(name).trim(),
          role: access.role,
          disabled: access.disabled,
        });
        if (learningPreferences) {
          db.updateUserPreferences(synced.id, String(learningPreferences));
        }
        return res.status(201).json(
          sanitizeUserForClient({
            ...synced,
            authUserId,
            role: access.role,
            disabled: access.disabled,
          })
        );
      }

      const newUser = db.adminCreateUser({
        name: String(name).trim(),
        email: String(email).trim(),
        password: password ? String(password) : undefined,
        role: targetRole,
        learningPreferences,
      });
      return res.status(201).json(sanitizeUserForClient(newUser));
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || "Failed to create user." });
    }
  });

  app.patch(["/api/v1/users/:id", "/api/v1/admin/users/:id"], requireRole("admin"), async (req: AuthenticatedRequest, res) => {
    try {
      const targetId = req.params.id;
      const body = req.body || {};
      const nextRole = body.role !== undefined ? normalizeRole(body.role) : undefined;
      const nextDisabled = body.disabled !== undefined ? Boolean(body.disabled) : undefined;

      // Update Better Auth authorization record in public.gm_user_access if found
      const accessByAuth = await accessStore.getByAuthUserId(targetId).catch(() => null);
      const accessByLegacy = accessByAuth ? null : await accessStore.getByLegacyUserId(targetId).catch(() => null);
      const targetAccess = accessByAuth || accessByLegacy;

      if (targetAccess) {
        await accessStore.updateRoleAndStatus(targetAccess.authUserId, {
          ...(nextRole !== undefined ? { role: nextRole } : {}),
          ...(nextDisabled !== undefined ? { disabled: nextDisabled } : {}),
        });
      }

      const existingDbUser = db.getUserById(targetId) || (targetAccess?.legacyUserId ? db.getUserById(targetAccess.legacyUserId) : undefined);
      if (existingDbUser) {
        const updated = db.adminUpdateUser(existingDbUser.id, {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.email !== undefined ? { email: body.email } : {}),
          ...(nextRole !== undefined ? { role: nextRole } : {}),
          ...(nextDisabled !== undefined ? { disabled: nextDisabled } : {}),
          ...(body.featuresDisabled !== undefined ? { featuresDisabled: body.featuresDisabled } : {}),
          ...(body.learningPreferences !== undefined ? { learningPreferences: body.learningPreferences } : {}),
        });
        return res.json(sanitizeUserForClient(updated));
      }

      if (targetAccess) {
        const refreshed = await accessStore.getByAuthUserId(targetAccess.authUserId);
        return res.json(refreshed);
      }
      return res.status(404).json({ error: "User not found" });
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }
  });

  app.post(
    [
      "/api/v1/users/:id/password",
      "/api/v1/users/:id/reset-password",
      "/api/v1/admin/users/:id/password",
      "/api/v1/admin/users/:id/reset-password",
    ],
    requireRole("admin"),
    (req, res) => {
      const { newPassword } = req.body || {};
      try {
        db.adminResetPassword(req.params.id, newPassword);
        res.json({ success: true, message: "Password updated successfully" });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.post(
    [
      "/api/v1/users/:id/enable",
      "/api/v1/users/:id/disable",
      "/api/v1/admin/users/:id/enable",
      "/api/v1/admin/users/:id/disable",
    ],
    requireRole("admin"),
    async (req: AuthenticatedRequest, res) => {
      const isDisable = req.path.endsWith("/disable");
      const targetId = req.params.id;
      if (isDisable && (targetId === req.appUserId || targetId === req.userAccess?.authUserId)) {
        return res.status(400).json({ error: "Administrators cannot disable their own active account." });
      }
      try {
        const accessByAuth = await accessStore.getByAuthUserId(targetId).catch(() => null);
        const accessByLegacy = accessByAuth ? null : await accessStore.getByLegacyUserId(targetId).catch(() => null);
        const targetAccess = accessByAuth || accessByLegacy;
        if (targetAccess) {
          await accessStore.updateRoleAndStatus(targetAccess.authUserId, { disabled: isDisable });
        }
        const existingDbUser = db.getUserById(targetId);
        const updated = existingDbUser
          ? db.adminUpdateUser(existingDbUser.id, { disabled: isDisable })
          : null;
        return res.json({ success: true, user: updated ? sanitizeUserForClient(updated) : targetAccess });
      } catch (err: any) {
        return res.status(400).json({ error: err.message });
      }
    }
  );

  app.delete(["/api/v1/users/:id", "/api/v1/admin/users/:id"], requireRole("admin"), (req: AuthenticatedRequest, res) => {
    if (req.params.id === req.appUserId || req.params.id === req.userAccess?.authUserId) {
      return res.status(400).json({ error: "Cannot delete your own active administrator session." });
    }
    try {
      const success = db.adminDeleteUser(req.params.id);
      if (success) {
        res.json({ success: true });
      } else {
        res.status(404).json({ error: "User not found" });
      }
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Pending privileged legacy account claim review endpoints (Admin-only)
  app.get("/api/v1/admin/claims", requireRole("admin"), async (_req, res) => {
    try {
      const all = await accessStore.listAll();
      res.json(all.filter((r) => Boolean(r.pendingClaimLegacyId)));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load pending claims" });
    }
  });

  app.post("/api/v1/admin/claims/:authUserId/approve", requireRole("admin"), async (req, res) => {
    try {
      const approved = await accessStore.approvePendingClaim(req.params.authUserId);
      res.json({ success: true, access: approved });
    } catch (err: any) {
      if (err instanceof LegacyAccountConflictError || err?.statusCode === 409) {
        return res.status(409).json({ error: err.message });
      }
      res.status(400).json({ error: err?.message || "Failed to approve claim" });
    }
  });

  app.post("/api/v1/admin/claims/:authUserId/reject", requireRole("admin"), async (req, res) => {
    try {
      const rejected = await accessStore.rejectPendingClaim(req.params.authUserId);
      res.json({ success: true, access: rejected });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "Failed to reject claim" });
    }
  });

  // ==================== COURSES & LEARNING DOMAINS ====================

  app.get("/api/v1/domains", (req: AuthenticatedRequest, res) => {
    const role = req.userAccess!.role;
    let domains = db.getDomains();
    if (role === "student") {
      domains = domains.filter((d) => !d.studentId || d.studentId === req.appUserId);
    } else if (role === "teacher") {
      domains = domains.filter((d) => !d.studentId);
    }
    res.json(domains.map((d) => ({ ...d, resources: db.getResourcesByDomain(d.id) })));
  });

  app.get("/api/v1/domains/:id/competencies", (req, res) => {
    res.json(db.getCompetenciesByDomain(req.params.id));
  });

  app.get(["/api/v1/domains/:id/resources", "/api/v1/courses/:id/resources"], (req, res) => {
    const domain = db.getDomainById(req.params.id);
    if (!domain) return res.status(404).json({ error: "Course not found" });
    res.json(db.getResourcesByDomain(req.params.id));
  });

  app.post("/api/v1/ai/find-resources", requireRole("teacher", "admin"), async (req: AuthenticatedRequest, res) => {
    const { courseName, description, topics, maxResources } = req.body || {};
    const parsedTopics = parseTopicsInput(topics);

    if (!String(courseName || "").trim() && parsedTopics.length === 0) {
      return res.status(400).json({ error: "courseName or topics are required to search for free resources." });
    }

    try {
      const result = await ResourceFinderService.findFreeResources({
        courseName: String(courseName || parsedTopics.join(", ")).trim(),
        description: description ? String(description).trim() : undefined,
        topics: parsedTopics,
        maxResources: maxResources ? Number(maxResources) : undefined,
        userId: req.appUserId,
      });
      res.json({
        success: true,
        resources: result.resources,
        citationsCount: result.citationsCount,
        metadata: result.metadata,
      });
    } catch (err: any) {
      console.error("Web resource search failed:", err);
      res.status(500).json({
        error: err?.message || "Failed to search the internet for free learning resources.",
      });
    }
  });

  app.post(
    ["/api/v1/courses/:id/discover-resources", "/api/v1/domains/:id/discover-resources"],
    requireRole("teacher", "admin"),
    async (req: AuthenticatedRequest, res) => {
      const domain = db.getDomainById(req.params.id);
      if (!domain) return res.status(404).json({ error: "Course not found" });

      const comps = db.getCompetenciesByDomain(domain.id);
      const topics =
        domain.topics && domain.topics.length > 0 ? domain.topics : comps.map((c) => c.name);

      try {
        const result = await ResourceFinderService.findFreeResources({
          courseName: domain.name,
          description: domain.description,
          topics,
          maxResources: Math.max(topics.length * 2, 6),
          userId: req.appUserId,
        });

        const saved = db.saveDomainResources(domain.id, result.resources, true);
        res.json({
          success: true,
          resources: saved,
          citationsCount: result.citationsCount,
          metadata: result.metadata,
        });
      } catch (err: any) {
        console.error("Discover course resources failed:", err);
        res.status(500).json({
          error: err?.message || "Failed to search web learning resources for this course.",
        });
      }
    }
  );

  app.post(
    ["/api/v1/ai/generate-course", "/api/v1/courses/generate-ai"],
    requireRole("teacher", "admin"),
    async (req: AuthenticatedRequest, res) => {
      const { courseName, topics, additionalContext, difficulty } = req.body || {};
      const parsedTopics = parseTopicsInput(topics);

      if (parsedTopics.length === 0 && !String(courseName || "").trim()) {
        return res.status(400).json({
          error: "Please specify the topics to include (e.g., Basics of Cloud Computing, IAM) or a course title.",
        });
      }

      try {
        const result = await CourseGeneratorService.generateCourse({
          courseName: courseName ? String(courseName).trim() : undefined,
          topics: parsedTopics,
          additionalContext: additionalContext ? String(additionalContext).trim() : undefined,
          difficulty: difficulty ? String(difficulty) : "intermediate",
          userId: req.appUserId,
        });

        let discoveredResources: any[] = [];
        let resourceSearchWarning = "";
        try {
          const searchRes = await ResourceFinderService.findFreeResources({
            courseName: result.data.courseName,
            description: result.data.description,
            topics: result.data.modules.map((m) => m.topicName),
            maxResources: Math.max(result.data.modules.length * 2, 6),
            userId: req.appUserId,
          });
          discoveredResources = searchRes.resources;
        } catch (searchErr: any) {
          console.warn("Web resource lookup skipped/warn:", searchErr?.message || searchErr);
          resourceSearchWarning = searchErr?.message || "Could not complete live web resource search.";
        }

        res.json({
          success: true,
          generatedCourse: result.data,
          discoveredResources,
          resourceSearchWarning: resourceSearchWarning || undefined,
          metadata: result.metadata,
        });
      } catch (err: any) {
        console.error("AI Course Generation failed:", err);
        res.status(500).json({
          error: err?.message || "Failed to generate course curriculum with AI.",
        });
      }
    }
  );

  // Students can create only personal self-study tracks; Teacher & Admin can create global courses
  app.post(["/api/v1/courses", "/api/v1/admin/courses"], async (req: AuthenticatedRequest, res) => {
    if (req.path.startsWith("/api/v1/admin/") && req.userAccess!.role === "student") {
      return res.status(403).json({ error: "Access denied. Insufficient role permissions." });
    }

    try {
      const role = req.userAccess!.role;
      const isStudent = role === "student";
      const isTeacher = role === "teacher";
      const parsedTopics = parseTopicsInput(req.body.topics);

      let learningResources = Array.isArray(req.body.learningResources) ? req.body.learningResources : [];
      if (learningResources.length === 0) {
        try {
          const searchRes = await ResourceFinderService.findFreeResources({
            courseName: String(req.body.name || "").trim(),
            description: String(req.body.description || "").trim(),
            topics: parsedTopics,
            maxResources: Math.max(parsedTopics.length * 2, 6),
            userId: req.appUserId,
          });
          learningResources = searchRes.resources;
        } catch (searchErr: any) {
          console.warn("Auto resource discovery during course creation failed:", searchErr?.message || searchErr);
        }
      }

      const newCourse = db.addDomain({
        ...req.body,
        topics: parsedTopics,
        learningResources,
        studentId: isStudent ? req.appUserId : undefined,
        instructorId: !isStudent ? req.appUserId : undefined,
        instructor: req.body.instructor || (isTeacher ? req.currentUser!.name : "Curriculum Faculty"),
        applyToAll: isStudent ? false : (req.body.applyToAll ?? true),
      });

      res.status(201).json({
        ...newCourse,
        resources: db.getResourcesByDomain(newCourse.id),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post("/api/v1/courses/:id/enroll", (req: AuthenticatedRequest, res) => {
    const user = db.getUserById(req.appUserId!);
    const domain = db.getDomainById(req.params.id);
    if (!user || !domain) return res.status(404).json({ error: "Course or user profile not found" });

    if (!user.enrolledCourseIds) user.enrolledCourseIds = [];
    const isEnrolled = user.enrolledCourseIds.includes(domain.id);
    if (isEnrolled) {
      user.enrolledCourseIds = user.enrolledCourseIds.filter((id) => id !== domain.id);
    } else {
      user.enrolledCourseIds.push(domain.id);
    }

    if (!domain.assignedStudentIds) domain.assignedStudentIds = [];
    if (isEnrolled) {
      domain.assignedStudentIds = domain.assignedStudentIds.filter((id) => id !== user.id);
    } else if (!domain.assignedStudentIds.includes(user.id)) {
      domain.assignedStudentIds.push(user.id);
    }
    domain.enrolledStudentsCount = domain.assignedStudentIds.length;
    db.save();

    res.json({ enrolled: !isEnrolled, course: domain });
  });

  app.patch(
    [
      "/api/v1/courses/:id",
      "/api/v1/admin/courses/:id",
      "/api/v1/courses/:id/deadline",
      "/api/v1/admin/courses/:id/deadline",
    ],
    requireRole("teacher", "admin"),
    (req, res) => {
      try {
        const updated = db.updateDomain(req.params.id, req.body);
        res.json(updated);
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.delete(["/api/v1/courses/:id", "/api/v1/admin/courses/:id"], requireRole("teacher", "admin"), (req, res) => {
    const success = db.deleteDomain(req.params.id);
    if (success) res.json({ success: true });
    else res.status(404).json({ error: "Course not found" });
  });

  app.post(
    [
      "/api/v1/courses/:id/assign",
      "/api/v1/courses/:id/assign-students",
      "/api/v1/admin/courses/:id/assign",
      "/api/v1/admin/courses/:id/assign-students",
    ],
    requireRole("teacher", "admin"),
    (req, res) => {
      const { studentIds } = req.body || {};
      try {
        const updatedCourse = db.assignStudentsToCourse(req.params.id, studentIds || []);
        res.json(updatedCourse);
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.post("/api/v1/admin/courses/:id/competencies", requireRole("teacher", "admin"), (req, res) => {
    try {
      const comp = db.addCompetency({ domainId: req.params.id, ...req.body });
      res.status(201).json(comp);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // ==================== AI QUESTION GENERATOR & EXAM TEMPLATES ====================

  app.post("/api/v1/ai/generate-questions", requireRole("teacher", "admin"), async (req: AuthenticatedRequest, res) => {
    const { domainId, domainName, count = 30, difficulty = "intermediate", topic = "" } = req.body || {};
    const targetDomain = domainId ? db.getDomainById(domainId) : undefined;
    const effectiveDomainName = domainName || targetDomain?.name || "Curriculum Development";
    const competencies = domainId ? db.getCompetenciesByDomain(domainId) : [];

    const effectiveComps =
      competencies.length > 0
        ? competencies.map((c) => ({ id: c.id, name: c.name }))
        : [
            { id: "comp-gen-1", name: `${effectiveDomainName} Fundamentals` },
            { id: "comp-gen-2", name: `${effectiveDomainName} Practical Application` },
            { id: "comp-gen-3", name: `${effectiveDomainName} Problem Solving & Optimization` },
          ];

    const desiredCount = Math.min(Math.max(Number(count) || 30, 1), 50);

    try {
      const response = await QuestionGeneratorService.generateQuestions({
        domainId: domainId || "custom",
        domainName: topic ? `${effectiveDomainName} (Specific Topic: ${topic})` : effectiveDomainName,
        competencies: effectiveComps,
        count: desiredCount,
        difficulty: difficulty || "intermediate",
        studentId: req.appUserId,
      });

      const questions: Question[] = response.data.questions.map((q: any) => ({
        id: `q-ai-${Math.random().toString(36).substr(2, 9)}`,
        assessmentId: "",
        competencyId: q.competency_id || effectiveComps[0]?.id || "comp-gen-1",
        questionText: q.question_text,
        questionType: q.question_type === "fill_blank" ? "fill_blank" : "mcq",
        options: q.question_type === "fill_blank" ? [] : q.options || [],
        correctAnswer: q.correct_option,
        acceptedAnswers: Array.isArray(q.accepted_answers) ? q.accepted_answers : undefined,
        explanation: q.explanation || "Detailed concept rationale.",
        difficulty: q.difficulty || difficulty || "intermediate",
      }));

      const finalQuestions = targetDomain
        ? db.buildDomainQuestionSet(targetDomain.id, desiredCount, questions)
        : questions;

      return res.json({ success: true, questions: finalQuestions, provider: response.metadata.provider });
    } catch (err: any) {
      console.warn("AI Question Generator fallback active:", err.message);
      if (targetDomain) {
        const fallbackQuestions = db.buildDomainQuestionSet(targetDomain.id, desiredCount);
        return res.json({
          success: true,
          questions: fallbackQuestions,
          provider: "Local AI Curriculum Engine",
        });
      }
      return res.status(500).json({ error: err?.message || "Failed to generate questions" });
    }
  });

  app.get("/api/v1/assessment-templates", (_req, res) => {
    res.json(db.getAssessmentTemplates());
  });

  app.post(
    ["/api/v1/assessment-templates", "/api/v1/admin/assessment-templates"],
    requireRole("teacher", "admin"),
    (req: AuthenticatedRequest, res) => {
      try {
        const template = db.createAssessmentTemplate({
          ...req.body,
          createdBy:
            req.currentUser?.name ||
            (req.userAccess!.role === "teacher" ? "Faculty Instructor" : "Administrator"),
        });
        res.status(201).json(template);
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  app.patch("/api/v1/admin/assessment-templates/:id", requireRole("teacher", "admin"), (req, res) => {
    try {
      const updated = db.updateAssessmentTemplate(req.params.id, req.body);
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete(
    ["/api/v1/assessment-templates/:id", "/api/v1/admin/assessment-templates/:id"],
    requireRole("teacher", "admin"),
    (req, res) => {
      const success = db.deleteAssessmentTemplate(req.params.id);
      if (success) res.json({ success: true });
      else res.status(404).json({ error: "Assessment template not found" });
    }
  );

  app.post(
    [
      "/api/v1/assessment-templates/:id/assign",
      "/api/v1/assessment-templates/:id/assign-students",
      "/api/v1/admin/assessment-templates/:id/assign",
      "/api/v1/admin/assessment-templates/:id/assign-students",
    ],
    requireRole("teacher", "admin"),
    (req, res) => {
      const { studentIds } = req.body || {};
      try {
        const updatedTemplate = db.assignStudentsToExam(req.params.id, studentIds || []);
        res.json(updatedTemplate);
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  // ==================== ASSESSMENTS & GRADING ====================

  app.post("/api/v1/assessments", async (req: AuthenticatedRequest, res) => {
    const { domainId, templateId, aiGenerated, count, difficulty, timeLimitMinutes, deadline } = req.body || {};
    const userId = req.appUserId!;

    if (!domainId && !templateId) {
      return res.status(400).json({ error: "domainId or templateId is required" });
    }

    const targetDomainId =
      domainId || (templateId ? db.getAssessmentTemplate(templateId)?.domainId : "") || "domain-python";
    const domain = db.getDomainById(targetDomainId);
    const competencies = db.getCompetenciesByDomain(targetDomainId);
    const qCount = count ? Math.min(Math.max(Number(count), 5), 50) : 30;
    const qDiff = difficulty || "mixed";

    if (templateId) {
      const template = db.getAssessmentTemplate(templateId);
      if (!template) {
        return res.status(404).json({ error: "This scheduled exam has been deleted by the instructor and is no longer available." });
      }
      const assessment = db.createAssessment(userId, targetDomainId, undefined, templateId, timeLimitMinutes, deadline);
      return res.json(toStudentSafeAssessment(assessment));
    }

    const features = db.getFeatureFlags();
    if (aiGenerated && features.enableAIAssessments) {
      const startLog = Date.now();
      try {
        const response = await QuestionGeneratorService.generateQuestions({
          domainId: targetDomainId,
          domainName: domain?.name || "Programming Domain",
          competencies: competencies.map((c) => ({ id: c.id, name: c.name })),
          count: qCount,
          difficulty: qDiff,
          studentId: userId,
        });

        const customQuestions: Question[] = response.data.questions.map((q: any) => ({
          id: `q-ai-${Math.random().toString(36).substr(2, 9)}`,
          assessmentId: "",
          competencyId: q.competency_id || competencies[0]?.id || "comp-py-fund",
          questionText: q.question_text,
          questionType: q.question_type === "fill_blank" ? "fill_blank" : "mcq",
          options: q.question_type === "fill_blank" ? [] : q.options || [],
          correctAnswer: q.correct_option,
          acceptedAnswers: Array.isArray(q.accepted_answers) ? q.accepted_answers : undefined,
          explanation: q.explanation || "No explanation provided.",
          difficulty: q.difficulty || "intermediate",
        }));

        const assessment = db.createAssessment(
          userId,
          targetDomainId,
          customQuestions,
          undefined,
          timeLimitMinutes,
          deadline,
          qCount
        );
        assessment.aiProvider = response.metadata.provider;
        assessment.aiModel = response.metadata.model;
        assessment.generationTimestamp = response.metadata.timestamp;
        assessment.promptVersion = response.metadata.promptVersion;
        db.save();

        db.addAIGenerationLog({
          studentId: userId,
          operation: "QUESTION_GENERATION",
          provider: response.metadata.provider,
          model: response.metadata.model,
          status: "success",
          latencyMs: Date.now() - startLog,
        });

        return res.json(toStudentSafeAssessment(assessment));
      } catch (err: any) {
        console.error("AI question generation failed, falling back smoothly to seed pool:", err);
      }
    }

    const assessment = db.createAssessment(
      userId,
      targetDomainId,
      undefined,
      undefined,
      timeLimitMinutes,
      deadline,
      qCount
    );
    res.json(toStudentSafeAssessment(assessment));
  });

  app.get("/api/v1/assessments/:id", (req: AuthenticatedRequest, res) => {
    const assessment = db.getAssessment(req.params.id);
    if (!assessment) {
      return res.status(404).json({ error: "Assessment not found" });
    }
    if (
      assessment.studentId !== req.appUserId &&
      req.userAccess!.role !== "admin" &&
      req.userAccess!.role !== "teacher"
    ) {
      return res.status(403).json({ error: "You are not authorized to access this assessment." });
    }
    res.json(toStudentSafeAssessment(assessment));
  });

  app.post("/api/v1/assessments/:id/submit", async (req: AuthenticatedRequest, res) => {
    const { answers, autoSubmittedReason } = req.body || {};
    const existing = db.getAssessment(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: "Assessment not found" });
    }
    if (
      existing.studentId !== req.appUserId &&
      req.userAccess!.role !== "admin" &&
      req.userAccess!.role !== "teacher"
    ) {
      return res.status(403).json({ error: "You cannot submit another user's assessment." });
    }

    if (!answers && !autoSubmittedReason) {
      return res.status(400).json({ error: "Answers are required" });
    }

    try {
      const result = db.submitAssessment(req.params.id, answers || {}, autoSubmittedReason);
      const assessment = db.getAssessment(req.params.id);
      if (!assessment) {
        return res.status(404).json({ error: "Assessment context missing" });
      }

      const features = db.getFeatureFlags();
      if (features.enableAIAssessments) {
        Promise.resolve().then(async () => {
          try {
            const assessmentScores = Object.values(result.topicBreakdown).map((tb) => ({
              competencyId: tb.competencyId,
              name: tb.competencyName,
              score: tb.percentage,
            }));

            const gapAnalysis = await SkillGapAnalyzerService.analyzeSkillGaps({
              studentId: req.appUserId!,
              domainId: assessment.domainId,
              assessmentScores,
              learningPreferences: req.currentUser!.learningPreferences,
            });

            gapAnalysis.data.skill_gaps.forEach((gap: any) => {
              const found = db.data.skillGaps.find(
                (g) => g.studentId === req.appUserId && g.competencyId === gap.competency_id
              );
              if (found) {
                found.level = gap.level;
                found.priority = gap.priority;
                found.reason = gap.reason;
                found.updatedAt = new Date().toISOString();
              }
            });
            db.save();
          } catch {
            // Background qualitative enrichment error ignored
          }
        });
      }

      let newlyEarnedBadges: any[] = [];
      let masterySummary: any = undefined;
      try {
        const evalResult = masteryService.evaluateAndPersistStudentMastery(assessment.studentId);
        newlyEarnedBadges = evalResult.newlyEarnedBadges;
        masterySummary = evalResult.profile.summary;
      } catch (masteryErr) {
        // Mastery/badge evaluation failure must NEVER invalidate a successfully graded assessment
        console.error("[MASTERY ENGINE] Post-submission evaluation failed:", masteryErr);
      }

      res.json({
        ...result,
        assessment,
        newlyEarnedBadges,
        masterySummary,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // ==================== SKILL MASTERY ENGINE & ACHIEVEMENT BADGES ====================

  app.get("/api/v1/mastery/badges", (_req, res) => {
    res.json(masteryService.getBadgeCatalog());
  });

  app.get("/api/v1/mastery/me", (req: AuthenticatedRequest, res) => {
    try {
      const profile = masteryService.getStudentMasteryProfile(req.appUserId!);
      return res.json(profile);
    } catch (err: any) {
      return res.status(404).json({ error: err?.message || "Student mastery profile not found." });
    }
  });

  app.get("/api/v1/mastery/me/badges", (req: AuthenticatedRequest, res) => {
    try {
      const badges = masteryService.getStudentBadges(req.appUserId!);
      return res.json(badges);
    } catch (err: any) {
      return res.status(404).json({ error: err?.message || "Student badge records not found." });
    }
  });

  app.get(
    "/api/v1/teacher/students/:studentId/mastery",
    requireRole("teacher", "admin"),
    (req: AuthenticatedRequest, res) => {
      const targetStudentId = String(req.params.studentId || "").trim();
      if (!targetStudentId) {
        return res.status(400).json({ error: "studentId parameter is required." });
      }

      const targetUser = db.getUserById(targetStudentId);
      if (!targetUser) {
        return res.status(404).json({ error: "Student profile not found." });
      }

      const requesterRole = req.userAccess!.role;
      if (requesterRole === "teacher") {
        if (!masteryService.canTeacherViewStudent(req.appUserId!, targetStudentId)) {
          return res.status(403).json({
            error: "Access denied. You are not authorized to view this student's mastery profile.",
          });
        }
      }

      try {
        const profile = masteryService.getStudentMasteryProfile(targetStudentId);
        return res.json(profile);
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Failed to evaluate student mastery." });
      }
    }
  );

  // ==================== STUDENT & TEACHER PROFILES ====================

  app.get("/api/v1/profiles", (req: AuthenticatedRequest, res) => {
    const role = typeof req.query.role === "string" ? req.query.role : "all";
    const query = typeof req.query.q === "string" ? req.query.q : "";
    const profiles = listProfileDirectory({ role, query });
    return res.json({ profiles });
  });

  app.get("/api/v1/profiles/me", (req: AuthenticatedRequest, res) => {
    const user = db.getUserById(req.appUserId!);
    if (!user || user.disabled) {
      return res.status(404).json({ error: "Profile not found." });
    }
    const profile = buildPublicUserProfile(user, {
      userId: req.appUserId!,
      role: req.userAccess!.role,
    });
    return res.json(profile);
  });

  app.patch("/api/v1/profiles/me", (req: AuthenticatedRequest, res) => {
    const user = db.getUserById(req.appUserId!);
    if (!user || user.disabled) {
      return res.status(404).json({ error: "Profile not found." });
    }
    try {
      const patch = sanitizeProfileUpdate(req.body, user.role);
      const updated = db.updateUserProfile(user.id, patch);
      if (!updated) {
        return res.status(404).json({ error: "Profile not found." });
      }
      const profile = buildPublicUserProfile(updated, {
        userId: req.appUserId!,
        role: req.userAccess!.role,
      });
      return res.json(profile);
    } catch (err: any) {
      if (err instanceof ProfileValidationError) {
        return res.status(400).json({ error: err.message });
      }
      return res.status(500).json({ error: "Failed to update profile." });
    }
  });

  app.get("/api/v1/profiles/:userId", (req: AuthenticatedRequest, res) => {
    const targetUserId = String(req.params.userId || "").trim();
    if (!targetUserId) {
      return res.status(400).json({ error: "userId parameter is required." });
    }
    const targetUser = db.getUserById(targetUserId);
    if (!targetUser || targetUser.disabled) {
      return res.status(404).json({ error: "Profile not found." });
    }
    const profile = buildPublicUserProfile(targetUser, {
      userId: req.appUserId!,
      role: req.userAccess!.role,
    });
    return res.json(profile);
  });

  // ==================== SMART STUDY PLANNER ====================

  const handlePlannerError = (res: express.Response, err: any, fallback: string) => {
    if (err instanceof PlannerValidationError || err instanceof PlannerAccessError) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error("[Planner API]", err?.message || err);
    return res.status(500).json({ error: fallback });
  };

  app.get("/api/v1/planner/dashboard", (req: AuthenticatedRequest, res) => {
    try {
      return res.json(plannerService.getDashboardSummary(req.appUserId!));
    } catch (err) {
      return handlePlannerError(res, err, "Failed to load study planner dashboard.");
    }
  });

  app.get("/api/v1/planner/daily", (req: AuthenticatedRequest, res) => {
    try {
      const date = typeof req.query.date === "string" ? req.query.date : undefined;
      return res.json(plannerService.getDailyPlanner(req.appUserId!, date));
    } catch (err) {
      return handlePlannerError(res, err, "Failed to load daily planner.");
    }
  });

  app.get("/api/v1/planner/calendar", (req: AuthenticatedRequest, res) => {
    try {
      const view = req.query.view === "week" ? "week" : "month";
      const date = typeof req.query.date === "string" ? req.query.date : undefined;
      return res.json(plannerService.getCalendarView(req.appUserId!, view, date));
    } catch (err) {
      return handlePlannerError(res, err, "Failed to load calendar view.");
    }
  });

  app.get("/api/v1/planner/tasks", (req: AuthenticatedRequest, res) => {
    try {
      const tasks = plannerService.listTasks(req.appUserId!, {
        date: typeof req.query.date === "string" ? req.query.date : undefined,
        from: typeof req.query.from === "string" ? req.query.from : undefined,
        to: typeof req.query.to === "string" ? req.query.to : undefined,
        status: typeof req.query.status === "string" ? req.query.status : undefined,
      });
      return res.json({ tasks });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to list study tasks.");
    }
  });

  app.post("/api/v1/planner/tasks", (req: AuthenticatedRequest, res) => {
    try {
      const result = plannerService.createTask(req.appUserId!, req.body || {});
      return res.status(201).json(result);
    } catch (err) {
      return handlePlannerError(res, err, "Failed to create study task.");
    }
  });

  app.patch("/api/v1/planner/tasks/:id", (req: AuthenticatedRequest, res) => {
    try {
      const result = plannerService.updateTask(req.appUserId!, String(req.params.id), req.body || {});
      return res.json(result);
    } catch (err) {
      return handlePlannerError(res, err, "Failed to update study task.");
    }
  });

  app.post("/api/v1/planner/tasks/:id/complete", (req: AuthenticatedRequest, res) => {
    try {
      const completed =
        req.body && typeof req.body.completed === "boolean" ? req.body.completed : undefined;
      const task = plannerService.toggleTaskComplete(req.appUserId!, String(req.params.id), completed);
      return res.json({ task });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to update task completion.");
    }
  });

  app.delete("/api/v1/planner/tasks/:id", (req: AuthenticatedRequest, res) => {
    try {
      plannerService.deleteTask(req.appUserId!, String(req.params.id));
      return res.json({ ok: true });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to delete study task.");
    }
  });

  app.delete("/api/v1/planner/tasks", (req: AuthenticatedRequest, res) => {
    try {
      const date = typeof req.query.date === "string" ? req.query.date : "";
      const includeTeacher = req.query.includeTeacher === "true";
      const removedCount = plannerService.clearTasksForDate(req.appUserId!, date, includeTeacher);
      return res.json({ removedCount });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to clear tasks for date.");
    }
  });

  app.get("/api/v1/planner/goals", (req: AuthenticatedRequest, res) => {
    try {
      return res.json({ goals: plannerService.listGoals(req.appUserId!) });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to load study goals.");
    }
  });

  app.post("/api/v1/planner/goals", (req: AuthenticatedRequest, res) => {
    try {
      const goal = plannerService.createGoal(req.appUserId!, req.body || {});
      return res.status(201).json({ goal });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to create study goal.");
    }
  });

  app.patch("/api/v1/planner/goals/:id", (req: AuthenticatedRequest, res) => {
    try {
      const goal = plannerService.updateGoal(req.appUserId!, String(req.params.id), req.body || {});
      return res.json({ goal });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to update study goal.");
    }
  });

  app.delete("/api/v1/planner/goals/:id", (req: AuthenticatedRequest, res) => {
    try {
      plannerService.deleteGoal(req.appUserId!, String(req.params.id));
      return res.json({ ok: true });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to delete study goal.");
    }
  });

  app.get("/api/v1/planner/sessions", (req: AuthenticatedRequest, res) => {
    try {
      const limit = Number(req.query.limit || 50);
      return res.json({ sessions: plannerService.listSessions(req.appUserId!, limit) });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to list study sessions.");
    }
  });

  app.post("/api/v1/planner/sessions", (req: AuthenticatedRequest, res) => {
    try {
      const result = plannerService.logSession(req.appUserId!, req.body || {});
      return res.status(201).json(result);
    } catch (err) {
      return handlePlannerError(res, err, "Failed to record study session.");
    }
  });

  app.get("/api/v1/planner/deadlines", (req: AuthenticatedRequest, res) => {
    try {
      return res.json({ deadlines: plannerService.getUpcomingDeadlines(req.appUserId!) });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to load deadlines.");
    }
  });

  app.get("/api/v1/planner/analytics", (req: AuthenticatedRequest, res) => {
    try {
      const rangeDays = Number(req.query.rangeDays || 365);
      return res.json(plannerService.getAnalytics(req.appUserId!, Number.isFinite(rangeDays) ? rangeDays : 365));
    } catch (err) {
      return handlePlannerError(res, err, "Failed to load study analytics.");
    }
  });

  app.get("/api/v1/planner/recommendations", (req: AuthenticatedRequest, res) => {
    try {
      const dashboard = plannerService.getDashboardSummary(req.appUserId!);
      return res.json({ recommendations: dashboard.recommendations, method: "rule_based" });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to compute study recommendations.");
    }
  });

  app.post("/api/v1/planner/generate-plan", (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const result = plannerService.generatePlan(req.appUserId!, {
        startDate: typeof body.startDate === "string" ? body.startDate : undefined,
        days: Number(body.days || 5),
        minutesPerDay: Number(body.minutesPerDay || 90),
        apply: Boolean(body.apply),
      });
      return res.json(result);
    } catch (err) {
      return handlePlannerError(res, err, "Failed to generate study plan.");
    }
  });

  app.get("/api/v1/planner/reminders", (req: AuthenticatedRequest, res) => {
    try {
      const reminders = plannerService.syncAndListReminders(req.appUserId!);
      return res.json({
        reminders,
        unreadCount: reminders.filter((r) => !r.read).length,
      });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to load reminders.");
    }
  });

  app.post("/api/v1/planner/reminders/:id/dismiss", (req: AuthenticatedRequest, res) => {
    try {
      const reminder = plannerService.dismissReminder(req.appUserId!, String(req.params.id));
      return res.json({ reminder });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to dismiss reminder.");
    }
  });

  app.post("/api/v1/planner/reminders/read-all", (req: AuthenticatedRequest, res) => {
    try {
      const markedCount = plannerService.markAllRemindersRead(req.appUserId!);
      return res.json({ markedCount });
    } catch (err) {
      return handlePlannerError(res, err, "Failed to mark reminders as read.");
    }
  });

  // Teacher Smart Study Planner oversight (private notes strictly omitted)
  app.get(
    "/api/v1/teacher/planner/overview",
    requireRole("teacher", "admin"),
    (req: AuthenticatedRequest, res) => {
      try {
        return res.json(plannerService.getClassStudyOverview(req.appUserId!, req.userAccess!.role));
      } catch (err) {
        return handlePlannerError(res, err, "Failed to load class study overview.");
      }
    }
  );

  app.get(
    "/api/v1/teacher/planner/students/:studentId",
    requireRole("teacher", "admin"),
    (req: AuthenticatedRequest, res) => {
      try {
        const result = plannerService.getStudentStudySummaryForTeacher(
          req.appUserId!,
          req.userAccess!.role,
          String(req.params.studentId)
        );
        return res.json(result);
      } catch (err) {
        return handlePlannerError(res, err, "Failed to load student study summary.");
      }
    }
  );

  app.post(
    "/api/v1/teacher/planner/recommend-task",
    requireRole("teacher", "admin"),
    (req: AuthenticatedRequest, res) => {
      try {
        const teacher = db.getUserById(req.appUserId!);
        const body = req.body || {};
        const result = plannerService.recommendTask(
          req.appUserId!,
          req.userAccess!.role,
          teacher?.name || "Instructor",
          {
            studentIds: Array.isArray(body.studentIds) ? body.studentIds : undefined,
            assignToAll: Boolean(body.assignToAll),
            task: body.task || {},
          }
        );
        return res.status(201).json(result);
      } catch (err) {
        return handlePlannerError(res, err, "Failed to assign recommended study task.");
      }
    }
  );

  app.post(
    "/api/v1/teacher/planner/suggest-schedule",
    requireRole("teacher", "admin"),
    (req: AuthenticatedRequest, res) => {
      try {
        const teacher = db.getUserById(req.appUserId!);
        const body = req.body || {};
        const targetStudentId = String(body.studentId || "").trim();
        if (!targetStudentId) {
          return res.status(400).json({ error: "studentId is required." });
        }
        const result = plannerService.suggestScheduleForStudent(
          req.appUserId!,
          req.userAccess!.role,
          teacher?.name || "Instructor",
          targetStudentId,
          {
            startDate: typeof body.startDate === "string" ? body.startDate : undefined,
            days: Number(body.days || 5),
            minutesPerDay: Number(body.minutesPerDay || 90),
            apply: Boolean(body.apply),
          }
        );
        return res.json(result);
      } catch (err) {
        return handlePlannerError(res, err, "Failed to generate suggested schedule.");
      }
    }
  );

  // ==================== SKILL GAPS, RECOMMENDATIONS & PROGRESS ====================

  app.get("/api/v1/skill-gaps", (req: AuthenticatedRequest, res) => {
    res.json(db.getSkillGaps(req.appUserId!));
  });

  app.get("/api/v1/recommendations", (req: AuthenticatedRequest, res) => {
    res.json(db.getRecommendations(req.appUserId!));
  });

  app.post("/api/v1/recommendations/:id/complete", (req: AuthenticatedRequest, res) => {
    const rec = db.data.recommendations.find((r) => r.id === req.params.id);
    if (!rec) {
      return res.status(404).json({ error: "Recommendation not found" });
    }
    if (rec.studentId !== req.appUserId && req.userAccess!.role !== "admin") {
      return res.status(403).json({ error: "Access denied" });
    }
    const updated = db.completeRecommendation(req.params.id);
    res.json(updated);
  });

  app.get("/api/v1/progress", (req: AuthenticatedRequest, res) => {
    res.json(db.getProgressSummary(req.appUserId!));
  });

  // ==================== LEARNING MATERIALS & QUIZ STUDIO ====================

  app.post("/api/v1/materials", (req: AuthenticatedRequest, res) => {
    const { fileName, fileType, content } = req.body || {};
    if (!fileName || !content) {
      return res.status(400).json({ error: "fileName and content are required" });
    }
    const material = db.addMaterial(req.appUserId!, fileName, fileType || "text/plain", content);
    res.json(material);
  });

  app.get("/api/v1/materials", (req: AuthenticatedRequest, res) => {
    res.json(db.getMaterials(req.appUserId!));
  });

  app.post("/api/v1/quizzes/generate", async (req: AuthenticatedRequest, res) => {
    const { materialId } = req.body || {};
    const userId = req.appUserId!;
    if (!materialId) {
      return res.status(400).json({ error: "materialId is required" });
    }

    const material = db.getMaterial(materialId);
    if (!material) {
      return res.status(404).json({ error: "Material not found" });
    }
    if (material.studentId !== userId && req.userAccess!.role !== "admin") {
      return res.status(403).json({ error: "Access denied to this study material." });
    }

    const startLog = Date.now();
    try {
      const response = await QuizGeneratorService.generateQuizFromMaterial({
        materialTitle: material.fileName,
        materialContent: material.content,
        studentId: userId,
      });

      const generatedQuestions: QuizQuestion[] = response.data.questions.map((q: any) => ({
        id: "",
        quizId: "",
        questionText: q.questionText,
        options: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation || "Correct Answer based on material context.",
      }));

      const quiz = db.createQuiz(
        userId,
        materialId,
        response.data.title || `Reading Quiz: ${material.fileName}`,
        generatedQuestions
      );
      quiz.aiProvider = response.metadata.provider;
      quiz.aiModel = response.metadata.model;
      quiz.generationTimestamp = response.metadata.timestamp;
      quiz.promptVersion = response.metadata.promptVersion;
      db.save();

      db.addAIGenerationLog({
        studentId: userId,
        operation: "QUIZ_GENERATION",
        provider: response.metadata.provider,
        model: response.metadata.model,
        status: "success",
        latencyMs: Date.now() - startLog,
      });

      return res.json(quiz);
    } catch (err: any) {
      console.warn("AI Quiz Generator fallback triggered:", err?.message || err);
      const sentences = material.content
        .split(/[.!?\n]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 25);
      const mockQuestions: QuizQuestion[] = [];
      sentences.slice(0, 5).forEach((s, idx) => {
        const words = s.split(" ").filter((w) => w.length > 2);
        const ans = words.slice(0, 3).join(" ") || "Core Concept";
        mockQuestions.push({
          id: `q-fallback-${idx}`,
          quizId: "",
          questionText: `Which phrase or premise appears directly in the reading material? Passage: "${s.slice(0, 80)}..."`,
          options: [
            ans,
            "An unrelated programming paradigm",
            "Standard system architecture parameters",
            "Network socket timeout exceptions",
          ],
          correctAnswer: ans,
          explanation: `Excerpt from study notes: "${s}"`,
        });
      });

      if (mockQuestions.length === 0) {
        mockQuestions.push({
          id: "q-fallback-0",
          quizId: "",
          questionText: `What is the primary technical topic covered in "${material.fileName}"?`,
          options: [
            material.fileName.replace(/\.[^/.]+$/, ""),
            "Generic Cloud Hosting",
            "Basic Hardware Architecture",
            "Legacy Operating Systems",
          ],
          correctAnswer: material.fileName.replace(/\.[^/.]+$/, ""),
          explanation: `Identified from document title: ${material.fileName}`,
        });
      }

      const quiz = db.createQuiz(userId, materialId, `Reading Quiz: ${material.fileName}`, mockQuestions);
      return res.json(quiz);
    }
  });

  app.get("/api/v1/quizzes", (req: AuthenticatedRequest, res) => {
    res.json(db.getQuizzes(req.appUserId!));
  });

  app.get("/api/v1/quizzes/:id", (req: AuthenticatedRequest, res) => {
    const quiz = db.getQuiz(req.params.id);
    if (!quiz) {
      return res.status(404).json({ error: "Quiz not found" });
    }
    if (quiz.studentId !== req.appUserId && req.userAccess!.role !== "admin") {
      return res.status(403).json({ error: "Access denied" });
    }
    res.json(quiz);
  });

  app.post("/api/v1/quizzes/:id/submit", (req: AuthenticatedRequest, res) => {
    const { answers } = req.body || {};
    const quiz = db.getQuiz(req.params.id);
    if (!quiz) {
      return res.status(404).json({ error: "Quiz not found" });
    }
    if (quiz.studentId !== req.appUserId && req.userAccess!.role !== "admin") {
      return res.status(403).json({ error: "Access denied" });
    }
    if (!answers) {
      return res.status(400).json({ error: "Answers are required" });
    }

    try {
      const attempt = db.submitQuizAttempt(req.params.id, req.appUserId!, answers);
      res.json(attempt);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post("/api/v1/practice/weak-areas/generate", async (req: AuthenticatedRequest, res) => {
    const { competencyId } = req.body || {};
    const userId = req.appUserId!;
    if (!competencyId) {
      return res.status(400).json({ error: "competencyId is required" });
    }

    const comp = db.getCompetency(competencyId);
    if (!comp) {
      return res.status(404).json({ error: "Competency not found" });
    }

    const features = db.getFeatureFlags();
    if (features.enableAIAssessments) {
      try {
        const response = await QuestionGeneratorService.generateQuestions({
          domainId: comp.domainId,
          domainName: comp.name,
          competencies: [{ id: comp.id, name: comp.name }],
          count: 5,
          difficulty: "intermediate",
          studentId: userId,
        });

        const customQuestions: Question[] = response.data.questions.map((q: any) => ({
          id: `q-practice-${Math.random().toString(36).substr(2, 9)}`,
          assessmentId: "",
          competencyId: q.competency_id || comp.id,
          questionText: q.question_text,
          questionType: "mcq",
          options: q.options,
          correctAnswer: q.correct_option,
          explanation: q.explanation || "Practice overview.",
          difficulty: q.difficulty || "intermediate",
        }));

        const assessment = db.createAssessment(userId, comp.domainId, customQuestions);
        return res.json(toStudentSafeAssessment(assessment));
      } catch {
        // Fall through to domain pool
      }
    }

    const pool = db.data.questions.filter((q) => q.competencyId === comp.id);
    const questions = pool.length > 0 ? pool : db.getQuestionsForDomain(comp.domainId);
    const assessment = db.createAssessment(userId, comp.domainId, questions.slice(0, 5));
    return res.json(toStudentSafeAssessment(assessment));
  });

  // ==================== TEACHER & ADMIN REPORTS ====================

  app.get(
    [
      "/api/v1/admin/reports",
      "/api/v1/reports/students",
      "/api/v1/teacher/reports",
      "/api/v1/student-analysis",
      "/api/v1/teacher/student-analysis",
      "/api/v1/admin/student-analysis",
    ],
    requireRole("teacher", "admin"),
    (req, res) => {
      if (req.path.includes("student-analysis")) {
        return res.json(db.getStudentAnalysis());
      }
      res.json(db.getStudentAssessmentReports());
    }
  );

  app.post(
    [
      "/api/v1/students/:id/control",
      "/api/v1/admin/students/:id/control",
      "/api/v1/teacher/student-control",
    ],
    requireRole("teacher", "admin"),
    (req, res) => {
      const { action, studentId } = req.body || {};
      const targetStudentId = req.params.id || studentId;
      try {
        if (action === "reset_assessments") {
          db.resetStudentAssessments(targetStudentId);
          return res.json({ success: true, message: "Student assessment history reset successfully." });
        }
        return res.status(400).json({ error: "Invalid control action specified." });
      } catch (err: any) {
        return res.status(400).json({ error: err.message });
      }
    }
  );

  app.get(
    [
      "/api/v1/assessment-submissions",
      "/api/v1/teacher/submissions",
      "/api/v1/admin/assessment-submissions",
    ],
    requireRole("teacher", "admin"),
    (_req, res) => {
      res.json(db.getAssessmentSubmissions());
    }
  );

  app.get("/api/v1/admin/reports/student/:id", requireRole("teacher", "admin"), (req, res) => {
    const report = db.getSingleStudentReport(req.params.id);
    if (!report) return res.status(404).json({ error: "Student report not found" });
    res.json(report);
  });

  // ==================== AI STUDY TUTOR ====================

  app.get("/api/v1/ai-tutor/context", (req: AuthenticatedRequest, res) => {
    res.json(db.getStudentTutorContext(req.appUserId!));
  });

  app.get("/api/v1/ai-tutor/conversations", (req: AuthenticatedRequest, res) => {
    const userId = req.appUserId!;
    let threads = db.getAITutorConversations(userId);
    if (threads.length === 0) {
      const ctx = db.getStudentTutorContext(userId);
      const firstTitle = ctx.enrolledCourses[0]?.name
        ? `${ctx.enrolledCourses[0].name} Study Coach`
        : "Study Coach Discussion";
      const first = db.createAITutorConversation(userId, firstTitle);
      const courseIntro =
        ctx.enrolledCourses.length > 0
          ? `I'm synced with your **${ctx.enrolledCourses.length} enrolled course(s)** (${ctx.enrolledCourses
              .map((c) => c.name)
              .join(", ")}) and **${ctx.assessmentHistory.length} completed assessment(s)**.`
          : "Ask me any coding, system design, or academic question.";
      db.addAITutorMessage(
        first.id,
        "model",
        `Hello ${req.currentUser?.name || "Scholar"}! I am your upgraded **AI Study Tutor**. ${courseIntro}\n\nAsk me anything — from *"What is the difference between Python and C?"* to *"Review my missed assessment questions"* or *"Build me a study plan to improve my scores"*!`
      );
      threads = [first];
    }
    res.json(threads);
  });

  app.post("/api/v1/ai-tutor/conversations", (req: AuthenticatedRequest, res) => {
    const { title, domainId, competencyId } = req.body || {};
    const userId = req.appUserId!;
    const ctx = db.getStudentTutorContext(userId);
    const newConv = db.createAITutorConversation(userId, title || "New Study Chat", domainId, competencyId);
    const welcome =
      ctx.enrolledCourses.length > 0
        ? `New session started! I can see your **${ctx.enrolledCourses.length} enrolled course(s)** (${ctx.enrolledCourses
            .slice(0, 3)
            .map((c) => c.name)
            .join(", ")}) and **${ctx.assessmentHistory.length} past assessment(s)**.\n\nWhat concept, comparison, or weak area would you like to tackle today?`
        : "New session started! Ask me any programming question, language comparison, or concept you want to master.";
    db.addAITutorMessage(newConv.id, "model", welcome);
    res.json(newConv);
  });

  app.delete("/api/v1/ai-tutor/conversations/:id", (req: AuthenticatedRequest, res) => {
    const conv = db.getAITutorConversation(req.params.id);
    if (!conv) {
      return res.status(404).json({ error: "Conversation not found" });
    }
    if (conv.studentId !== req.appUserId && req.userAccess!.role !== "admin") {
      return res.status(403).json({ error: "You cannot delete another user's conversation" });
    }
    const deleted = db.deleteAITutorConversation(req.params.id);
    res.json({ success: deleted, deletedId: req.params.id });
  });

  app.post("/api/v1/ai-tutor/chat", async (req: AuthenticatedRequest, res) => {
    const { conversationId, message } = req.body || {};
    const userId = req.appUserId!;

    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: "message is required" });
    }

    const cleanMessage = String(message).trim();
    let targetConv = conversationId ? db.getAITutorConversation(conversationId) : undefined;
    if (!targetConv) {
      if (conversationId) {
        return res.status(404).json({ error: "Conversation session not found" });
      }
      const firstLineTitle = cleanMessage.length > 46 ? `${cleanMessage.slice(0, 44).trim()}...` : cleanMessage;
      targetConv = db.createAITutorConversation(userId, firstLineTitle);
    } else if (targetConv.studentId !== userId && req.userAccess!.role !== "admin") {
      return res.status(403).json({ error: "Access denied to another user's conversation." });
    }

    const isPlaceholderTitle =
      targetConv.title === "New Learning Discussion" ||
      targetConv.title === "New Study Chat" ||
      targetConv.title === "Programming Fundamentals Discussion" ||
      targetConv.title === "Study Coach Discussion" ||
      targetConv.title.endsWith(" Study Coach") ||
      targetConv.title.startsWith("Discussion:");

    if (isPlaceholderTitle) {
      const smartTitle = cleanMessage.length > 46 ? `${cleanMessage.slice(0, 44).trim()}...` : cleanMessage;
      db.updateAITutorConversationTitle(targetConv.id, smartTitle);
    }

    const priorHistory = targetConv.messages.map((m) => ({ role: m.role, content: m.content }));
    db.addAITutorMessage(targetConv.id, "user", cleanMessage);

    const startLog = Date.now();
    try {
      const studentContext = db.getStudentTutorContext(userId);
      const activeGaps = studentContext.weakAreas
        .filter((g) => g.level !== "Strong")
        .map((g) => g.competencyName);
      const activeDomain =
        studentContext.enrolledCourses[0]?.name || db.getDomains()[0]?.name || "Computer Science";

      const result = await AITutorService.getChatResponseWithMeta({
        history: priorHistory,
        message: cleanMessage,
        learningPreferences: req.currentUser!.learningPreferences,
        domainName: activeDomain,
        weakCompetencies: activeGaps,
        studentContext,
      });

      db.addAITutorMessage(targetConv.id, "model", result.reply);
      db.addAIGenerationLog({
        studentId: userId,
        operation: "AI_TUTOR",
        provider: result.provider,
        model: result.model,
        status: "success",
        latencyMs: Date.now() - startLog,
      });

      res.json(db.getAITutorConversation(targetConv.id));
    } catch (err: any) {
      console.error("AI Tutor route error:", err);
      res.status(500).json({ error: err?.message || "Failed to generate tutor response" });
    }
  });

  // ==================== AI ENGINE CONFIGURATION & LOGS (ADMIN ONLY) ====================

  app.get("/api/v1/ai/config", requireRole("admin"), (_req, res) => {
    res.json(aiConfigManager.getPublicConfig());
  });

  app.post("/api/v1/ai/config", requireRole("admin"), (req, res) => {
    const { provider, model, apiKey, baseUrl } = req.body || {};
    aiConfigManager.updateConfig({
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(apiKey !== undefined ? { apiKey } : {}),
      ...(baseUrl !== undefined ? { baseUrl } : {}),
    });
    res.json(aiConfigManager.getPublicConfig());
  });

  app.post("/api/v1/ai/test", requireRole("admin"), async (_req, res) => {
    const start = Date.now();
    try {
      const provider = AIProviderFactory.create();
      const testPrompt = "Answer directly in one sentence: What is the purpose of an algorithm in programming?";
      const sample = await provider.generate(testPrompt, { maxTokens: 120, temperature: 0.2 });
      res.json({
        success: true,
        provider: provider.name,
        model: provider.model,
        sampleOutput: sample.trim(),
        latencyMs: Date.now() - start,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err.message || "Failed to execute test generation",
        latencyMs: Date.now() - start,
      });
    }
  });

  app.get("/api/v1/admin/ai-logs", requireRole("admin"), (_req, res) => {
    res.json(db.getAIGenerationLogs());
  });

  // ==================== FREE PRACTICE SOURCES ====================

  const handleGetPracticeSources = (req: express.Request, res: express.Response) => {
    const { category, search, difficulty, q } = req.query;
    const searchTerm = (search as string) || (q as string);
    const sources = practiceSourcesStore.getAll({
      category: category as string,
      search: searchTerm,
      difficulty: difficulty as string,
    });
    res.json(sources);
  };

  app.get("/api/v1/free-practice-sources", handleGetPracticeSources);
  app.get("/api/free-practice-sources", requireAuth(), requireActiveAccount(), handleGetPracticeSources);
  app.get("/api/v1/practice-sources", handleGetPracticeSources);

  app.get("/api/v1/free-practice-sources/categories", (_req, res) => {
    res.json(practiceSourcesStore.getCategories());
  });

  app.get("/api/v1/free-practice-sources/:id", (req, res) => {
    const source = practiceSourcesStore.getById(req.params.id);
    if (!source) {
      return res.status(404).json({ error: "Practice source not found" });
    }
    res.json(source);
  });

  app.post("/api/v1/free-practice-sources", requireRole("teacher", "admin"), (req, res) => {
    try {
      const {
        name,
        category,
        provider,
        description,
        url,
        difficulty,
        features,
        cost,
        recommendedTopics,
        badge,
        interactive,
        requiresAccount,
      } = req.body || {};

      if (!name || !url || !description) {
        return res.status(400).json({ error: "Name, URL, and description are required fields." });
      }

      let formattedUrl = String(url).trim();
      if (!formattedUrl.startsWith("http://") && !formattedUrl.startsWith("https://")) {
        formattedUrl = `https://${formattedUrl}`;
      }

      const newSource = practiceSourcesStore.addSource({
        name: String(name).trim(),
        category: category || "General Computer Science",
        provider: provider?.trim() || "Community Suggested",
        description: String(description).trim(),
        url: formattedUrl,
        difficulty: difficulty || "All Levels",
        features: Array.isArray(features)
          ? features
          : features
          ? String(features)
              .split(",")
              .map((f) => f.trim())
          : ["Free Online Practice"],
        cost: cost || "100% Free",
        recommendedTopics: Array.isArray(recommendedTopics)
          ? recommendedTopics
          : recommendedTopics
          ? String(recommendedTopics)
              .split(",")
              .map((t) => t.trim())
          : [],
        badge: badge?.trim() || "Community",
        interactive: Boolean(interactive),
        requiresAccount: Boolean(requiresAccount),
      });

      res.status(201).json(newSource);
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Failed to add practice source" });
    }
  });

  app.delete("/api/v1/free-practice-sources/:id", requireRole("teacher", "admin"), (req, res) => {
    const deleted = practiceSourcesStore.deleteSource(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Practice source not found" });
    }
    res.json({ message: "Practice source removed successfully" });
  });

  // ==================== FRONTEND SERVING & SPA FALLBACK ====================

  if (options.serveFrontend !== false) {
    if (process.env.NODE_ENV !== "production") {
      console.log("Injecting Vite dev middleware...");
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } else {
      console.log("Serving compiled production client assets...");
      const distPath = path.join(process.cwd(), "dist");
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  return app;
}

export { getPgPool };
