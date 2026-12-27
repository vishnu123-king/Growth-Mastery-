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
  buildLearningHeatmap,
  computeGoalStatus,
  computeStreaksFromActiveDates,
  detectTaskWarnings,
  findOpenTimeSlot,
  generateDeterministicStudyPlan,
} from "../planner/planner.rules";
import { LearningSessionsHeatmap } from "../../src/components/planner/LearningSessionsHeatmap";
import { StudyGoalsSection } from "../../src/components/planner/StudyGoalsSection";
import { StudyAnalyticsSection } from "../../src/components/planner/StudyAnalyticsSection";
import { TeacherStudyMonitor } from "../../src/components/planner/TeacherStudyMonitor";
import { StudyPlanner } from "../../src/components/planner/StudyPlanner";
import type { StudyTask, StudySession } from "../../src/types";

describe("Smart Study Planner — Deterministic Rules", () => {
  it("detects overlapping time slots, daily overload, and large-task splits", () => {
    const existing: StudyTask[] = [
      {
        id: "t1",
        studentId: "s1",
        title: "Existing Morning Block",
        description: "",
        scheduledDate: "2026-12-20",
        startTime: "09:00",
        endTime: "10:30",
        estimatedDuration: 90,
        priority: "High",
        status: "Not Started",
        sourceType: "personal",
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z",
      },
      ...Array.from({ length: 4 }).map((_, i) => ({
        id: `extra-${i}`,
        studentId: "s1",
        title: `Task ${i}`,
        description: "",
        scheduledDate: "2026-12-20",
        estimatedDuration: 45,
        priority: "Low" as const,
        status: "Not Started" as const,
        sourceType: "personal" as const,
        createdAt: "2026-12-19T00:00:00.000Z",
        updatedAt: "2026-12-19T00:00:00.000Z",
      })),
    ];

    const warnings = detectTaskWarnings({
      candidate: {
        scheduledDate: "2026-12-20",
        startTime: "10:00",
        endTime: "12:00",
        estimatedDuration: 120,
      },
      existingTasks: existing,
    });

    const types = new Set(warnings.map((w) => w.type));
    assert.equal(types.has("time_overlap"), true);
    assert.equal(types.has("daily_overload"), true);
    assert.equal(types.has("large_task"), true);
  });

  it("finds open time slot skipping booked windows with breather", () => {
    const existing: StudyTask[] = [
      {
        id: "b1",
        studentId: "s1",
        title: "Morning Class",
        description: "",
        scheduledDate: "2026-12-20",
        startTime: "08:00",
        endTime: "09:30",
        estimatedDuration: 90,
        priority: "High",
        status: "Not Started",
        sourceType: "personal",
        createdAt: "",
        updatedAt: "",
      },
    ];
    const slot = findOpenTimeSlot({
      date: "2026-12-20",
      durationMinutes: 45,
      existingTasks: existing,
    });
    assert.ok(slot);
    assert.equal(slot.startTime, "09:45");
    assert.equal(slot.endTime, "10:30");
  });

  it("computes accurate current and longest streaks and goal statuses", () => {
    const active = new Set(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"]);
    const streaks = computeStreaksFromActiveDates(active, "2026-12-21");
    assert.equal(streaks.currentStreakDays, 4);
    assert.equal(streaks.longestStreakDays, 4);

    assert.equal(
      computeGoalStatus({ currentValue: 10, targetValue: 10, targetDate: "2026-12-10" }, "2026-12-21"),
      "completed"
    );
    assert.equal(
      computeGoalStatus({ currentValue: 3, targetValue: 10, targetDate: "2026-12-10" }, "2026-12-21"),
      "overdue"
    );
    assert.equal(
      computeGoalStatus({ currentValue: 3, targetValue: 10, targetDate: "2026-12-30" }, "2026-12-21"),
      "active"
    );
  });

  it("generates deterministic multi-day plans without overlaps", () => {
    const plan = generateDeterministicStudyPlan({
      startDate: "2026-12-22",
      days: 3,
      minutesPerDay: 90,
      existingTasks: [],
      candidates: [
        { title: "Topic A", description: "A", priority: "High", estimatedDuration: 45, reason: "Weak skill" },
        { title: "Topic B", description: "B", priority: "Medium", estimatedDuration: 45, reason: "Deadline" },
        { title: "Topic C", description: "C", priority: "Low", estimatedDuration: 40, reason: "Foundation" },
      ],
    });
    assert.equal(plan.length, 3);
    assert.equal(plan[0].title, "Topic A");
    assert.equal(plan[0].scheduledDate, "2026-12-22");
    assert.equal(plan[1].scheduledDate, "2026-12-22");
    assert.notEqual(plan[0].startTime, plan[1].startTime);
    assert.equal(plan[2].scheduledDate, "2026-12-23");
  });

  it("builds day-wise learning heatmap from real sessions, completed tasks, and assessments", () => {
    const sessions: StudySession[] = [
      {
        id: "sess-1",
        studentId: "s1",
        startedAt: "2026-12-20T10:00:00.000Z",
        endedAt: "2026-12-20T11:30:00.000Z",
        sessionDate: "2026-12-20",
        actualDuration: 90,
        completionStatus: "completed",
        createdAt: "2026-12-20T11:30:00.000Z",
      },
    ];
    const tasks: StudyTask[] = [
      {
        id: "task-done",
        studentId: "s1",
        title: "Finished Lab",
        description: "",
        scheduledDate: "2026-12-21",
        estimatedDuration: 45,
        priority: "Medium",
        status: "Completed",
        sourceType: "personal",
        completedAt: "2026-12-21T14:00:00.000Z",
        createdAt: "",
        updatedAt: "",
      },
    ];
    const res = buildLearningHeatmap({
      tasks,
      sessions,
      assessmentDates: ["2026-12-21T15:00:00.000Z"],
      todayIso: "2026-12-21",
      rangeDays: 14,
    });
    assert.equal(res.heatmap.length, 14);
    assert.equal(res.totalSessionsLastYear, 3);
    const day20 = res.heatmap.find((d) => d.date === "2026-12-20")!;
    const day21 = res.heatmap.find((d) => d.date === "2026-12-21")!;
    assert.equal(day20.sessionsCount, 1);
    assert.equal(day20.studyMinutes, 90);
    assert.ok(day20.intensity >= 3);
    assert.equal(day21.completedTasksCount, 1);
    assert.equal(day21.assessmentsCount, 1);
  });
});

describe("Smart Study Planner — HTTP API, Privacy & RBAC", () => {
  const dbPath = path.join(process.cwd(), "db.json");
  let originalDbFile = "";
  let originalSave: () => void;
  let server: http.Server;
  let baseUrl = "";
  let activeUser: { id: string; email: string; name: string; role: "student" | "teacher" | "admin" } | null = null;

  before(async () => {
    originalDbFile = fs.readFileSync(dbPath, "utf8");
    originalSave = db.save.bind(db);
    db.save = () => {};

    // Ensure clean synthetic test accounts in memory only
    db.data.users.push(
      {
        id: "planner-student-a",
        email: "planner-a@test.local",
        name: "Planner Student A",
        role: "student",
        enrolledCourseIds: ["domain-python"],
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "planner-student-b",
        email: "planner-b@test.local",
        name: "Planner Student B",
        role: "student",
        enrolledCourseIds: ["domain-python"],
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "planner-teacher",
        email: "planner-t@test.local",
        name: "Prof. Planner Test",
        role: "teacher",
        createdAt: "2026-01-01T00:00:00.000Z",
      }
    );

    const pythonDomain = db.data.domains.find((d) => d.id === "domain-python");
    if (pythonDomain) {
      pythonDomain.instructorId = "planner-teacher";
      pythonDomain.assignedStudentIds = Array.from(
        new Set([...(pythonDomain.assignedStudentIds || []), "planner-student-a", "planner-student-b"])
      );
    }

    const authMiddlewares = createAuthMiddlewareFactory({
      getSessionFromHeaders: async () =>
        activeUser
          ? {
              user: {
                id: activeUser.id,
                email: activeUser.email,
                name: activeUser.name,
                emailVerified: true,
              },
              session: {
                id: `sess-${activeUser.id}`,
                userId: activeUser.id,
                expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
              },
            }
          : null,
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

  it("blocks unauthenticated planner requests with 401", async () => {
    activeUser = null;
    const res = await fetch(`${baseUrl}/api/v1/planner/dashboard`);
    assert.equal(res.status, 401);
  });

  it("validates task inputs, ignores spoofed studentId, and enforces task CRUD + isolation", async () => {
    activeUser = { id: "planner-student-a", email: "planner-a@test.local", name: "Planner Student A", role: "student" };

    // Invalid empty title
    const badTitle = await fetch(`${baseUrl}/api/v1/planner/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "  ", scheduledDate: "2026-12-27", estimatedDuration: 45 }),
    });
    assert.equal(badTitle.status, 400);

    // Invalid endTime <= startTime
    const badTime = await fetch(`${baseUrl}/api/v1/planner/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Invalid time block",
        scheduledDate: "2026-12-27",
        startTime: "15:00",
        endTime: "14:00",
        estimatedDuration: 60,
      }),
    });
    assert.equal(badTime.status, 400);

    // Valid task with spoofed studentId and private notes
    const createRes = await fetch(`${baseUrl}/api/v1/planner/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentId: "planner-student-b", // must be ignored!
        title: "Study Recursion Trees",
        description: "Walk through 3 DFS problems",
        courseId: "domain-python",
        scheduledDate: "2026-12-27",
        startTime: "10:00",
        endTime: "10:45",
        estimatedDuration: 45,
        priority: "High",
        notes: "SECRET_PERSONAL_NOTE_123",
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = (await createRes.json()) as any;
    assert.equal(createdBody.task.studentId, "planner-student-a");
    assert.equal(createdBody.task.notes, "SECRET_PERSONAL_NOTE_123");
    const taskId = createdBody.task.id;

    // Student B cannot edit or delete Student A's task
    activeUser = { id: "planner-student-b", email: "planner-b@test.local", name: "Planner Student B", role: "student" };
    const crossEdit = await fetch(`${baseUrl}/api/v1/planner/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Hijacked" }),
    });
    assert.equal(crossEdit.status, 403);

    const crossDelete = await fetch(`${baseUrl}/api/v1/planner/tasks/${taskId}`, { method: "DELETE" });
    assert.equal(crossDelete.status, 403);

    // Student cannot call teacher planner endpoints
    const teacherBlock = await fetch(`${baseUrl}/api/v1/teacher/planner/overview`);
    assert.equal(teacherBlock.status, 403);

    // Student A can toggle complete & log session
    activeUser = { id: "planner-student-a", email: "planner-a@test.local", name: "Planner Student A", role: "student" };
    const sessRes = await fetch(`${baseUrl}/api/v1/planner/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        taskId,
        startedAt: "2026-12-27T10:00:00.000Z",
        endedAt: "2026-12-27T10:45:00.000Z",
        completionStatus: "completed",
        markTaskCompleted: true,
      }),
    });
    assert.equal(sessRes.status, 201);
    const sessBody = (await sessRes.json()) as any;
    assert.equal(sessBody.updatedTask.status, "Completed");
  });

  it("supports goals, deadlines aggregation, reminders, and deterministic plan generation", async () => {
    activeUser = { id: "planner-student-a", email: "planner-a@test.local", name: "Planner Student A", role: "student" };

    const gRes = await fetch(`${baseUrl}/api/v1/planner/goals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Finish Python Practice",
        targetValue: 5,
        currentValue: 2,
        unit: "sessions",
        startDate: "2026-12-01",
        targetDate: "2027-01-15",
      }),
    });
    assert.equal(gRes.status, 201);
    const gBody = (await gRes.json()) as any;
    assert.equal(gBody.goal.status, "active");

    const dlRes = await fetch(`${baseUrl}/api/v1/planner/deadlines`);
    assert.equal(dlRes.status, 200);
    const dlBody = (await dlRes.json()) as any;
    assert.ok(dlBody.deadlines.some((d: any) => d.source === "course"));
    assert.ok(dlBody.deadlines.some((d: any) => d.source === "study_goal"));

    const planRes = await fetch(`${baseUrl}/api/v1/planner/generate-plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: "2026-12-28", days: 3, minutesPerDay: 90, apply: false }),
    });
    assert.equal(planRes.status, 200);
    const planBody = (await planRes.json()) as any;
    assert.equal(planBody.method, "rule_based");
    assert.ok(Array.isArray(planBody.plan));

    const remRes = await fetch(`${baseUrl}/api/v1/planner/reminders`);
    assert.equal(remRes.status, 200);
    const remBody = (await remRes.json()) as any;
    assert.ok(Array.isArray(remBody.reminders));
  });

  it("allows teacher oversight while strictly stripping private notes and marks recommended tasks", async () => {
    activeUser = { id: "planner-teacher", email: "planner-t@test.local", name: "Prof. Planner Test", role: "teacher" };

    const overviewRes = await fetch(`${baseUrl}/api/v1/teacher/planner/overview`);
    assert.equal(overviewRes.status, 200);
    const overview = (await overviewRes.json()) as any;
    assert.ok(overview.students.some((s: any) => s.studentId === "planner-student-a"));

    const detailRes = await fetch(`${baseUrl}/api/v1/teacher/planner/students/planner-student-a`);
    assert.equal(detailRes.status, 200);
    const detailText = await detailRes.text();
    assert.equal(detailText.includes("SECRET_PERSONAL_NOTE_123"), false, "Teacher response must never expose private notes");
    const detail = JSON.parse(detailText);
    assert.ok(detail.tasks.length > 0);
    assert.equal("notes" in detail.tasks[0], false);

    // Recommend a study task
    const recRes = await fetch(`${baseUrl}/api/v1/teacher/planner/recommend-task`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentIds: ["planner-student-a"],
        task: {
          title: "Prepare for Python Midterm",
          scheduledDate: "2026-12-29",
          estimatedDuration: 50,
          priority: "High",
          status: "Not Started",
        },
      }),
    });
    assert.equal(recRes.status, 201);
    const recBody = (await recRes.json()) as any;
    assert.equal(recBody.createdTasks[0].sourceType, "teacher_recommended");
    assert.equal(recBody.createdTasks[0].assignedByName, "Prof. Planner Test");

    // Clear personal tasks for student A on 2026-12-29 keeps teacher-recommended task intact
    activeUser = { id: "planner-student-a", email: "planner-a@test.local", name: "Planner Student A", role: "student" };
    await fetch(`${baseUrl}/api/v1/planner/tasks?date=2026-12-29`, { method: "DELETE" });
    const listRes = await fetch(`${baseUrl}/api/v1/planner/tasks?date=2026-12-29`);
    const listBody = (await listRes.json()) as any;
    assert.equal(listBody.tasks.length, 1);
    assert.equal(listBody.tasks[0].sourceType, "teacher_recommended");
  });
});

describe("Smart Study Planner — SSR Rendering & No-AI-Claim Check", () => {
  it("renders LearningSessionsHeatmap, StudyGoalsSection, StudyAnalyticsSection, TeacherStudyMonitor, and StudyPlanner cleanly", () => {
    const heatmapHtml = renderToStaticMarkup(
      React.createElement(LearningSessionsHeatmap, {
        heatmap: [
          {
            date: "2026-12-21",
            sessionsCount: 2,
            completedTasksCount: 1,
            assessmentsCount: 0,
            studyMinutes: 75,
            totalActivity: 3,
            intensity: 3,
          },
        ],
        totalSessionsLastYear: 3,
      })
    );
    assert.ok(heatmapHtml.includes("Learning Sessions"));
    assert.ok(heatmapHtml.includes("3 study sessions in the last year"));

    const goalsHtml = renderToStaticMarkup(
      React.createElement(StudyGoalsSection, {
        goals: [],
        todayIso: "2026-12-21",
        onCreate: async () => {},
        onUpdate: async () => {},
        onDelete: async () => {},
      })
    );
    assert.ok(goalsHtml.includes("No study goals yet"));

    const analyticsHtml = renderToStaticMarkup(
      React.createElement(StudyAnalyticsSection, {
        analytics: {
          rangeDays: 365,
          totalSessionsLastYear: 0,
          totalStudyMinutesLast30Days: 0,
          totalStudyMinutesThisWeek: 0,
          tasksCompletedThisWeek: 0,
          tasksMissedCount: 0,
          overallCompletionRate: 0,
          consistencyRate: 0,
          currentStreakDays: 0,
          longestStreakDays: 0,
          dailySeries: [],
          heatmap: [],
        },
      })
    );
    assert.ok(analyticsHtml.includes("Daily Study Time"));

    const teacherHtml = renderToStaticMarkup(
      React.createElement(TeacherStudyMonitor, { courses: [] })
    );
    assert.ok(teacherHtml.includes("Loading class study activity"));

    const plannerHtml = renderToStaticMarkup(
      React.createElement(StudyPlanner, {
        currentUser: {
          id: "u1",
          email: "u1@test.local",
          name: "Test Scholar",
          role: "student",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        domains: [],
      })
    );
    assert.equal(plannerHtml.includes("Powered by AI"), false);
    assert.equal(plannerHtml.includes("AI-generated"), false);
    assert.ok(plannerHtml.includes("Smart Study Planner"));
  });
});
