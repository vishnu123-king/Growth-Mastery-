import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { createServerApp } from "../app";
import { createAuthMiddlewareFactory } from "../auth/middleware";
import { buildPoolConfig, type UserAccessStore } from "../db/pool";
import { db } from "../db";
import { UnsafeUrlError, validateAiBaseUrlSync, validateExternalHttpUrl } from "../security/url";
import { toSafeExternalUrl } from "../../src/lib/safeUrl";
import { aiConfigManager } from "../ai/config";

describe("Security Controls — Passwords, DB Integrity & TLS", () => {
  const dbPath = path.resolve(process.cwd(), "db.json");
  let originalDbFile: string;
  let originalSave: () => void;

  before(() => {
    originalDbFile = fs.readFileSync(dbPath, "utf8");
    originalSave = db.save.bind(db);
    db.save = () => {};
  });

  after(() => {
    db.save = originalSave;
    fs.writeFileSync(dbPath, originalDbFile, "utf8");
  });

  it("hashes new passwords with salted scrypt and refuses short passwords and fallback passwords", () => {
    assert.throws(() =>
      db.registerWithPassword("shortpass@example.com", "Short Pass", "123")
    );

    const created = db.registerWithPassword(
      "sec-student-hash@example.com",
      "Secure Student",
      "StrongPassword!123"
    );

    assert.ok(created.passwordHash?.startsWith("scrypt$"));
    assert.equal(db.loginWithPassword("sec-student-hash@example.com", "student123"), undefined);
    assert.equal(db.loginWithPassword("sec-student-hash@example.com", "wrong-password"), undefined);

    const loggedIn = db.loginWithPassword("sec-student-hash@example.com", "StrongPassword!123");
    assert.equal(loggedIn?.id, created.id);
  });

  it("lazily upgrades legacy unsalted SHA-256 password hashes to scrypt on valid login", () => {
    const legacyEmail = "legacy-sha-upgrade@example.com";
    const legacyPass = "LegacySecret#42";
    const shaHash = crypto.createHash("sha256").update(legacyPass).digest("hex");

    db.data.users.push({
      id: "sec-legacy-sha-user",
      email: legacyEmail,
      name: "Legacy User",
      role: "student",
      passwordHash: shaHash,
      createdAt: new Date().toISOString(),
    });

    const user = db.loginWithPassword(legacyEmail, legacyPass);
    assert.ok(user);
    assert.ok(user!.passwordHash?.startsWith("scrypt$"));
  });

  it("prevents mass assignment on updateFeatureFlags and updateDomain", () => {
    const flags = db.updateFeatureFlags({
      enableAIAssessments: true,
      __proto__: { polluted: true },
      unknownFlag: true,
    } as any);
    assert.equal("unknownFlag" in flags, false);
    assert.equal(({} as any).polluted, undefined);

    const domain = db.addDomain({
      name: "Security Test Course",
      description: "Testing allowlists",
      instructorId: "sec-teacher-a",
      instructor: "Teacher Alpha",
      applyToAll: false,
    });
    const updated = db.updateDomain(domain.id, {
      name: "Security Test Course v2",
      instructorId: "attacker-id",
      studentId: "attacker-student",
    } as any);
    assert.equal(updated.name, "Security Test Course v2");
    assert.equal(updated.instructorId, "sec-teacher-a");
    assert.equal(updated.studentId, undefined);
  });

  it("enforces strict TLS verification by default in production and supports DB_SSL_CA", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevStrict = process.env.DB_SSL_STRICT;
    const prevCa = process.env.DB_SSL_CA;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.DB_SSL_STRICT;
      delete process.env.DB_SSL_CA;

      const prodCfg = buildPoolConfig("postgresql://user:pass@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require");
      assert.deepEqual(prodCfg.ssl, { rejectUnauthorized: true });

      const fakePem = "-----BEGIN CERTIFICATE-----\nFAKECA\n-----END CERTIFICATE-----";
      process.env.DB_SSL_CA = fakePem;
      const caCfg = buildPoolConfig("postgresql://user:pass@aws-0-ap-south-1.pooler.supabase.com:5432/postgres");
      assert.deepEqual(caCfg.ssl, { rejectUnauthorized: true, ca: fakePem });
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevStrict === undefined) delete process.env.DB_SSL_STRICT;
      else process.env.DB_SSL_STRICT = prevStrict;
      if (prevCa === undefined) delete process.env.DB_SSL_CA;
      else process.env.DB_SSL_CA = prevCa;
    }
  });
});

