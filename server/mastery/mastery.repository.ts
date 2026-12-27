import type { Assessment, AssessmentResult, Competency, LearningDomain, User } from "../../src/types";
import { canAccessStudent } from "../auth/policies";
import { db } from "../db";
import type { EarnedBadgeRecord, StudentMasterySnapshot } from "./mastery.types";

export interface MasteryRepository {
  getStudentById(studentId: string): User | undefined;
  getDomainsForStudent(studentId: string): LearningDomain[];
  getAllCompetencies(): Competency[];
  getCompletedAssessmentsForStudent(studentId: string): Assessment[];
  getAssessmentResultsForStudent(studentId: string): AssessmentResult[];
  getEarnedBadges(studentId: string): EarnedBadgeRecord[];
  persistNewBadges(awards: EarnedBadgeRecord[]): EarnedBadgeRecord[];
  saveMasterySnapshot(snapshot: StudentMasterySnapshot): void;
  getMasterySnapshot(studentId: string): StudentMasterySnapshot | undefined;
  canTeacherAccessStudent(teacherUserId: string, targetStudentId: string): boolean;
}

/**
 * Persistence adapter backed by Growth Mastery's existing database store (db.ts).
 * Extends db.data cleanly with optional earnedBadges and masterySnapshots arrays
 * so all existing users, courses, assessments, and results remain untouched.
 */
export class AppDatabaseMasteryRepository implements MasteryRepository {
  private ensureCollections() {
    const store = db.data as typeof db.data & {
      earnedBadges?: EarnedBadgeRecord[];
      masterySnapshots?: StudentMasterySnapshot[];
    };
    if (!Array.isArray(store.earnedBadges)) {
      store.earnedBadges = [];
    }
    if (!Array.isArray(store.masterySnapshots)) {
      store.masterySnapshots = [];
    }
    return store;
  }

  getStudentById(studentId: string): User | undefined {
    return db.getUserById(studentId);
  }

  getDomainsForStudent(studentId: string): LearningDomain[] {
    // Include shared curriculum domains and the student's own personal self-study tracks
    return db.getDomains().filter((d) => !d.studentId || d.studentId === studentId);
  }

  getAllCompetencies(): Competency[] {
    return db.data.competencies || [];
  }

  getCompletedAssessmentsForStudent(studentId: string): Assessment[] {
    return (db.data.assessments || []).filter(
      (a) => a.studentId === studentId && a.status === "completed"
    );
  }

  getAssessmentResultsForStudent(studentId: string): AssessmentResult[] {
    return (db.data.assessmentResults || []).filter((r) => r.studentId === studentId);
  }

  getEarnedBadges(studentId: string): EarnedBadgeRecord[] {
    const store = this.ensureCollections();
    return store.earnedBadges!.filter((b) => b.studentId === studentId);
  }

  persistNewBadges(awards: EarnedBadgeRecord[]): EarnedBadgeRecord[] {
    if (!awards || awards.length === 0) return [];
    const store = this.ensureCollections();
    const inserted: EarnedBadgeRecord[] = [];

    for (const award of awards) {
      const exists = store.earnedBadges!.some(
        (b) => b.studentId === award.studentId && b.badgeId === award.badgeId
      );
      if (!exists) {
        store.earnedBadges!.push(award);
        inserted.push(award);
      }
    }

    if (inserted.length > 0) {
      db.save();
    }
    return inserted;
  }

  saveMasterySnapshot(snapshot: StudentMasterySnapshot): void {
    const store = this.ensureCollections();
    const idx = store.masterySnapshots!.findIndex((s) => s.studentId === snapshot.studentId);
    if (idx >= 0) {
      store.masterySnapshots![idx] = snapshot;
    } else {
      store.masterySnapshots!.push(snapshot);
    }
    db.save();
  }

  getMasterySnapshot(studentId: string): StudentMasterySnapshot | undefined {
    const store = this.ensureCollections();
    return store.masterySnapshots!.find((s) => s.studentId === studentId);
  }

  canTeacherAccessStudent(teacherUserId: string, targetStudentId: string): boolean {
    const target = this.getStudentById(targetStudentId);
    if (!target || target.role !== "student") return false;
    return canAccessStudent({ userId: teacherUserId, role: "teacher" }, targetStudentId);
  }
}

export const defaultMasteryRepository = new AppDatabaseMasteryRepository();
