import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServerApp } from "../app";
import { createAuthMiddlewareFactory } from "../auth/middleware";
import type { UserAccessStore } from "../db/pool";
import { db } from "../db";
import {
  buildPublicUserProfile,
  listProfileDirectory,
  ProfileValidationError,
  sanitizeProfileUpdate,
  sanitizeSocialUrl,
} from "../profiles/profile.service";
import { isSafeExternalProfileUrl } from "../../src/lib/profileService";
import { TeacherBadgeEmblem } from "../../src/components/TeacherBadgeEmblem";
import { ProfileDirectory } from "../../src/components/ProfileDirectory";
import { ProfilePage } from "../../src/components/ProfilePage";
import type { TeacherBadgeId } from "../../src/types";

describe("Profile URL Validation & Sanitization", () => {
  it("normalizes valid GitHub and LinkedIn URLs and rejects unsafe or spoofed URLs", () => {
    assert.equal(sanitizeSocialUrl("http://github.com/octocat", "github"), "https://github.com/octocat");
    assert.equal(sanitizeSocialUrl("github.com/octocat", "github"), "https://github.com/octocat");
    assert.equal(sanitizeSocialUrl("https://www.linkedin.com/in/jane-doe", "linkedin"), "https://www.linkedin.com/in/jane-doe");
    assert.equal(sanitizeSocialUrl("", "github"), "");

    assert.throws(() => sanitizeSocialUrl("javascript:alert(1)", "github"), ProfileValidationError);
    assert.throws(() => sanitizeSocialUrl("data:text/html,hi", "linkedin"), ProfileValidationError);
    assert.throws(() => sanitizeSocialUrl("https://evil.com/github.com/user", "github"), ProfileValidationError);
    assert.throws(() => sanitizeSocialUrl("https://github.com/user", "linkedin"), ProfileValidationError);

    assert.equal(isSafeExternalProfileUrl("https://github.com/octocat", "github"), true);
    assert.equal(isSafeExternalProfileUrl("javascript:alert(1)", "github"), false);
    assert.equal(isSafeExternalProfileUrl("https://evil.com", "linkedin"), false);
  });

  it("ignores role escalation and immutable fields during profile update sanitization", () => {
    const patch = sanitizeProfileUpdate(
      {
        headline: "  Systems Learner  ",
        role: "admin",
        id: "hacked-id",
        email: "hack@evil.com",
        qualifications: ["M.Tech CS", "M.Tech CS", "  AWS SA  "],
        experienceYears: 9,
        githubUrl: "https://github.com/prof-demo",
      },
      "student"
    );
    assert.equal(patch.headline, "Systems Learner");
    assert.equal(patch.githubUrl, "https://github.com/prof-demo");
    assert.equal("role" in patch, false);
    assert.equal("email" in patch, false);
    assert.equal("qualifications" in patch, false); // students cannot set teacher qualifications

    const tPatch = sanitizeProfileUpdate(
      {
        qualifications: ["PhD Computer Science", "phd computer science", "IEEE Senior Member"],
        achievements: ["Best Lecturer 2025"],
        experienceYears: 12,
      },
      "teacher"
    );
    assert.deepEqual(tPatch.qualifications, ["PhD Computer Science", "IEEE Senior Member"]);
    assert.deepEqual(tPatch.achievements, ["Best Lecturer 2025"]);
    assert.equal(tPatch.experienceYears, 12);
  });
});