describe("Security Controls — SSRF & URL Validation", () => {
  it("blocks dangerous schemes, private/loopback/metadata IPs, and embedded credentials", () => {
    const blocked = [
      "http://api.openai.com/v1",
      "https://127.0.0.1/v1",
      "https://localhost:11434/v1",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.1/v1",
      "https://192.168.1.1/v1",
      "https://[::1]/v1",
      "https://[::ffff:127.0.0.1]/v1",
      "https://user:pass@api.openai.com/v1",
      "https://metadata.google.internal/computeMetadata/v1/",
    ];
    for (const url of blocked) {
      assert.throws(() => validateAiBaseUrlSync(url), UnsafeUrlError, `Expected blocked: ${url}`);
    }

    assert.equal(validateAiBaseUrlSync("https://api.openai.com/v1/"), "https://api.openai.com/v1");
    assert.throws(() => validateExternalHttpUrl("javascript:alert(1)", true), UnsafeUrlError);
    assert.throws(() => validateExternalHttpUrl("data:text/html,<script>alert(1)</script>", true), UnsafeUrlError);
    assert.equal(toSafeExternalUrl("javascript:alert(1)"), undefined);
    assert.equal(toSafeExternalUrl("data:text/html,hi"), undefined);
    assert.equal(toSafeExternalUrl("https://docs.python.org/3/"), "https://docs.python.org/3/");
  });

  it("masks API keys and rejects invalid AI provider/baseUrl in config manager", () => {
    const origCfg = (aiConfigManager as any).config;
    try {
      assert.throws(() =>
        aiConfigManager.updateConfig({ baseUrl: "https://169.254.169.254/latest" })
      );
      assert.throws(() =>
        aiConfigManager.updateConfig({ provider: "evil_provider" as any })
      );
      aiConfigManager.updateConfig({ apiKey: "sk-test-secret-value-9876" });
      const pub = aiConfigManager.getPublicConfig();
      assert.ok(pub.maskedApiKey.endsWith("9876"));
      assert.equal(pub.maskedApiKey.includes("sk-test-secret"), false);
    } finally {
      (aiConfigManager as any).config = origCfg;
    }
  });
});

