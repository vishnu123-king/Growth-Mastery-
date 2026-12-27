import type {
  BadgeStatusItem,
  LearningDomain,
  ProfileBadgeItem,
  ProfileDirectoryEntry,
  PublicUserProfile,
  StudentCompletedCourseSummary,
  TeacherBadgeId,
  TeacherCourseSummary,
  UpdateOwnProfileInput,
  User,
} from "../../src/types";
import { canAccessStudent } from "../auth/policies";
import { db } from "../db";
import { masteryService } from "../mastery/mastery.service";

const MAX_SHORT_TEXT = 120;
const MAX_BIO_LENGTH = 800;
const MAX_LIST_ITEMS = 12;
const MAX_LIST_ITEM_LENGTH = 160;

export class ProfileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfileValidationError";
  }
}

/**
 * Validates and normalizes an external social profile URL strictly to an allowlisted host.
 * Returns empty string when cleared, throws ProfileValidationError on invalid or unsafe URLs.
 */
export function sanitizeSocialUrl(
  raw: unknown,
  platform: "github" | "linkedin"
): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") {
    throw new ProfileValidationError(`Invalid ${platform} URL format.`);
  }
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const candidate =
    /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.includes("://") || /^[a-z]+:/i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new ProfileValidationError(
      `Please enter a valid ${platform === "github" ? "GitHub" : "LinkedIn"} URL.`
    );
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ProfileValidationError(
      `${platform === "github" ? "GitHub" : "LinkedIn"} URL must use http or https.`
    );
  }

  const host = parsed.hostname.toLowerCase();
  const allowedHosts =
    platform === "github"
      ? ["github.com", "www.github.com"]
      : ["linkedin.com", "www.linkedin.com"];

  if (!allowedHosts.includes(host)) {
    throw new ProfileValidationError(
      platform === "github"
        ? "GitHub link must point to github.com."
        : "LinkedIn link must point to linkedin.com."
    );
  }

  parsed.protocol = "https:";
  parsed.hash = "";
  const normalized = parsed.toString();
  if (normalized.length > 300) {
    throw new ProfileValidationError("Profile link is too long.");
  }
  return normalized;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function sanitizeMultilineText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\r\n/g, "\n").trim().slice(0, maxLen);
}

function sanitizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const cleaned = entry.replace(/\s+/g, " ").trim().slice(0, MAX_LIST_ITEM_LENGTH);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= MAX_LIST_ITEMS) break;
  }
  return out;
}

export function sanitizeProfileUpdate(
  rawBody: unknown,
  role: User["role"]
): UpdateOwnProfileInput {
  if (!rawBody || typeof rawBody !== "object") {
    throw new ProfileValidationError("Invalid profile update payload.");
  }
  const body = rawBody as Record<string, unknown>;
  const patch: UpdateOwnProfileInput = {};

  if ("headline" in body) {
    patch.headline = sanitizeText(body.headline, MAX_SHORT_TEXT);
  }
  if ("bio" in body) {
    patch.bio = sanitizeMultilineText(body.bio, MAX_BIO_LENGTH);
  }
  if ("location" in body) {
    patch.location = sanitizeText(body.location, MAX_SHORT_TEXT);
  }
  if ("githubUrl" in body) {
    patch.githubUrl = sanitizeSocialUrl(body.githubUrl, "github");
  }
  if ("linkedinUrl" in body) {
    patch.linkedinUrl = sanitizeSocialUrl(body.linkedinUrl, "linkedin");
  }

  if (role === "teacher" || role === "admin") {
    if ("department" in body) {
      patch.department = sanitizeText(body.department, MAX_SHORT_TEXT);
    }
    if ("experienceYears" in body) {
      if (body.experienceYears === null || body.experienceYears === "") {
        patch.experienceYears = undefined;
      } else {
        const yrs = Number(body.experienceYears);
        if (!Number.isFinite(yrs) || yrs < 0 || yrs > 60) {
          throw new ProfileValidationError("Experience years must be between 0 and 60.");
        }
        patch.experienceYears = Math.round(yrs);
      }
    }
    if ("qualifications" in body) {
      patch.qualifications = sanitizeStringList(body.qualifications);
    }
    if ("achievements" in body) {
      patch.achievements = sanitizeStringList(body.achievements);
    }
    if ("specializations" in body) {
      patch.specializations = sanitizeStringList(body.specializations);
    }
  }

  return patch;
}