describe("Profile API Access, Cross-Viewing & Privacy", () => {
  const dbPath = path.resolve(process.cwd(), "db.json");
  let originalDbFile: string;
  let originalSave: () => void;
  let server: http.Server;
  let baseUrl: string;
  let activeUser: { id: string; role: "student" | "teacher" | "admin"; name: string; email: string } | null = null;

  before(async () => {
    originalDbFile = fs.readFileSync(dbPath, "utf8");
    originalSave = db.save.bind(db);
    db.save = () => {};

    db.data.users.push(
      {
        id: "ptest-student-1",
        email: "pstudent@example.com",
        name: "Priya Learner",
        role: "student",
        passwordHash: "DO_NOT_LEAK_STUDENT",
        createdAt: "2026-01-10T00:00:00.000Z",
        enrolledCourseIds: ["ptest-dom-1"],
      },
      {
        id: "ptest-teacher-1",
        email: "pteacher@example.com",
        name: "Dr. Arjun Rao",
        role: "teacher",
        passwordHash: "DO_NOT_LEAK_TEACHER",
        createdAt: "2025-08-01T00:00:00.000Z",
        qualifications: ["PhD in Distributed Systems"],
        achievements: ["Published 12 papers"],
        department: "Computer Science",
        experienceYears: 10,
        githubUrl: "https://github.com/arjunrao",
        linkedinUrl: "https://www.linkedin.com/in/arjunrao",
      },
      {
        id: "ptest-disabled",
        email: "disabled@example.com",
        name: "Disabled Account",
        role: "student",
        disabled: true,
        createdAt: "2025-01-01T00:00:00.000Z",
      }
    );

    db.data.domains.push({
      id: "ptest-dom-1",
      name: "Systems Design 101",
      description: "Core distributed systems architecture",
      createdAt: "2026-01-01T00:00:00.000Z",
      instructor: "Dr. Arjun Rao",
      instructorId: "ptest-teacher-1",
      assignedStudentIds: ["ptest-student-1"],
    });
    db.data.assessmentTemplates.push({
      id: "ptest-tmpl-1",
      domainId: "ptest-dom-1",
      title: "Systems Midterm",
      description: "Midterm exam",
      timeLimitMinutes: 30,
      proctoringStrict: true,
      questions: [],
      createdBy: "Dr. Arjun Rao",
      createdById: "ptest-teacher-1",
      createdAt: "2026-01-05T00:00:00.000Z",
      isPublished: true,
    });
    db.data.assessments.push({
      id: "ptest-exam-1",
      studentId: "ptest-student-1",
      domainId: "ptest-dom-1",
      title: "Systems Midterm",
      status: "completed",
      startedAt: "2026-02-01T10:00:00.000Z",
      submittedAt: "2026-02-01T10:30:00.000Z",
      questions: [
        {
          id: "ptest-q1",
          assessmentId: "ptest-exam-1",
          competencyId: "ptest-comp-1",
          questionText: "Hidden question",
          questionType: "mcq",
          options: ["A", "B"],
          correctAnswer: "SECRET_ANSWER",
          explanation: "Hidden explanation",
          difficulty: "beginner",
        },
      ],
      answers: { "ptest-q1": "A" },
      score: 100,
    });
    db.data.competencies.push({
      id: "ptest-comp-1",
      domainId: "ptest-dom-1",
      name: "Replication Basics",
      description: "State replication fundamentals",
    });
    db.data.assessmentResults.push({
      id: "ptest-res-1",
      assessmentId: "ptest-exam-1",
      studentId: "ptest-student-1",
      overallScore: 100,
      completedAt: "2026-02-01T10:30:00.000Z",
      topicBreakdown: {
        "ptest-comp-1": {
          competencyId: "ptest-comp-1",
          competencyName: "Replication Basics",
          correct: 5,
          total: 5,
          percentage: 100,
        },
      },
    });

    const authMiddlewares = createAuthMiddlewareFactory({
      getSessionFromHeaders: async () => {
        if (!activeUser) return null;
        return {
          session: {
            id: `sess-${activeUser.id}`,
            userId: activeUser.id,
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          },
          user: {
            id: activeUser.id,
            email: activeUser.email,
            name: activeUser.name,
            emailVerified: true,
          },
        };
      },
      getAccessStore: () =>
        ({
          ensureAccessSchema: async () => {},
          ensureUserAccess: async (authUserId: string) => ({
            id: 1,
            authUserId,
            legacyUserId: authUserId,
            role: activeUser?.role || "student",
            disabled: false,
            pendingClaimLegacyId: null,
            pendingClaimRole: null,
            claimVerifiedAt: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          }),
        } as unknown as UserAccessStore),
      syncAppProfile: ({ appUserId, authUser, access }) => {
        const existing = db.data.users.find((u) => u.id === appUserId);
        if (existing) return existing;
        return {
          id: appUserId,
          email: authUser.email,
          name: authUser.name,
          role: access.role,
          createdAt: "2026-01-01T00:00:00.000Z",
        };
      },
    });

    const app = await createServerApp({
      authMiddlewares,
      enableRateLimit: false,
      serveFrontend: false,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    db.save = originalSave;
    db.data = JSON.parse(originalDbFile);
    assert.equal(fs.readFileSync(dbPath, "utf8"), originalDbFile, "db.json must remain untouched");
  });

  it("blocks unauthenticated callers with 401", async () => {
    activeUser = null;
    const res = await fetch(`${baseUrl}/api/v1/profiles`);
    assert.equal(res.status, 401);
  });

  it("allows student to view teacher profile and directory without leaking secrets or private teacher email", async () => {
    activeUser = { id: "ptest-student-1", role: "student", name: "Priya Learner", email: "pstudent@example.com" };

    const dirRes = await fetch(`${baseUrl}/api/v1/profiles?role=teacher`);
    assert.equal(dirRes.status, 200);
    const dirBody = await dirRes.json();
    assert.ok(dirBody.profiles.some((p: any) => p.id === "ptest-teacher-1"));
    assert.ok(!dirBody.profiles.some((p: any) => p.id === "ptest-disabled"));

    const tRes = await fetch(`${baseUrl}/api/v1/profiles/ptest-teacher-1`);
    assert.equal(tRes.status, 200);
    const tText = await tRes.text();
    assert.ok(!tText.includes("DO_NOT_LEAK_TEACHER"));
    assert.ok(!tText.includes("pteacher@example.com"));
    const tProfile = JSON.parse(tText);
    assert.equal(tProfile.isOwnProfile, false);
    assert.deepEqual(tProfile.teacherData.qualifications, ["PhD in Distributed Systems"]);
    assert.equal(tProfile.teacherData.badges.find((b: any) => b.id === "curriculum_architect").earned, true);
    assert.equal(tProfile.teacherData.badges.find((b: any) => b.id === "assessment_builder").earned, true);
    assert.equal(tProfile.teacherData.badges.find((b: any) => b.id === "mentor_guide").earned, true);
    assert.equal(tProfile.teacherData.badges.find((b: any) => b.id === "verified_faculty").earned, true);
  });

  it("allows teacher to view student profile with courses completed, assessments, badges, and mastery heat map (no answer keys)", async () => {
    activeUser = { id: "ptest-teacher-1", role: "teacher", name: "Dr. Arjun Rao", email: "pteacher@example.com" };

    const sRes = await fetch(`${baseUrl}/api/v1/profiles/ptest-student-1`);
    assert.equal(sRes.status, 200);
    const sText = await sRes.text();
    assert.ok(!sText.includes("DO_NOT_LEAK_STUDENT"));
    assert.ok(!sText.includes("SECRET_ANSWER"));
    const sProfile = JSON.parse(sText);
    assert.equal(sProfile.studentData.coursesCompletedCount, 1);
    assert.equal(sProfile.studentData.assessmentsCompletedCount, 1);
    assert.equal(sProfile.studentData.badges.find((b: any) => b.id === "first_signal").earned, true);
    assert.equal(sProfile.studentData.badges.find((b: any) => b.id === "precision_ace").earned, true);
    assert.equal(sProfile.email, "pstudent@example.com"); // teachers may see student email
  });

  it("allows owner to update own GitHub/LinkedIn and rejects invalid URLs with 400", async () => {
    activeUser = { id: "ptest-student-1", role: "student", name: "Priya Learner", email: "pstudent@example.com" };

    const badRes = await fetch(`${baseUrl}/api/v1/profiles/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ githubUrl: "javascript:alert(1)" }),
    });
    assert.equal(badRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/v1/profiles/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        headline: "Backend Systems Scholar",
        githubUrl: "https://github.com/priyalearner",
        linkedinUrl: "https://www.linkedin.com/in/priyalearner",
        role: "admin", // ignored
      }),
    });
    assert.equal(okRes.status, 200);
    const updated = await okRes.json();
    assert.equal(updated.role, "student");
    assert.equal(updated.githubUrl, "https://github.com/priyalearner");
    assert.equal(updated.linkedinUrl, "https://www.linkedin.com/in/priyalearner");
    assert.equal(updated.headline, "Backend Systems Scholar");
  });

  it("returns 404 for disabled or nonexistent profiles", async () => {
    activeUser = { id: "ptest-student-1", role: "student", name: "Priya Learner", email: "pstudent@example.com" };
    assert.equal((await fetch(`${baseUrl}/api/v1/profiles/ptest-disabled`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/v1/profiles/does-not-exist`)).status, 404);
  });

  it("renders unique SVGs for all 6 teacher badges and SSR-renders directory and both profile views", () => {
    const teacherBadgeIds: TeacherBadgeId[] = [
      "curriculum_architect",
      "assessment_builder",
      "mentor_guide",
      "grading_steward",
      "verified_faculty",
      "master_educator",
    ];
    const svgs = teacherBadgeIds.map((id) =>
      renderToStaticMarkup(
        React.createElement(TeacherBadgeEmblem, {
          badgeId: id,
          name: id,
          tier: "gold",
          earned: true,
        })
      )
    );
    assert.equal(new Set(svgs).size, 6, "All 6 educator badges must have distinct SVG emblems");

    const entries = listProfileDirectory({});
    const dirHtml = renderToStaticMarkup(
      React.createElement(ProfileDirectory, {
        currentUserId: "ptest-student-1",
        onSelectProfile: () => {},
        initialEntries: entries,
      })
    );
    assert.ok(dirHtml.includes("Dr. Arjun Rao"));
    assert.ok(dirHtml.includes("Priya Learner"));

    const studentUser = db.getUserById("ptest-student-1")!;
    const studentProfile = buildPublicUserProfile(studentUser, { userId: studentUser.id, role: "student" });
    const studentHtml = renderToStaticMarkup(
      React.createElement(ProfilePage, {
        profileUserId: studentUser.id,
        initialProfile: studentProfile,
      })
    );
    assert.ok(studentHtml.includes("Courses Completed"));
    assert.ok(studentHtml.includes("Skill Mastery Heat Map"));
    assert.ok(studentHtml.includes("Achievement Badges"));
    assert.ok(studentHtml.includes("GitHub"));
    assert.ok(studentHtml.includes("LinkedIn"));

    const teacherUser = db.getUserById("ptest-teacher-1")!;
    const teacherProfile = buildPublicUserProfile(teacherUser, { userId: studentUser.id, role: "student" });
    const teacherHtml = renderToStaticMarkup(
      React.createElement(ProfilePage, {
        profileUserId: teacherUser.id,
        initialProfile: teacherProfile,
      })
    );
    assert.ok(teacherHtml.includes("Qualifications &amp; Credentials"));
    assert.ok(teacherHtml.includes("Achievements &amp; Honors"));
    assert.ok(teacherHtml.includes("Educator Badges"));
    assert.ok(teacherHtml.includes("PhD in Distributed Systems"));
  });
});