describe("Security Controls — Authorization, IDOR, Answer Protection & HTTP Hardening", () => {
  const dbPath = path.resolve(process.cwd(), "db.json");
  let originalDbFile: string;
  let originalSave: () => void;
  let server: http.Server;
  let baseUrl: string;
  let activeUser: { id: string; role: "student" | "teacher" | "admin"; name: string; email: string } | null = null;
  const revokedAuthUserIds: string[] = [];

  let courseAId = "";
  let courseBId = "";
  let privateStudentCourseId = "";
  let templateAId = "";
  let unpublishedTemplateId = "";
  let unassignedTemplateId = "";

  before(async () => {
    originalDbFile = fs.readFileSync(dbPath, "utf8");
    originalSave = db.save.bind(db);
    db.save = () => {};

    db.data.users.push(
      {
        id: "sec-admin",
        email: "sec-admin@example.com",
        name: "Sec Admin",
        role: "admin",
        passwordHash: "scrypt$00$00",
        createdAt: new Date().toISOString(),
      },
      {
        id: "sec-teacher-a",
        email: "sec-ta@example.com",
        name: "Teacher Alpha",
        role: "teacher",
        passwordHash: "scrypt$00$00",
        createdAt: new Date().toISOString(),
      },
      {
        id: "sec-teacher-b",
        email: "sec-tb@example.com",
        name: "Teacher Beta",
        role: "teacher",
        passwordHash: "scrypt$00$00",
        createdAt: new Date().toISOString(),
      },
      {
        id: "sec-student-a",
        email: "sec-sa@example.com",
        name: "Student Alpha",
        role: "student",
        passwordHash: "scrypt$00$00",
        createdAt: new Date().toISOString(),
      },
      {
        id: "sec-student-b",
        email: "sec-sb@example.com",
        name: "Student Beta",
        role: "student",
        passwordHash: "scrypt$00$00",
        createdAt: new Date().toISOString(),
      }
    );

    const courseA = db.addDomain({
      name: "Alpha Systems",
      description: "Owned by Teacher Alpha",
      instructorId: "sec-teacher-a",
      instructor: "Teacher Alpha",
      applyToAll: false,
    });
    courseAId = courseA.id;
    db.assignStudentsToCourse(courseAId, ["sec-student-a"]);

    const courseB = db.addDomain({
      name: "Beta Algorithms",
      description: "Owned by Teacher Beta",
      instructorId: "sec-teacher-b",
      instructor: "Teacher Beta",
      applyToAll: false,
    });
    courseBId = courseB.id;
    db.assignStudentsToCourse(courseBId, ["sec-student-b"]);

    const privCourse = db.addDomain({
      name: "Student A Private Track",
      description: "Personal",
      studentId: "sec-student-a",
      applyToAll: false,
    });
    privateStudentCourseId = privCourse.id;

    const tmplA = db.createAssessmentTemplate({
      domainId: courseAId,
      title: "Alpha Midterm",
      description: "Midterm",
      timeLimitMinutes: 30,
      createdBy: "Teacher Alpha",
      createdById: "sec-teacher-a",
      isPublished: true,
      assignedStudentIds: ["sec-student-a"],
    });
    templateAId = tmplA.id;

    const tmplDraft = db.createAssessmentTemplate({
      domainId: courseAId,
      title: "Alpha Draft Exam",
      description: "Hidden draft",
      timeLimitMinutes: 30,
      createdBy: "Teacher Alpha",
      createdById: "sec-teacher-a",
      isPublished: false,
    });
    unpublishedTemplateId = tmplDraft.id;

    const tmplAssignedB = db.createAssessmentTemplate({
      domainId: courseBId,
      title: "Beta Restricted Exam",
      description: "Only for Student Beta",
      timeLimitMinutes: 30,
      createdBy: "Teacher Beta",
      createdById: "sec-teacher-b",
      isPublished: true,
      assignedStudentIds: ["sec-student-b"],
    });
    unassignedTemplateId = tmplAssignedB.id;

    const makeRecord = (id: string, role: "student" | "teacher" | "admin", disabled = false) => ({
      authUserId: id,
      legacyUserId: id,
      role,
      disabled,
      pendingClaimRole: null,
      pendingClaimLegacyId: null,
      claimVerifiedAt: null,
      createdAt: "",
      updatedAt: "",
    });

    const fakeAccessStore: UserAccessStore = {
      async ensureAccessSchema() {},
      async ensureUserAccess(authUserId) {
        return makeRecord(authUserId, activeUser?.id === authUserId ? activeUser.role : "student");
      },
      async getByAuthUserId(id) {
        if (id === "sec-student-b") {
          return makeRecord(id, "student");
        }
        return null;
      },
      async getByLegacyUserId() {
        return null;
      },
      async listAll() {
        return [];
      },
      async updateRoleAndStatus(id, updates) {
        return makeRecord(id, updates.role || "student", Boolean(updates.disabled));
      },
      async linkLegacyAccount() {
        throw new Error("unused");
      },
      async requestPrivilegedClaim() {
        throw new Error("unused");
      },
      async approvePendingClaim() {
        throw new Error("unused");
      },
      async rejectPendingClaim() {
        throw new Error("unused");
      },
      async bootstrapAdmin(id) {
        return makeRecord(id, "admin");
      },
      async revokeUserSessions(authUserId) {
        revokedAuthUserIds.push(authUserId);
        return 1;
      },
      async deleteAccessRecord() {
        return true;
      },
      async listAuthUsers() {
        return [
          {
            authUserId: "supa-auth-only-1",
            name: "Supabase Only User",
            email: "supaonly@example.com",
            emailVerified: true,
            createdAt: "2026-12-28T00:00:00.000Z",
            googleLinked: false,
            credentialLinked: false,
          },
        ];
      },
    };

    const mockMiddlewares = createAuthMiddlewareFactory({
      getSessionFromHeaders: async () =>
        activeUser
          ? {
              user: { id: activeUser.id, email: activeUser.email, name: activeUser.name },
              session: {
                id: "sec-sess",
                userId: activeUser.id,
                expiresAt: new Date(Date.now() + 3600_000).toISOString(),
              },
            }
          : null,
      getAccessStore: () => fakeAccessStore,
      syncAppProfile: ({ appUserId }) => db.getUserById(appUserId)!,
    });

    const app = await createServerApp({
      authHandler: (_req, res) => res.status(200).json({ ok: true }),
      authMiddlewares: mockMiddlewares,
      accessStore: fakeAccessStore,
      enableRateLimit: false,
      serveFrontend: false,
      checkDbFn: async () => ({
        connected: false,
        configured: true,
        host: "db.secret.internal",
        port: 5432,
        poolerType: "none",
        isDirectSupabaseHost: true,
        latencyMs: 12,
        errorCode: "ENETUNREACH",
        hint: "internal secret hint",
      }),
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.save = originalSave;
    fs.writeFileSync(dbPath, originalDbFile, "utf8");
  });

  const as = (user: typeof activeUser) => {
    activeUser = user;
  };

  it("returns minimal /healthz without internal host/port/error disclosure and sets CSP header", async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    assert.ok(res.headers.get("content-security-policy")?.includes("default-src 'self'"));
    const body = await res.json();
    assert.equal(body.app, "ok");
    assert.equal(body.checks.database.status, "disconnected");
    assert.equal(body.checks.database.host, undefined);
    assert.equal(body.checks.database.port, undefined);
    assert.equal(body.checks.database.errorCode, undefined);
    assert.equal(body.checks.database.hint, undefined);
    assert.equal(body.checks.database.poolerType, undefined);
  });

  it("blocks untrusted cross-origin mutations and returns clean 400 JSON on malformed JSON", async () => {
    as({ id: "sec-student-a", role: "student", name: "Student Alpha", email: "sec-sa@example.com" });

    const corsRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example.com",
      },
      body: JSON.stringify({ learningPreferences: "test" }),
    });
    assert.equal(corsRes.status, 403);

    const badJsonRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.json();
    assert.equal(badJsonBody.error, "Malformed JSON request body.");
    assert.equal(badJsonBody.stack, undefined);
  });

  it("blocks cross-teacher course and assessment template modifications", async () => {
    as({ id: "sec-teacher-b", role: "teacher", name: "Teacher Beta", email: "sec-tb@example.com" });

    const patchCourse = await fetch(`${baseUrl}/api/v1/courses/${courseAId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Hijacked Course" }),
    });
    assert.equal(patchCourse.status, 403);

    const deleteCourse = await fetch(`${baseUrl}/api/v1/courses/${courseAId}`, { method: "DELETE" });
    assert.equal(deleteCourse.status, 403);

    const patchTmpl = await fetch(`${baseUrl}/api/v1/admin/assessment-templates/${templateAId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Hijacked Exam" }),
    });
    assert.equal(patchTmpl.status, 403);

    const deleteTmpl = await fetch(`${baseUrl}/api/v1/assessment-templates/${templateAId}`, {
      method: "DELETE",
    });
    assert.equal(deleteTmpl.status, 403);

    const foreignReport = await fetch(`${baseUrl}/api/v1/admin/reports/student/sec-student-a`);
    assert.equal(foreignReport.status, 403);

    const foreignReset = await fetch(`${baseUrl}/api/v1/teacher/student-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset_assessments", studentId: "sec-student-a" }),
    });
    assert.equal(foreignReset.status, 403);

    const foreignProfile = await fetch(`${baseUrl}/api/v1/profiles/sec-student-a`);
    const foreignProfileBody = await foreignProfile.json();
    assert.equal(foreignProfileBody.email, undefined);
  });

  it("isolates private courses, strips template answer keys, blocks unauthorized templates, and prevents double submit", async () => {
    as({ id: "sec-student-b", role: "student", name: "Student Beta", email: "sec-sb@example.com" });

    const privRes = await fetch(`${baseUrl}/api/v1/domains/${privateStudentCourseId}/competencies`);
    assert.equal(privRes.status, 403);

    const privEnroll = await fetch(`${baseUrl}/api/v1/courses/${privateStudentCourseId}/enroll`, {
      method: "POST",
    });
    assert.equal(privEnroll.status, 403);

    as({ id: "sec-student-a", role: "student", name: "Student Alpha", email: "sec-sa@example.com" });

    const tmplRes = await fetch(`${baseUrl}/api/v1/assessment-templates`);
    assert.equal(tmplRes.status, 200);
    const templates = await tmplRes.json();
    assert.equal(templates.some((t: any) => t.id === unpublishedTemplateId), false);
    assert.equal(templates.some((t: any) => t.id === unassignedTemplateId), false);
    const visibleA = templates.find((t: any) => t.id === templateAId);
    assert.ok(visibleA);
    assert.equal(visibleA.questions[0].correctAnswer, "");
    assert.deepEqual(visibleA.questions[0].acceptedAnswers, []);

    const startDraft = await fetch(`${baseUrl}/api/v1/assessments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId: unpublishedTemplateId }),
    });
    assert.equal(startDraft.status, 403);

    const startUnassigned = await fetch(`${baseUrl}/api/v1/assessments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId: unassignedTemplateId }),
    });
    assert.equal(startUnassigned.status, 403);

    const startRes = await fetch(`${baseUrl}/api/v1/assessments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId: templateAId, timeLimitMinutes: 9999 }),
    });
    assert.equal(startRes.status, 200);
    const started = await startRes.json();
    assert.equal(started.timeLimitMinutes, 30);

    const submit1 = await fetch(`${baseUrl}/api/v1/assessments/${started.id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: {} }),
    });
    assert.equal(submit1.status, 200);

    const submit2 = await fetch(`${baseUrl}/api/v1/assessments/${started.id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: {} }),
    });
    assert.equal(submit2.status, 409);
  });

  it("hides quiz answer keys before submission and reveals them on submit", async () => {
    as({ id: "sec-student-a", role: "student", name: "Student Alpha", email: "sec-sa@example.com" });

    const badMat = await fetch(`${baseUrl}/api/v1/materials`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: "evil.html", fileType: "text/html", content: "<script>alert(1)</script>" }),
    });
    assert.equal(badMat.status, 400);

    const matRes = await fetch(`${baseUrl}/api/v1/materials`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: "notes.txt",
        fileType: "text/plain",
        content: "Binary search divides the sorted search interval in half at every step. It runs in logarithmic time.",
      }),
    });
    assert.equal(matRes.status, 200);
    const mat = await matRes.json();

    const quiz = db.createQuiz("sec-student-a", mat.id, "Security Quiz", [
      {
        id: "sq-1",
        quizId: "",
        questionText: "What is binary search time complexity?",
        options: ["O(log n)", "O(n^2)"],
        correctAnswer: "O(log n)",
        explanation: "Each step halves the search space.",
      },
    ]);

    const getQuizRes = await fetch(`${baseUrl}/api/v1/quizzes/${quiz.id}`);
    const fetchedQuiz = await getQuizRes.json();
    assert.equal(fetchedQuiz.questions[0].correctAnswer, "");
    assert.equal(fetchedQuiz.questions[0].explanation, "");

    const firstQId = fetchedQuiz.questions[0].id;
    const subQuizRes = await fetch(`${baseUrl}/api/v1/quizzes/${quiz.id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: { [firstQId]: "O(log n)" } }),
    });
    assert.equal(subQuizRes.status, 200);
    const attemptBody = await subQuizRes.json();
    assert.equal(attemptBody.score, 100);
    assert.equal(attemptBody.quiz.questions[0].correctAnswer, "O(log n)");
    assert.equal(attemptBody.quiz.questions[0].explanation, "Each step halves the search space.");
  });

  it("rejects unsafe practice source URLs and enforces admin password length and session revocation", async () => {
    as({ id: "sec-admin", role: "admin", name: "Sec Admin", email: "sec-admin@example.com" });

    const jsUrlRes = await fetch(`${baseUrl}/api/v1/free-practice-sources`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Evil",
        description: "XSS attempt",
        url: "javascript:alert(1)",
      }),
    });
    assert.equal(jsUrlRes.status, 400);

    const dataUrlRes = await fetch(`${baseUrl}/api/v1/free-practice-sources`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Data",
        description: "Data URL attempt",
        url: "data:text/html,hi",
      }),
    });
    assert.equal(dataUrlRes.status, 400);

    const weakAdminCreate = await fetch(`${baseUrl}/api/v1/admin/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "No Pass User", email: "nopass@example.com", role: "student" }),
    });
    assert.equal(weakAdminCreate.status, 400);

    const shortReset = await fetch(`${baseUrl}/api/v1/admin/users/sec-student-b/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: "short" }),
    });
    assert.equal(shortReset.status, 400);

    const disableRes = await fetch(`${baseUrl}/api/v1/admin/users/sec-student-b/disable`, {
      method: "POST",
    });
    assert.equal(disableRes.status, 200);
    assert.ok(revokedAuthUserIds.includes("sec-student-b"));

    const usersRes = await fetch(`${baseUrl}/api/v1/admin/users`);
    assert.equal(usersRes.status, 200);
    const usersList = await usersRes.json();
    const supaOnly = usersList.find((u: any) => u.id === "supa-auth-only-1");
    assert.ok(supaOnly, "Expected Supabase-only better_auth user to appear in admin portal");
    assert.equal(supaOnly.email, "supaonly@example.com");
    assert.equal(supaOnly.name, "Supabase Only User");
    assert.equal(supaOnly.googleLinked, false);
  });
});
