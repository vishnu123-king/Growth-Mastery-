import { BADGE_CATALOG, BADGE_CRITERIA_VERSION, evaluateBadgeEligibility } from "./mastery.badges";
import { calculateStudentMastery } from "./mastery.calculator";
import { defaultMasteryRepository, type MasteryRepository } from "./mastery.repository";
import type {
  BadgeDefinition,
  BadgeStatusItem,
  EarnedBadgeRecord,
  StudentMasteryProfile,
  StudentMasterySnapshot,
} from "./mastery.types";

export interface EvaluateMasteryResult {
  profile: StudentMasteryProfile;
  newlyEarnedBadges: EarnedBadgeRecord[];
}

export class MasteryService {
  constructor(private readonly repository: MasteryRepository = defaultMasteryRepository) {}

  getBadgeCatalog(): {
    criteriaVersion: string;
    totalCount: number;
    badges: readonly BadgeDefinition[];
  } {
    return {
      criteriaVersion: BADGE_CRITERIA_VERSION,
      totalCount: BADGE_CATALOG.length,
      badges: BADGE_CATALOG,
    };
  }

  evaluateAndPersistStudentMastery(
    studentId: string,
    options: { nowIso?: string } = {}
  ): EvaluateMasteryResult {
    const student = this.repository.getStudentById(studentId);
    if (!student) {
      throw new Error("Student profile not found.");
    }

    const nowIso = options.nowIso || new Date().toISOString();
    const domains = this.repository.getDomainsForStudent(studentId);
    const competencies = this.repository.getAllCompetencies();
    const assessments = this.repository.getCompletedAssessmentsForStudent(studentId);
    const results = this.repository.getAssessmentResultsForStudent(studentId);

    const computation = calculateStudentMastery({
      domains,
      competencies,
      assessments,
      results,
    });

    const existingBadges = this.repository.getEarnedBadges(studentId);
    const badgeEval = evaluateBadgeEligibility({
      studentId,
      computation,
      existingEarned: existingBadges,
      nowIso,
    });

    const newlyEarnedBadges = this.repository.persistNewBadges(badgeEval.newlyEarned);
    const earnedBadgesCount = badgeEval.statuses.filter((b) => b.earned).length;

    const snapshot: StudentMasterySnapshot = {
      studentId,
      overallMastery: computation.summary.overallMastery,
      overallClassification: computation.summary.overallClassification,
      assessedCompetencies: computation.summary.assessedCompetencies,
      masteredCount: computation.summary.masteredCount,
      developingCount: computation.summary.developingCount,
      needsSupportCount: computation.summary.needsSupportCount,
      completedAssessmentsCount: computation.summary.completedAssessmentsCount,
      earnedBadgesCount,
      updatedAt: nowIso,
    };
    this.repository.saveMasterySnapshot(snapshot);

    // Explicitly strip any sensitive credentials before constructing client payload
    const profile: StudentMasteryProfile = {
      student: {
        id: student.id,
        name: student.name,
        email: student.email,
        role: student.role,
        enrolledCourseIds: [...(student.enrolledCourseIds || [])],
        createdAt: student.createdAt,
      },
      summary: computation.summary,
      domains: computation.domains,
      competencies: computation.competencies,
      assessmentHistory: computation.assessmentHistory,
      badges: badgeEval.statuses,
      earnedBadgesCount,
      totalBadgesCount: badgeEval.statuses.length,
      recommendedFocus: computation.recommendedFocus,
      generatedAt: nowIso,
    };

    return {
      profile,
      newlyEarnedBadges,
    };
  }

  getStudentMasteryProfile(studentId: string): StudentMasteryProfile {
    return this.evaluateAndPersistStudentMastery(studentId).profile;
  }

  getStudentBadges(studentId: string): {
    criteriaVersion: string;
    earnedCount: number;
    totalCount: number;
    badges: BadgeStatusItem[];
    newlyEarnedCount: number;
  } {
    const { profile, newlyEarnedBadges } = this.evaluateAndPersistStudentMastery(studentId);
    return {
      criteriaVersion: BADGE_CRITERIA_VERSION,
      earnedCount: profile.earnedBadgesCount,
      totalCount: profile.totalBadgesCount,
      badges: profile.badges,
      newlyEarnedCount: newlyEarnedBadges.length,
    };
  }

  canTeacherViewStudent(teacherUserId: string, targetStudentId: string): boolean {
    return this.repository.canTeacherAccessStudent(teacherUserId, targetStudentId);
  }
}

export const masteryService = new MasteryService();