function getCoursesLedByTeacher(user: User): LearningDomain[] {
  const normalizedName = user.name.trim().toLowerCase();
  return db.data.domains.filter((d) => {
    if (d.instructorId && d.instructorId === user.id) return true;
    if (d.instructor && d.instructor.trim().toLowerCase() === normalizedName) return true;
    return false;
  });
}

function computeTeacherBadges(params: {
  user: User;
  coursesCount: number;
  publishedExamsCount: number;
  studentsReachedCount: number;
  gradedSubmissionsCount: number;
}): ProfileBadgeItem[] {
  const {
    user,
    coursesCount,
    publishedExamsCount,
    studentsReachedCount,
    gradedSubmissionsCount,
  } = params;

  const hasQualifications = (user.qualifications || []).length > 0;
  const hasLinks = Boolean(user.githubUrl || user.linkedinUrl);

  const defs: Array<{
    id: TeacherBadgeId;
    name: string;
    tier: ProfileBadgeItem["tier"];
    criteriaText: string;
    description: string;
    progressCurrent: number;
    progressTarget: number;
    earned: boolean;
    evidenceSummary: string;
  }> = [
    {
      id: "curriculum_architect",
      name: "Curriculum Architect",
      tier: "bronze",
      criteriaText: "Lead or author at least 1 active course domain.",
      description: "Designed and structured curriculum pathways for learners.",
      progressCurrent: Math.min(coursesCount, 1),
      progressTarget: 1,
      earned: coursesCount >= 1,
      evidenceSummary: `Leading ${coursesCount} course${coursesCount === 1 ? "" : "s"}.`,
    },
    {
      id: "assessment_builder",
      name: "Assessment Builder",
      tier: "silver",
      criteriaText: "Publish at least 1 diagnostic assessment template.",
      description: "Authored formal diagnostic examinations to evaluate student mastery.",
      progressCurrent: Math.min(publishedExamsCount, 1),
      progressTarget: 1,
      earned: publishedExamsCount >= 1,
      evidenceSummary: `${publishedExamsCount} published exam template${
        publishedExamsCount === 1 ? "" : "s"
      }.`,
    },
    {
      id: "mentor_guide",
      name: "Mentor Guide",
      tier: "silver",
      criteriaText: "Reach at least 1 student across led courses.",
      description: "Actively guiding enrolled students through competency diagnostics.",
      progressCurrent: Math.min(studentsReachedCount, 1),
      progressTarget: 1,
      earned: studentsReachedCount >= 1,
      evidenceSummary: `Supporting ${studentsReachedCount} student${
        studentsReachedCount === 1 ? "" : "s"
      }.`,
    },
    {
      id: "grading_steward",
      name: "Evaluation Steward",
      tier: "gold",
      criteriaText: "Evaluate at least 5 completed student submissions in led courses.",
      description: "Sustained commitment to timely, evidence-based student assessment.",
      progressCurrent: Math.min(gradedSubmissionsCount, 5),
      progressTarget: 5,
      earned: gradedSubmissionsCount >= 5,
      evidenceSummary: `${gradedSubmissionsCount}/5 completed submissions reviewed.`,
    },
    {
      id: "verified_faculty",
      name: "Verified Faculty Profile",
      tier: "bronze",
      criteriaText: "Add at least 1 qualification and 1 professional profile link (GitHub or LinkedIn).",
      description: "Maintains a transparent, credentialed educator profile for students.",
      progressCurrent: (hasQualifications ? 1 : 0) + (hasLinks ? 1 : 0),
      progressTarget: 2,
      earned: hasQualifications && hasLinks,
      evidenceSummary:
        hasQualifications && hasLinks
          ? "Qualifications and professional links published."
          : "Add qualifications and a GitHub or LinkedIn link to unlock.",
    },
    {
      id: "master_educator",
      name: "Master Educator",
      tier: "platinum",
      criteriaText: "Lead at least 2 courses and evaluate at least 10 student submissions.",
      description: "Demonstrated sustained academic leadership across multiple cohorts.",
      progressCurrent: Math.min(coursesCount, 2) + Math.min(gradedSubmissionsCount, 10),
      progressTarget: 12,
      earned: coursesCount >= 2 && gradedSubmissionsCount >= 10,
      evidenceSummary: `${coursesCount}/2 courses · ${gradedSubmissionsCount}/10 submissions.`,
    },
  ];

  return defs.map((d) => ({
    id: d.id,
    name: d.name,
    tier: d.tier,
    description: d.description,
    criteriaText: d.criteriaText,
    earned: d.earned,
    evidenceSummary: d.evidenceSummary,
    progressCurrent: d.progressCurrent,
    progressTarget: d.progressTarget,
    progressPercent:
      d.earned
        ? 100
        : d.progressTarget > 0
        ? Math.min(99, Math.round((d.progressCurrent / d.progressTarget) * 100))
        : 0,
  }));
}

