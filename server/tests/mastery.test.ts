import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createAuthMiddlewareFactory } from "../auth/middleware";
import type { UserAccessStore } from "../db/pool";
import {
  calculateStudentMastery,
  classifyMastery,
  computeTrendDirection,
  OBSERVATION_WINDOW_SIZE,
} from "../mastery/mastery.calculator";
import {
  BADGE_CATALOG,
  DOMAIN_SPECIALIST_MIN_QUESTIONS,
  evaluateBadgeEligibility,
} from "../mastery/mastery.badges";
import { MasteryService, masteryService } from "../mastery/mastery.service";
import type { MasteryRepository } from "../mastery/mastery.repository";
import type {
  EarnedBadgeRecord,
  StudentMasterySnapshot,
} from "../mastery/mastery.types";
import { createServerApp } from "../app";
import { db } from "../db";
import type {
  Assessment,
  AssessmentResult,
  Competency,
  LearningDomain,
  User,
} from "../../src/types";
import { MasteryBadge } from "../../src/components/MasteryBadge";
import { BadgeCollection } from "../../src/components/BadgeCollection";
import { StudentMasteryHeatMap } from "../../src/components/StudentMasteryHeatMap";
import { StudentMasteryProfile } from "../../src/components/StudentMasteryProfile";

// ---------------------------------------------------------------------------
// Test Fixtures
// ---------------------------------------------------------------------------
const TEST_DOMAINS: LearningDomain[] = [
  {
    id: "dom-core",
    name: "Core Systems",
    description: "Distributed & backend systems fundamentals",
    createdAt: "2026-01-01T00:00:00.000Z",
    instructorId: "teacher-test-1",
    assignedStudentIds: ["student-test-1"],
  },
  {
    id: "dom-data",
    name: "Data Engineering",
    description: "SQL, indexing, and pipeline reliability",
    createdAt: "2026-01-01T00:00:00.000Z",
    instructorId: "teacher-test-2",
    assignedStudentIds: ["student-test-other"],
  },
];

function makeCompetencies(domainId: string, prefix: string, count: number): Competency[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `${prefix}-${idx + 1}`,
    domainId,
    name: `${prefix.toUpperCase()} Skill ${idx + 1}`,
    description: `Competency ${idx + 1} in ${domainId}`,
  }));
}

function makeCompletedAssessment(params: {
  id: string;
  studentId?: string;
  domainId?: string;
  title?: string;
  submittedAt: string;
  status?: "started" | "completed";
}): Assessment {
  return {
    id: params.id,
    studentId: params.studentId || "student-test-1",
    domainId: params.domainId || "dom-core",
    title: params.title || `Assessment ${params.id}`,
    status: params.status || "completed",
    startedAt: params.submittedAt,
    submittedAt: params.submittedAt,
    questions: [
      {
        id: `q-${params.id}`,
        assessmentId: params.id,
        competencyId: "core-1",
        questionText: "Secret question text",
        questionType: "mcq",
        options: ["A", "B"],
        correctAnswer: "A",
        explanation: "Secret answer explanation",
        difficulty: "beginner",
      },
    ],
    answers: { [`q-${params.id}`]: "A" },
    score: 80,
  };
}

function makeResult(params: {
  id: string;
  assessmentId: string;
  studentId?: string;
  completedAt: string;
  overallScore?: number;
  entries: Array<{
    competencyId: string;
    competencyName?: string;
    correct: number;
    total: number;
  }>;
}): AssessmentResult {
  const topicBreakdown: AssessmentResult["topicBreakdown"] = {};
  for (const e of params.entries) {
    topicBreakdown[e.competencyId] = {
      competencyId: e.competencyId,
      competencyName: e.competencyName || e.competencyId,
      correct: e.correct,
      total: e.total,
      percentage: e.total > 0 ? Math.round((e.correct / e.total) * 100) : 0,
    };
  }
  return {
    id: params.id,
    assessmentId: params.assessmentId,
    studentId: params.studentId || "student-test-1",
    overallScore: params.overallScore ?? 0,
    completedAt: params.completedAt,
    topicBreakdown,
  };
}

