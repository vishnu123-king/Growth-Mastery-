import crypto from "node:crypto";
import { db } from "../db";
import type {
  StudyGoal,
  StudyReminder,
  StudySession,
  StudyTask,
} from "./planner.types";

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString("hex")}`;
}

export class PlannerRepository {
  private ensureArrays() {
    if (!Array.isArray(db.data.studyTasks)) db.data.studyTasks = [];
    if (!Array.isArray(db.data.studyGoals)) db.data.studyGoals = [];
    if (!Array.isArray(db.data.studySessions)) db.data.studySessions = [];
    if (!Array.isArray(db.data.studyReminders)) db.data.studyReminders = [];
  }

  // ---- TASKS ----

  listTasksForStudent(studentId: string): StudyTask[] {
    this.ensureArrays();
    return db.data.studyTasks!.filter((t) => t.studentId === studentId);
  }

  getTaskById(taskId: string): StudyTask | undefined {
    this.ensureArrays();
    return db.data.studyTasks!.find((t) => t.id === taskId);
  }

  createTask(task: Omit<StudyTask, "id" | "createdAt" | "updatedAt">): StudyTask {
    this.ensureArrays();
    const now = new Date().toISOString();
    const record: StudyTask = {
      ...task,
      id: makeId("task"),
      createdAt: now,
      updatedAt: now,
    };
    db.data.studyTasks!.push(record);
    db.save();
    return record;
  }

  updateTask(taskId: string, updater: (existing: StudyTask) => StudyTask): StudyTask | undefined {
    this.ensureArrays();
    const idx = db.data.studyTasks!.findIndex((t) => t.id === taskId);
    if (idx === -1) return undefined;
    const updated = {
      ...updater(db.data.studyTasks![idx]),
      updatedAt: new Date().toISOString(),
    };
    db.data.studyTasks![idx] = updated;
    db.save();
    return updated;
  }

  deleteTask(taskId: string): boolean {
    this.ensureArrays();
    const before = db.data.studyTasks!.length;
    db.data.studyTasks = db.data.studyTasks!.filter((t) => t.id !== taskId);
    if (db.data.studyTasks.length !== before) {
      db.save();
      return true;
    }
    return false;
  }

  clearTasksForDate(studentId: string, date: string, includeTeacherRecommended: boolean): number {
    this.ensureArrays();
    const before = db.data.studyTasks!.length;
    db.data.studyTasks = db.data.studyTasks!.filter((t) => {
      if (t.studentId !== studentId || t.scheduledDate !== date) return true;
      if (!includeTeacherRecommended && t.sourceType === "teacher_recommended") return true;
      return false;
    });
    const removed = before - db.data.studyTasks.length;
    if (removed > 0) db.save();
    return removed;
  }

  // ---- GOALS ----

  listGoalsForStudent(studentId: string): StudyGoal[] {
    this.ensureArrays();
    return db.data.studyGoals!.filter((g) => g.studentId === studentId);
  }

  getGoalById(goalId: string): StudyGoal | undefined {
    this.ensureArrays();
    return db.data.studyGoals!.find((g) => g.id === goalId);
  }

  createGoal(goal: Omit<StudyGoal, "id" | "createdAt" | "updatedAt">): StudyGoal {
    this.ensureArrays();
    const now = new Date().toISOString();
    const record: StudyGoal = {
      ...goal,
      id: makeId("goal"),
      createdAt: now,
      updatedAt: now,
    };
    db.data.studyGoals!.push(record);
    db.save();
    return record;
  }

  updateGoal(goalId: string, updater: (existing: StudyGoal) => StudyGoal): StudyGoal | undefined {
    this.ensureArrays();
    const idx = db.data.studyGoals!.findIndex((g) => g.id === goalId);
    if (idx === -1) return undefined;
    const updated = {
      ...updater(db.data.studyGoals![idx]),
      updatedAt: new Date().toISOString(),
    };
    db.data.studyGoals![idx] = updated;
    db.save();
    return updated;
  }

  deleteGoal(goalId: string): boolean {
    this.ensureArrays();
    const before = db.data.studyGoals!.length;
    db.data.studyGoals = db.data.studyGoals!.filter((g) => g.id !== goalId);
    if (db.data.studyGoals.length !== before) {
      db.save();
      return true;
    }
    return false;
  }

  // ---- STUDY SESSIONS ----

  listSessionsForStudent(studentId: string): StudySession[] {
    this.ensureArrays();
    return db.data.studySessions!
      .filter((s) => s.studentId === studentId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  createSession(session: Omit<StudySession, "id" | "createdAt">): StudySession {
    this.ensureArrays();
    const record: StudySession = {
      ...session,
      id: makeId("sess"),
      createdAt: new Date().toISOString(),
    };
    db.data.studySessions!.push(record);
    db.save();
    return record;
  }

  // ---- REMINDERS ----

  listRemindersForStudent(studentId: string): StudyReminder[] {
    this.ensureArrays();
    return db.data.studyReminders!.filter((r) => r.studentId === studentId);
  }

  upsertReminder(candidate: Omit<StudyReminder, "id" | "createdAt" | "read" | "dismissed">): StudyReminder {
    this.ensureArrays();
    const existing = db.data.studyReminders!.find(
      (r) => r.studentId === candidate.studentId && r.reminderKey === candidate.reminderKey
    );
    if (existing) {
      existing.title = candidate.title;
      existing.message = candidate.message;
      existing.dueDate = candidate.dueDate;
      existing.severity = candidate.severity;
      return existing;
    }
    const created: StudyReminder = {
      ...candidate,
      id: makeId("rem"),
      read: false,
      dismissed: false,
      createdAt: new Date().toISOString(),
    };
    db.data.studyReminders!.push(created);
    return created;
  }

  dismissReminder(studentId: string, reminderId: string): StudyReminder | undefined {
    this.ensureArrays();
    const found = db.data.studyReminders!.find(
      (r) => r.id === reminderId && r.studentId === studentId
    );
    if (!found) return undefined;
    found.dismissed = true;
    found.read = true;
    db.save();
    return found;
  }

  markAllRemindersRead(studentId: string): number {
    this.ensureArrays();
    let count = 0;
    for (const r of db.data.studyReminders!) {
      if (r.studentId === studentId && !r.read) {
        r.read = true;
        count += 1;
      }
    }
    if (count > 0) db.save();
    return count;
  }

  flush() {
    db.save();
  }
}

export const defaultPlannerRepository = new PlannerRepository();