function buildStudentProfileData(user: User) {
  const mastery = masteryService.getStudentMasteryProfile(user.id);
  const completedAssessments = db.data.assessments.filter(
    (a) => a.studentId === user.id && a.status === "completed"
  );
  const resultsByAssessment = new Map(
    db.data.assessmentResults
      .filter((r) => r.studentId === user.id)
      .map((r) => [r.assessmentId, r])
  );

  // Build completed courses list strictly from real completed assessments per domain
  const domainMap = new Map(db.data.domains.map((d) => [d.id, d]));
  const masteryByDomain = new Map(mastery.domains.map((d) => [d.domainId, d]));
  const attemptsByDomain = new Map<
    string,
    Array<{ score: number; completedAt: string }>
  >();

  for (const a of completedAssessments) {
    const res = resultsByAssessment.get(a.id);
    const score = res?.overallScore ?? a.score ?? 0;
    const completedAt = res?.completedAt || a.submittedAt || a.startedAt;
    const list = attemptsByDomain.get(a.domainId) || [];
    list.push({ score, completedAt });
    attemptsByDomain.set(a.domainId, list);
  }

  const completedCourses: StudentCompletedCourseSummary[] = [];
  for (const [domainId, attempts] of attemptsByDomain.entries()) {
    const domain = domainMap.get(domainId);
    const domainMastery = masteryByDomain.get(domainId);
    const sortedDates = attempts
      .map((x) => x.completedAt)
      .filter(Boolean)
      .sort((a, b) => Date.parse(b) - Date.parse(a));
    const bestScore = Math.max(...attempts.map((x) => x.score));
    completedCourses.push({
      domainId,
      domainName: domain?.name || "Curriculum Course",
      instructor: domain?.instructor,
      instructorId: domain?.instructorId,
      attemptsCount: attempts.length,
      bestScore,
      masteryScore: domainMastery?.masteryScore ?? null,
      lastCompletedAt: sortedDates[0] || new Date(0).toISOString(),
    });
  }
  completedCourses.sort(
    (a, b) => Date.parse(b.lastCompletedAt) - Date.parse(a.lastCompletedAt)
  );

  const earnedBadgesCount = mastery.earnedBadgesCount;
  const totalBadgesCount = mastery.totalBadgesCount;
  const safeMastery = {
    ...mastery,
    student: {
      ...mastery.student,
      // Do not expose raw email inside mastery sub-object for other viewers
      email: "",
    },
  };

  return {
    enrolledCoursesCount: (user.enrolledCourseIds || []).length,
    coursesCompletedCount: completedCourses.length,
    completedCourses,
    assessmentsCompletedCount: mastery.summary.completedAssessmentsCount,
    assessments: mastery.assessmentHistory,
    badges: mastery.badges as BadgeStatusItem[],
    earnedBadgesCount,
    totalBadgesCount,
    mastery: safeMastery,
  };
}

function buildTeacherProfileData(user: User) {
  const ledDomains = getCoursesLedByTeacher(user);
  const ledDomainIds = new Set(ledDomains.map((d) => d.id));

  const publishedExams = db.data.assessmentTemplates.filter(
    (t) =>
      t.isPublished &&
      (t.createdById === user.id ||
        (t.createdBy && t.createdBy.trim().toLowerCase() === user.name.trim().toLowerCase()) ||
        ledDomainIds.has(t.domainId))
  );

  const studentsReachedSet = new Set<string>();
  for (const domain of ledDomains) {
    for (const sid of domain.assignedStudentIds || []) {
      studentsReachedSet.add(sid);
    }
    for (const u of db.data.users) {
      if (u.role === "student" && (u.enrolledCourseIds || []).includes(domain.id)) {
        studentsReachedSet.add(u.id);
      }
    }
  }

  const gradedSubmissionsCount = db.data.assessments.filter(
    (a) => a.status === "completed" && ledDomainIds.has(a.domainId)
  ).length;

  const coursesTaught: TeacherCourseSummary[] = ledDomains.map((d) => ({
    domainId: d.id,
    domainName: d.name,
    description: d.description,
    status: d.status,
    enrolledCount: d.enrolledStudentsCount || (d.assignedStudentIds || []).length,
    publishedExamsCount: publishedExams.filter((t) => t.domainId === d.id).length,
  }));

  const badges = computeTeacherBadges({
    user,
    coursesCount: ledDomains.length,
    publishedExamsCount: publishedExams.length,
    studentsReachedCount: studentsReachedSet.size,
    gradedSubmissionsCount,
  });

  return {
    department: user.department || "",
    experienceYears: user.experienceYears,
    qualifications: user.qualifications || [],
    achievements: user.achievements || [],
    specializations: user.specializations || [],
    coursesTaught,
    badges,
    earnedBadgesCount: badges.filter((b) => b.earned).length,
    totalBadgesCount: badges.length,
    stats: {
      coursesLedCount: ledDomains.length,
      publishedExamsCount: publishedExams.length,
      studentsReachedCount: studentsReachedSet.size,
      gradedSubmissionsCount,
    },
  };
}