class InMemoryMasteryRepository implements MasteryRepository {
  public badges: EarnedBadgeRecord[] = [];
  public snapshots = new Map<string, StudentMasterySnapshot>();
  constructor(
    public student: User,
    public domains: LearningDomain[],
    public competencies: Competency[],
    public assessments: Assessment[],
    public results: AssessmentResult[]
  ) {}
  getStudentById(studentId: string): User | undefined {
    return this.student.id === studentId ? this.student : undefined;
  }
  getDomainsForStudent(): LearningDomain[] {
    return this.domains;
  }
  getAllCompetencies(): Competency[] {
    return this.competencies;
  }
  getCompletedAssessmentsForStudent(studentId: string): Assessment[] {
    return this.assessments.filter((a) => a.studentId === studentId && a.status === "completed");
  }
  getAssessmentResultsForStudent(studentId: string): AssessmentResult[] {
    return this.results.filter((r) => r.studentId === studentId);
  }
  getEarnedBadges(studentId: string): EarnedBadgeRecord[] {
    return this.badges.filter((b) => b.studentId === studentId);
  }
  persistNewBadges(newBadges: EarnedBadgeRecord[]): EarnedBadgeRecord[] {
    const inserted: EarnedBadgeRecord[] = [];
    for (const b of newBadges) {
      if (!this.badges.some((x) => x.studentId === b.studentId && x.badgeId === b.badgeId)) {
        this.badges.push(b);
        inserted.push(b);
      }
    }
    return inserted;
  }
  saveMasterySnapshot(snapshot: StudentMasterySnapshot): void {
    this.snapshots.set(snapshot.studentId, snapshot);
  }
  getMasterySnapshot(studentId: string): StudentMasterySnapshot | undefined {
    return this.snapshots.get(studentId);
  }
  canTeacherAccessStudent(): boolean {
    return true;
  }
}

