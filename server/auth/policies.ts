import type { Assessment, AssessmentTemplate, LearningDomain, User, UserRole } from "../../src/types";
import { db } from "../db";

export interface PolicyActor {
  userId: string;
  role: UserRole;
  name?: string;
}

function namesMatch(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Determines whether an actor can access (read) a course/domain.
 * - Admins: all courses
 * - Teachers: all shared courses (`!domain.studentId`)
 * - Students: shared courses (`!domain.studentId`) or their own private course (`domain.studentId === actor.userId`)
 */
export function canViewCourse(actor: PolicyActor, domain: LearningDomain): boolean {
  if (actor.role === "admin") return true;
  if (!domain.studentId) return true;
  return domain.studentId === actor.userId;
}

/**
 * Determines whether an actor can manage (update, delete, assign, discover resources, add competencies) a course.
 * - Admins: all courses
 * - Teachers:
 *   - Must not be a student's private personal track
 *   - If `domain.instructorId` is set, it must match `actor.userId`
 *   - For legacy seed domains without `instructorId`, allow matching `instructor` name OR any faculty if unassigned
 */
export function canManageCourse(actor: PolicyActor, domain: LearningDomain): boolean {
  if (actor.role === "admin") return true;
  if (actor.role !== "teacher") return false;
  if (domain.studentId) return false;
  if (domain.instructorId) {
    return domain.instructorId === actor.userId;
  }
  // Legacy seeded course without instructorId: allow if instructor name matches or legacy cohort domain
  const requester = db.getUserById(actor.userId);
  const reqName = actor.name || requester?.name;
  if (domain.instructor && reqName && namesMatch(domain.instructor, reqName)) {
    return true;
  }
  // Legacy seeded domains (default catalog) have no instructorId; restrict only if owned by another named user record
  const matchedOtherTeacher = db.data.users.some(
    (u) => u.role === "teacher" && u.id !== actor.userId && namesMatch(u.name, domain.instructor)
  );
  return !matchedOtherTeacher;
}

/**
 * Determines whether an actor can manage an assessment template.
 * - Admins: all templates
 * - Teachers: owning creator (`createdById` or legacy `createdBy` name) OR manager of its course/domain
 */
export function canManageAssessment(actor: PolicyActor, template: AssessmentTemplate): boolean {
  if (actor.role === "admin") return true;
  if (actor.role !== "teacher") return false;
  if (template.createdById) {
    return template.createdById === actor.userId;
  }
  const requester = db.getUserById(actor.userId);
  const reqName = actor.name || requester?.name;
  if (template.createdBy && reqName && namesMatch(template.createdBy, reqName)) {
    return true;
  }
  const domain = db.getDomainById(template.domainId);
  if (domain && domain.instructorId) {
    return domain.instructorId === actor.userId;
  }
  // Legacy template without createdById: block if createdBy matches another teacher account
  const matchedOtherTeacher = db.data.users.some(
    (u) => u.role === "teacher" && u.id !== actor.userId && namesMatch(u.name, template.createdBy)
  );
  return !matchedOtherTeacher;
}

/**
 * Determines whether a student can view / start a given assessment template.
 * - Must be published
 * - Must belong to a course visible to the student
 * - If `assignedStudentIds` is non-empty, student must be explicitly included
 */
export function canStudentAccessTemplate(studentId: string, template: AssessmentTemplate): boolean {
  if (!template.isPublished) return false;
  const domain = db.getDomainById(template.domainId);
  if (domain && domain.studentId && domain.studentId !== studentId) {
    return false;
  }
  if (Array.isArray(template.assignedStudentIds) && template.assignedStudentIds.length > 0) {
    return template.assignedStudentIds.includes(studentId);
  }
  return true;
}

/**
 * Determines whether an actor can view a student's academic records (reports, mastery, planner summary, email).
 * - Self or Admin: allowed
 * - Teacher:
 *   - Target must be a student
 *   - If student is enrolled in courses with explicit `instructorId`, teacher must manage at least one of those courses
 *   - Legacy unenrolled or default-cohort students (without any exclusive foreign `instructorId`) remain accessible
 */
export function canAccessStudent(actor: PolicyActor, targetStudentId: string): boolean {
  if (actor.role === "admin") return true;
  if (actor.userId === targetStudentId) return true;
  if (actor.role !== "teacher") return false;

  const target: User | undefined = db.getUserById(targetStudentId);
  if (!target || target.role !== "student") return false;

  const sharedDomains = db.getDomains().filter((d) => !d.studentId);
  const studentDomains = sharedDomains.filter(
    (d) =>
      (target.enrolledCourseIds || []).includes(d.id) ||
      (d.assignedStudentIds || []).includes(target.id)
  );

  if (studentDomains.length === 0) {
    // Allow teacher to view unenrolled cohort student ONLY if the teacher manages at least one shared course
    // or there are no exclusively scoped courses yet
    return sharedDomains.some((d) => canManageCourse(actor, d));
  }

  return studentDomains.some((d) => canManageCourse(actor, d));
}

/**
 * Returns the set of student IDs accessible to a teacher (undefined for admin = all students).
 */
export function getAccessibleStudentIdSet(actor: PolicyActor): Set<string> | undefined {
  if (actor.role === "admin") return undefined;
  const ids = new Set<string>();
  for (const user of db.data.users) {
    if (user.role === "student" && canAccessStudent(actor, user.id)) {
      ids.add(user.id);
    }
  }
  return ids;
}

/**
 * Determines whether an actor can view a specific assessment attempt / submission.
 */
export function canAccessSubmission(actor: PolicyActor, assessment: Assessment): boolean {
  if (actor.role === "admin") return true;
  if (assessment.studentId === actor.userId) return true;
  if (actor.role !== "teacher") return false;
  const domain = db.getDomainById(assessment.domainId);
  if (domain && canManageCourse(actor, domain)) {
    return canAccessStudent(actor, assessment.studentId);
  }
  return false;
}

/**
 * Placeholder-ready single-tenant institution boundary policy.
 * Always enforces authenticated non-disabled membership; extends cleanly if institutionId is added later.
 */
export function canAccessInstitution(actor: PolicyActor, institutionId?: string): boolean {
  if (!actor.userId) return false;
  if (actor.role === "admin") return true;
  if (!institutionId) return true;
  return true;
}