export function buildPublicUserProfile(
  targetUser: User,
  viewer: { userId: string; role: User["role"] }
): PublicUserProfile {
  const isOwner = viewer.userId === targetUser.id;
  const canViewEmail =
    isOwner ||
    viewer.role === "admin" ||
    (viewer.role === "teacher" &&
      targetUser.role === "student" &&
      canAccessStudent({ userId: viewer.userId, role: viewer.role }, targetUser.id));

  const base: PublicUserProfile = {
    id: targetUser.id,
    name: targetUser.name,
    role: targetUser.role,
    email: canViewEmail ? targetUser.email : undefined,
    createdAt: targetUser.createdAt,
    headline: targetUser.headline || "",
    bio: targetUser.bio || "",
    location: targetUser.location || "",
    githubUrl: targetUser.githubUrl || "",
    linkedinUrl: targetUser.linkedinUrl || "",
    isOwnProfile: isOwner,
  };

  if (targetUser.role === "student") {
    base.studentData = buildStudentProfileData(targetUser);
    // Keep email synced inside nested mastery object only when viewer may see it
    if (canViewEmail && base.studentData.mastery) {
      base.studentData.mastery.student.email = targetUser.email;
    }
  } else {
    base.teacherData = buildTeacherProfileData(targetUser);
  }

  return base;
}

export function listProfileDirectory(filters: {
  role?: string;
  query?: string;
}): ProfileDirectoryEntry[] {
  const roleFilter = (filters.role || "all").toLowerCase();
  const q = (filters.query || "").trim().toLowerCase();

  return db.data.users
    .filter((u) => !u.disabled)
    .filter((u) => roleFilter === "all" || u.role === roleFilter)
    .filter((u) => {
      if (!q) return true;
      const haystack = [
        u.name,
        u.role,
        u.headline || "",
        u.department || "",
        ...(u.qualifications || []),
        ...(u.specializations || []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    })
    .map((u) => {
      if (u.role === "student") {
        const mastery = masteryService.getStudentMasteryProfile(u.id);
        const completedDomains = new Set(
          db.data.assessments
            .filter((a) => a.studentId === u.id && a.status === "completed")
            .map((a) => a.domainId)
        );
        return {
          id: u.id,
          name: u.name,
          role: u.role,
          headline: u.headline || "Student Scholar",
          location: u.location || "",
          githubUrl: u.githubUrl || "",
          linkedinUrl: u.linkedinUrl || "",
          earnedBadgesCount: mastery.earnedBadgesCount,
          primaryMetricLabel: "Mastery",
          primaryMetricValue:
            mastery.summary.overallMastery === null
              ? "Not Assessed"
              : `${mastery.summary.overallMastery}%`,
          secondaryMetricLabel: "Courses",
          secondaryMetricValue: `${completedDomains.size} completed`,
        };
      }

      const teacherData = buildTeacherProfileData(u);
      return {
        id: u.id,
        name: u.name,
        role: u.role,
        headline:
          u.headline ||
          (u.role === "admin" ? "Platform Administrator" : "Faculty Instructor"),
        department: teacherData.department,
        location: u.location || "",
        githubUrl: u.githubUrl || "",
        linkedinUrl: u.linkedinUrl || "",
        earnedBadgesCount: teacherData.earnedBadgesCount,
        primaryMetricLabel: "Courses",
        primaryMetricValue: `${teacherData.stats.coursesLedCount} active`,
        secondaryMetricLabel: "Students",
        secondaryMetricValue: `${teacherData.stats.studentsReachedCount} reached`,
      };
    })
    .sort((a, b) => {
      const order: Record<string, number> = { teacher: 0, student: 1, admin: 2 };
      const diff = (order[a.role] ?? 3) - (order[b.role] ?? 3);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
}