// ---------------------------------------------------------------------------
// 1. Mastery Calculator Pure Unit Tests
// ---------------------------------------------------------------------------
describe("Mastery Calculator", () => {
  const coreComps = makeCompetencies("dom-core", "core", 3);

  it("returns null / Not Assessed when there is no assessment history (never 0%)", () => {
    const result = calculateStudentMastery({
      domains: [TEST_DOMAINS[0]],
      competencies: coreComps,
      assessments: [],
      results: [],
    });

    assert.equal(result.summary.overallMastery, null);
    assert.equal(result.summary.overallClassification, "Not Assessed");
    assert.equal(result.summary.overallTrend, "none");
    assert.equal(result.summary.assessedCompetencies, 0);
    assert.equal(result.summary.notAssessedCount, 3);
    assert.equal(result.summary.completedAssessmentsCount, 0);
    for (const c of result.competencies) {
      assert.equal(c.masteryScore, null);
      assert.equal(c.classification, "Not Assessed");
    }
  });

  it("computes single and multiple assessments using weighted question counts (6/10, 8/10, 9/10 = 77%)", () => {
    const assessments = [
      makeCompletedAssessment({ id: "a1", submittedAt: "2026-02-01T10:00:00.000Z" }),
      makeCompletedAssessment({ id: "a2", submittedAt: "2026-02-02T10:00:00.000Z" }),
      makeCompletedAssessment({ id: "a3", submittedAt: "2026-02-03T10:00:00.000Z" }),
    ];
    const results = [
      makeResult({ id: "r1", assessmentId: "a1", completedAt: "2026-02-01T10:00:00.000Z", entries: [{ competencyId: "core-1", correct: 6, total: 10 }] }),
      makeResult({ id: "r2", assessmentId: "a2", completedAt: "2026-02-02T10:00:00.000Z", entries: [{ competencyId: "core-1", correct: 8, total: 10 }] }),
      makeResult({ id: "r3", assessmentId: "a3", completedAt: "2026-02-03T10:00:00.000Z", entries: [{ competencyId: "core-1", correct: 9, total: 10 }] }),
    ];

    const out = calculateStudentMastery({
      domains: [TEST_DOMAINS[0]],
      competencies: coreComps,
      assessments,
      results,
    });
    const c1 = out.competencies.find((c) => c.competencyId === "core-1")!;
    assert.equal(c1.masteryScore, 77); // 23/30 = 76.67 -> 77
    assert.equal(c1.classification, "Developing");
    assert.equal(c1.latestScore, 90);
    assert.equal(c1.previousScore, 80);
    assert.equal(c1.scoreDelta, 10);
    assert.equal(c1.trend, "improving");
    assert.equal(out.summary.overallMastery, 77);
  });

  it("weights different question counts accurately instead of unweighted averaging", () => {
    // 1/1 (100%) and 2/9 (22%) -> weighted total 3/10 = 30%, NOT (100+22)/2 = 61%
    const assessments = [
      makeCompletedAssessment({ id: "w1", submittedAt: "2026-02-01T10:00:00.000Z" }),
      makeCompletedAssessment({ id: "w2", submittedAt: "2026-02-02T10:00:00.000Z" }),
    ];
    const results = [
      makeResult({ id: "wr1", assessmentId: "w1", completedAt: "2026-02-01T10:00:00.000Z", entries: [{ competencyId: "core-1", correct: 1, total: 1 }] }),
      makeResult({ id: "wr2", assessmentId: "w2", completedAt: "2026-02-02T10:00:00.000Z", entries: [{ competencyId: "core-1", correct: 2, total: 9 }] }),
    ];
    const out = calculateStudentMastery({
      domains: [TEST_DOMAINS[0]],
      competencies: coreComps,
      assessments,
      results,
    });
    const c1 = out.competencies.find((c) => c.competencyId === "core-1")!;
    assert.equal(c1.masteryScore, 30);
    assert.equal(c1.classification, "Needs Support");
    assert.equal(c1.trend, "declining");
    assert.equal(c1.scoreDelta, -78);
  });

  it("skips invalid observations and incomplete assessments", () => {
    const assessments = [
      makeCompletedAssessment({ id: "inc", submittedAt: "2026-02-01T10:00:00.000Z", status: "started" }),
      makeCompletedAssessment({ id: "bad-date", submittedAt: "not-a-date" }),
      makeCompletedAssessment({ id: "ok", submittedAt: "2026-02-02T10:00:00.000Z" }),
    ];
    const results = [
      makeResult({ id: "r-inc", assessmentId: "inc", completedAt: "2026-02-01T10:00:00.000Z", entries: [{ competencyId: "core-1", correct: 1, total: 1 }] }),
      makeResult({ id: "r-bad-date", assessmentId: "bad-date", completedAt: "invalid-date", entries: [{ competencyId: "core-1", correct: 1, total: 1 }] }),
      makeResult({
        id: "r-ok",
        assessmentId: "ok",
        completedAt: "2026-02-02T10:00:00.000Z",
        entries: [
          { competencyId: "core-1", correct: 4, total: 5 },
          { competencyId: "core-2", correct: 7, total: 5 }, // correct > total (invalid)
          { competencyId: "core-3", correct: Number.NaN, total: 5 }, // NaN (invalid)
        ],
      }),
    ];
    assessments.push(
      makeCompletedAssessment({ id: "inv-zero", submittedAt: "2026-02-03T10:00:00.000Z" }),
      makeCompletedAssessment({ id: "inv-neg", submittedAt: "2026-02-04T10:00:00.000Z" })
    );
    results.push(
      makeResult({ id: "r-inv-zero", assessmentId: "inv-zero", completedAt: "2026-02-03T10:00:00.000Z", entries: [{ competencyId: "core-2", correct: 0, total: 0 }] }),
      makeResult({ id: "r-inv-neg", assessmentId: "inv-neg", completedAt: "2026-02-04T10:00:00.000Z", entries: [{ competencyId: "core-3", correct: -1, total: 5 }] })
    );
    const out = calculateStudentMastery({
      domains: [TEST_DOMAINS[0]],
      competencies: coreComps,
      assessments,
      results,
    });
    assert.equal(out.competencies.find((c) => c.competencyId === "core-1")!.masteryScore, 80);
    assert.equal(out.competencies.find((c) => c.competencyId === "core-2")!.masteryScore, null);
    assert.equal(out.competencies.find((c) => c.competencyId === "core-3")!.masteryScore, null);
  });

  it("uses only the latest 5 valid observations for mastery score while preserving total attemptCount", () => {
    assert.equal(OBSERVATION_WINDOW_SIZE, 5);
    // Oldest attempt is 0/10; latest 5 attempts are each 9/10 -> 45/50 = 90%
    const assessments = [0, 1, 2, 3, 4, 5].map((i) =>
      makeCompletedAssessment({ id: `win-${i}`, submittedAt: `2026-02-0${i + 1}T10:00:00.000Z` })
    );
    const results = [0, 1, 2, 3, 4, 5].map((i) =>
      makeResult({
        id: `winr-${i}`,
        assessmentId: `win-${i}`,
        completedAt: `2026-02-0${i + 1}T10:00:00.000Z`,
        entries: [{ competencyId: "core-1", correct: i === 0 ? 0 : 9, total: 10 }],
      })
    );
    const out = calculateStudentMastery({
      domains: [TEST_DOMAINS[0]],
      competencies: coreComps,
      assessments,
      results,
    });
    const c1 = out.competencies.find((c) => c.competencyId === "core-1")!;
    assert.equal(c1.attemptCount, 6);
    assert.equal(c1.windowCount, 5);
    assert.equal(c1.masteryScore, 90);
    assert.equal(c1.totalQuestionsEvaluated, 50);
    assert.equal(c1.totalQuestionsAllTime, 60);
  });

  it("classifies exact score boundaries and stable trends accurately", () => {
    assert.equal(classifyMastery(null), "Not Assessed");
    assert.equal(classifyMastery(0), "Needs Support");
    assert.equal(classifyMastery(49), "Needs Support");
    assert.equal(classifyMastery(50), "Developing");
    assert.equal(classifyMastery(79), "Developing");
    assert.equal(classifyMastery(80), "Mastered");
    assert.equal(classifyMastery(100), "Mastered");

    assert.equal(computeTrendDirection(null), "none");
    assert.equal(computeTrendDirection(5), "improving");
    assert.equal(computeTrendDirection(-5), "declining");
    assert.equal(computeTrendDirection(0), "stable");
  });
});

// ---------------------------------------------------------------------------
// 2. Achievement Badges Evaluation & Persistence Tests (All 8 Badges)
// ---------------------------------------------------------------------------
describe("Achievement Badge Rules & Persistence", () => {
  const core10 = makeCompetencies("dom-core", "core", 10);
  const data2 = makeCompetencies("dom-data", "data", 2);
  const allComps = [...core10, ...data2];

  it("defines exactly 8 distinct badges in catalog", () => {
    assert.equal(BADGE_CATALOG.length, 8);
    assert.equal(new Set(BADGE_CATALOG.map((b) => b.id)).size, 8);
  });

  it("awards First Signal, Skill Explorer, Foundation Builder, Precision Ace, Consistent Learner, Phoenix Rise, Domain Specialist, and Mastery Crown when criteria are met", () => {
    const assessments = [
      makeCompletedAssessment({ id: "b1", submittedAt: "2026-03-01T10:00:00.000Z" }),
      makeCompletedAssessment({ id: "b2", submittedAt: "2026-03-02T10:00:00.000Z" }),
      makeCompletedAssessment({ id: "b3", submittedAt: "2026-03-03T10:00:00.000Z" }),
    ];
    const results = [
      // Day 1: core-1 starts low (1/3 = 33%)
      makeResult({
        id: "br1",
        assessmentId: "b1",
        completedAt: "2026-03-01T10:00:00.000Z",
        entries: [{ competencyId: "core-1", correct: 1, total: 3 }],
      }),
      // Day 2: core-1 jumps to 10/10 = 100% (cumulative 11/13 = 85%, +67 pts -> Phoenix Rise + Precision Ace + Domain Specialist)
      makeResult({
        id: "br2",
        assessmentId: "b2",
        completedAt: "2026-03-02T10:00:00.000Z",
        entries: [
          { competencyId: "core-1", correct: 10, total: 10 },
          { competencyId: "core-2", correct: 4, total: 4 },
          { competencyId: "core-3", correct: 4, total: 4 },
          { competencyId: "core-4", correct: 4, total: 4 },
          { competencyId: "core-5", correct: 4, total: 4 },
        ],
      }),
      // Day 3: 5 more mastered skills (core-6..10 at 4/5 = 80%) -> 10 mastered total for Mastery Crown
      makeResult({
        id: "br3",
        assessmentId: "b3",
        completedAt: "2026-03-03T10:00:00.000Z",
        entries: [
          { competencyId: "core-6", correct: 4, total: 5 },
          { competencyId: "core-7", correct: 4, total: 5 },
          { competencyId: "core-8", correct: 4, total: 5 },
          { competencyId: "core-9", correct: 4, total: 5 },
          { competencyId: "core-10", correct: 4, total: 5 },
        ],
      }),
    ];

    const computation = calculateStudentMastery({
      domains: TEST_DOMAINS,
      competencies: allComps,
      assessments,
      results,
    });
    const eval1 = evaluateBadgeEligibility({
      studentId: "student-test-1",
      computation,
      existingEarned: [],
      nowIso: "2026-03-03T12:00:00.000Z",
    });

    const earnedIds = eval1.statuses.filter((s) => s.earned).map((s) => s.id).sort();
    assert.deepEqual(earnedIds, [
      "consistent_learner",
      "domain_specialist",
      "first_signal",
      "foundation_builder",
      "mastery_crown",
      "phoenix_rise",
      "precision_ace",
      "skill_explorer",
    ]);

    // Re-evaluating with existingEarned produces ZERO duplicates
    const eval2 = evaluateBadgeEligibility({
      studentId: "student-test-1",
      computation,
      existingEarned: eval1.newlyEarned,
      nowIso: "2026-03-04T12:00:00.000Z",
    });
    assert.equal(eval2.newlyEarned.length, 0);
  });

  it("enforces negative boundaries for Domain Specialist, Precision Ace, Phoenix Rise, and Consistent Learner", () => {
    assert.equal(DOMAIN_SPECIALIST_MIN_QUESTIONS, 3);
    // 3 exams on SAME day, Precision Ace only has 4 Qs (not 5), Phoenix Rise only has 2 Qs per attempt,
    // Domain Specialist has 5 skills at 100% split across 2 domains (3 + 2, not 5 in same domain)
    const assessments = [
      makeCompletedAssessment({ id: "neg1", submittedAt: "2026-03-05T08:00:00.000Z" }),
      makeCompletedAssessment({ id: "neg2", submittedAt: "2026-03-05T12:00:00.000Z" }),
      makeCompletedAssessment({ id: "neg3", submittedAt: "2026-03-05T16:00:00.000Z" }),
    ];
    const results = [
      makeResult({
        id: "nr1",
        assessmentId: "neg1",
        completedAt: "2026-03-05T08:00:00.000Z",
        entries: [{ competencyId: "core-1", correct: 0, total: 2 }], // only 2 Qs
      }),
      makeResult({
        id: "nr2",
        assessmentId: "neg2",
        completedAt: "2026-03-05T12:00:00.000Z",
        entries: [
          { competencyId: "core-1", correct: 2, total: 2 }, // +100% but only 2 Qs -> no Phoenix Rise
          { competencyId: "core-2", correct: 4, total: 4 }, // only 4 Qs -> no Precision Ace
          { competencyId: "core-3", correct: 3, total: 3 },
        ],
      }),
      makeResult({
        id: "nr3",
        assessmentId: "neg3",
        completedAt: "2026-03-05T16:00:00.000Z",
        entries: [
          { competencyId: "data-1", correct: 3, total: 3 },
          { competencyId: "data-2", correct: 3, total: 3 },
        ],
      }),
    ];

    const computation = calculateStudentMastery({
      domains: TEST_DOMAINS,
      competencies: allComps,
      assessments,
      results,
    });
    const evalOut = evaluateBadgeEligibility({
      studentId: "student-neg",
      computation,
      existingEarned: [],
    });

    const isEarned = (id: string) => evalOut.statuses.find((b) => b.id === id)!.earned;
    assert.equal(isEarned("first_signal"), true);
    assert.equal(isEarned("skill_explorer"), true);
    assert.equal(isEarned("foundation_builder"), true);
    assert.equal(isEarned("precision_ace"), false);
    assert.equal(isEarned("phoenix_rise"), false);
    assert.equal(isEarned("consistent_learner"), false);
    assert.equal(isEarned("domain_specialist"), false);
    assert.equal(isEarned("mastery_crown"), false);
  });

  it("never revokes previously earned badges when later assessment scores decline", () => {
    const student: User = {
      id: "student-persist",
      email: "persist@example.com",
      name: "Persist Student",
      role: "student",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const assessments = [
      makeCompletedAssessment({ id: "p1", studentId: student.id, submittedAt: "2026-03-01T10:00:00.000Z" }),
    ];
    const results = [
      makeResult({
        id: "pr1",
        assessmentId: "p1",
        studentId: student.id,
        completedAt: "2026-03-01T10:00:00.000Z",
        entries: [{ competencyId: "core-1", correct: 5, total: 5 }],
      }),
    ];

    const repo = new InMemoryMasteryRepository(student, [TEST_DOMAINS[0]], core10.slice(0, 3), assessments, results);
    const service = new MasteryService(repo);

    // First run earns precision_ace & first_signal
    const first = service.evaluateAndPersistStudentMastery(student.id, { nowIso: "2026-03-01T12:00:00.000Z" });
    assert.ok(first.newlyEarnedBadges.some((b) => b.badgeId === "precision_ace"));

    // Add poor subsequent assessments pulling mastery down
    for (let i = 2; i <= 6; i++) {
      const aId = `p${i}`;
      repo.assessments.push(
        makeCompletedAssessment({ id: aId, studentId: student.id, submittedAt: `2026-03-0${i}T10:00:00.000Z` })
      );
      repo.results.push(
        makeResult({
          id: `pr${i}`,
          assessmentId: aId,
          studentId: student.id,
          completedAt: `2026-03-0${i}T10:00:00.000Z`,
          entries: [{ competencyId: "core-1", correct: 0, total: 5 }],
        })
      );
    }

    const second = service.evaluateAndPersistStudentMastery(student.id, { nowIso: "2026-03-07T12:00:00.000Z" });
    assert.equal(second.profile.summary.overallMastery, 0);
    assert.equal(second.profile.badges.find((b) => b.id === "precision_ace")!.earned, true);
    assert.equal(second.profile.badges.find((b) => b.id === "precision_ace")!.earnedAt, "2026-03-01T12:00:00.000Z");
  });
});

// ---------------------------------------------------------------------------
// 3. API Authorization, Privacy, & Post-Submission Hook Tests
// ---------------------------------------------------------------------------
describe("Mastery API Authorization & Submission Hook", () => {
  const dbPath = path.resolve(process.cwd(), "db.json");
  let originalDbFile: string;
  let originalSave: () => void;
  let server: http.Server;
  let baseUrl: string;
  let activeHeaderUser: { id: string; role: "student" | "teacher" | "admin"; name: string; email: string } | null = null;

  before(async () => {
    originalDbFile = fs.readFileSync(dbPath, "utf8");
    originalSave = db.save.bind(db);
    db.save = () => {};

    // Seed isolated test accounts in memory only
    db.data.users.push(
      {
        id: "mtest-student-a",
        email: "mtest-a@example.com",
        name: "Test Student A",
        role: "student",
        passwordHash: "MUST_NEVER_LEAK",
        createdAt: "2026-01-01T00:00:00.000Z",
        enrolledCourseIds: ["dom-core"],
      },
      {
        id: "mtest-teacher-1",
        email: "mtest-t1@example.com",
        name: "Test Teacher 1",
        role: "teacher",
        passwordHash: "MUST_NEVER_LEAK",
        createdAt: "2026-01-01T00:00:00.000Z",
      }
    );
    db.data.domains.push({
      id: "mtest-dom-1",
      name: "Mastery Test Domain",
      description: "Domain for API test",
      createdAt: "2026-01-01T00:00:00.000Z",
      instructorId: "mtest-teacher-1",
      assignedStudentIds: ["mtest-student-a"],
    });
    db.data.competencies.push({
      id: "mtest-comp-1",
      domainId: "mtest-dom-1",
      name: "Test Competency 1",
      description: "Competency for API test",
    });
    db.data.assessments.push({
      id: "mtest-exam-submit",
      studentId: "mtest-student-a",
      domainId: "mtest-dom-1",
      title: "Submit Hook Exam",
      status: "started",
      startedAt: "2026-04-01T10:00:00.000Z",
      questions: [
        {
          id: "mtest-q1",
          assessmentId: "mtest-exam-submit",
          competencyId: "mtest-comp-1",
          questionText: "What is 2+2?",
          questionType: "mcq",
          options: ["3", "4", "5", "6"],
          correctAnswer: "4",
          explanation: "Basic arithmetic",
          difficulty: "beginner",
        },
      ],
      answers: {},
    });

    const authMiddlewares = createAuthMiddlewareFactory({
      getSessionFromHeaders: async () => {
        if (!activeHeaderUser) return null;
        return {
          session: {
            id: `sess-${activeHeaderUser.id}`,
            userId: activeHeaderUser.id,
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          },
          user: {
            id: activeHeaderUser.id,
            email: activeHeaderUser.email,
            name: activeHeaderUser.name,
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
            role: activeHeaderUser?.role || "student",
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
    // Restore in-memory db.data from untouched snapshot on disk
    db.data = JSON.parse(originalDbFile);
    assert.equal(fs.readFileSync(dbPath, "utf8"), originalDbFile, "db.json must remain unmodified after tests");
  });

  it("blocks unauthenticated requests with 401", async () => {
    activeHeaderUser = null;
    const res = await fetch(`${baseUrl}/api/v1/mastery/me`);
    assert.equal(res.status, 401);
  });

  it("allows student to read own mastery & badges and blocks teacher student-lookup route with 403", async () => {
    activeHeaderUser = { id: "mtest-student-a", role: "student", name: "Test Student A", email: "mtest-a@example.com" };

    const catalogRes = await fetch(`${baseUrl}/api/v1/mastery/badges`);
    assert.equal(catalogRes.status, 200);
    const catalog = await catalogRes.json();
    assert.equal(catalog.totalCount, 8);

    const meRes = await fetch(`${baseUrl}/api/v1/mastery/me`);
    assert.equal(meRes.status, 200);
    const meText = await meRes.text();
    assert.ok(!meText.includes("MUST_NEVER_LEAK"));
    assert.ok(!meText.includes("Basic arithmetic"));

    const badgesRes = await fetch(`${baseUrl}/api/v1/mastery/me/badges`);
    assert.equal(badgesRes.status, 200);

    const forbiddenRes = await fetch(`${baseUrl}/api/v1/teacher/students/mtest-student-a/mastery`);
    assert.equal(forbiddenRes.status, 403);
  });

  it("allows teacher to inspect authorized student mastery without leaking sensitive fields, rejects non-student/missing", async () => {
    activeHeaderUser = { id: "mtest-teacher-1", role: "teacher", name: "Test Teacher 1", email: "mtest-t1@example.com" };

    const okRes = await fetch(`${baseUrl}/api/v1/teacher/students/mtest-student-a/mastery`);
    assert.equal(okRes.status, 200);
    const payloadText = await okRes.text();
    assert.ok(!payloadText.includes("MUST_NEVER_LEAK"));
    assert.ok(!payloadText.includes("correctAnswer"));
    const payload = JSON.parse(payloadText);
    assert.equal(payload.student.id, "mtest-student-a");

    const nonStudentRes = await fetch(`${baseUrl}/api/v1/teacher/students/mtest-teacher-1/mastery`);
    assert.equal(nonStudentRes.status, 403);

    const missingRes = await fetch(`${baseUrl}/api/v1/teacher/students/nonexistent-student-xyz/mastery`);
    assert.equal(missingRes.status, 404);
  });

  it("submitting an assessment still succeeds even if mastery evaluation throws, and normally persists badges", async () => {
    activeHeaderUser = { id: "mtest-student-a", role: "student", name: "Test Student A", email: "mtest-a@example.com" };

    const origEval = masteryService.evaluateAndPersistStudentMastery.bind(masteryService);
    masteryService.evaluateAndPersistStudentMastery = () => {
      throw new Error("Simulated mastery subsystem failure");
    };

    try {
      const submitRes = await fetch(`${baseUrl}/api/v1/assessments/mtest-exam-submit/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: { "mtest-q1": "4" } }),
      });
      assert.equal(submitRes.status, 200);
      const body = await submitRes.json();
      assert.equal(body.overallScore, 100);
    } finally {
      masteryService.evaluateAndPersistStudentMastery = origEval;
    }

    // Re-evaluating via service now awards first_signal cleanly
    const evalOut = masteryService.evaluateAndPersistStudentMastery("mtest-student-a");
    assert.ok(evalOut.profile.badges.find((b) => b.id === "first_signal")!.earned);
  });
});

// ---------------------------------------------------------------------------
// 4. Frontend SSR Rendering Checks (Badges, Heat Map, Profile)
// ---------------------------------------------------------------------------
describe("Mastery UI Components SSR Rendering", () => {
  const sampleProfile = (() => {
    const student: User = {
      id: "ui-student-1",
      email: "ui@example.com",
      name: "UI Scholar",
      role: "student",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const comps = makeCompetencies("dom-core", "core", 3);
    const assessments = [
      makeCompletedAssessment({ id: "u1", studentId: student.id, submittedAt: "2026-03-01T10:00:00.000Z" }),
    ];
    const results = [
      makeResult({
        id: "ur1",
        assessmentId: "u1",
        studentId: student.id,
        completedAt: "2026-03-01T10:00:00.000Z",
        entries: [
          { competencyId: "core-1", competencyName: "Distributed Consensus", correct: 5, total: 5 },
          { competencyId: "core-2", competencyName: "Indexing Basics", correct: 3, total: 5 },
        ],
      }),
    ];
    const repo = new InMemoryMasteryRepository(student, [TEST_DOMAINS[0]], comps, assessments, results);
    return new MasteryService(repo).evaluateAndPersistStudentMastery(student.id).profile;
  })();

  it("renders unique custom SVG artwork for all 8 achievement badges", () => {
    const svgs = BADGE_CATALOG.map((badge) =>
      renderToStaticMarkup(
        React.createElement(MasteryBadge, {
          badgeId: badge.id,
          name: badge.name,
          tier: badge.tier,
          earned: true,
        })
      )
    );
    assert.equal(new Set(svgs).size, 8, "Every badge must render a unique custom SVG emblem");
  });

  it("renders BadgeCollection, StudentMasteryHeatMap, and StudentMasteryProfile in both student and teacher modes", () => {
    const badgeHtml = renderToStaticMarkup(
      React.createElement(BadgeCollection, { badges: sampleProfile.badges })
    );
    assert.ok(badgeHtml.includes("First Signal"));
    assert.ok(badgeHtml.includes("Precision Ace"));
    assert.ok(badgeHtml.includes("grid-cols-1 sm:grid-cols-2 xl:grid-cols-4"));

    const heatMapHtml = renderToStaticMarkup(
      React.createElement(StudentMasteryHeatMap, {
        domains: sampleProfile.domains,
        summary: sampleProfile.summary,
      })
    );
    assert.ok(heatMapHtml.includes("Core Systems"));
    assert.ok(heatMapHtml.includes("Mastered"));
    assert.ok(heatMapHtml.includes("Developing"));
    assert.ok(heatMapHtml.includes("Not Assessed"));

    const studentProfileHtml = renderToStaticMarkup(
      React.createElement(StudentMasteryProfile, {
        mode: "student",
        initialProfile: sampleProfile,
      })
    );
    assert.ok(studentProfileHtml.includes("Your Skill Mastery Profile"));

    const teacherProfileHtml = renderToStaticMarkup(
      React.createElement(StudentMasteryProfile, {
        mode: "teacher",
        initialProfile: sampleProfile,
      })
    );
    assert.ok(teacherProfileHtml.includes("Instructor Mastery Inspection"));
    assert.ok(teacherProfileHtml.includes("UI Scholar"));
  });
});
