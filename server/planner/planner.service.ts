import { canManageAssessment, canManageCourse } from "../auth/policies";
import { db } from "../db";
import { masteryService } from "../mastery/mastery.service";
import { defaultPlannerRepository, type PlannerRepository } from "./planner.repository";
import {
  addDaysIso,
  buildLearningHeatmap,
  collectActiveStudyDates,
  computeGoalStatus,
  computeStreaksFromActiveDates,
  DAILY_OVERLOAD_MINUTES_LIMIT,
  DAILY_OVERLOAD_TASK_LIMIT,
  detectTaskWarnings,
  diffDaysIso,
  generateDeterministicStudyPlan,
  generateRuleBasedRecommendations,
  getTodayIso,
  getWeekStartSundayIso,
  isTaskOverdue,
  isValidIsoDate,
  isValidTimeString,
  toMinutes,
  type PlanCandidateTopic,
} from "./planner.rules";
import {
  PlannerAccessError,
  PlannerValidationError,
  type CreateStudyGoalInput,
  type CreateStudyTaskInput,
  type LogStudySessionInput,
  type StudyAnalyticsDailyPoint,
  type StudyAnalyticsSummary,
  type StudyConflictWarning,
  type StudyDashboardSummary,
  type StudyDaySummary,
  type StudyDeadlineItem,
  type StudyGoal,
  type StudyReminder,
  type StudySession,
  type StudySessionStatus,
  type StudyTask,
  type StudyTaskPriority,
  type StudyTaskStatus,
  type SuggestedPlanTask,
  type TeacherClassStudyOverview,
  type TeacherSafeStudyTask,
  type TeacherStudentStudySummary,
  type UpdateStudyGoalInput,
  type UpdateStudyTaskInput,
} from "./planner.types";

const VALID_PRIORITIES = new Set<StudyTaskPriority>(["Low", "Medium", "High"]);
const VALID_STATUSES = new Set<StudyTaskStatus>(["Not Started", "In Progress", "Completed"]);
const VALID_SESSION_STATUSES = new Set<StudySessionStatus>(["completed", "partial", "stopped"]);

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, maxLen);
}

function toTeacherSafeTask(task: StudyTask): TeacherSafeStudyTask {
  const { notes: _omitted, ...safe } = task;
  return safe;
}

export class PlannerService {
  constructor(private readonly repository: PlannerRepository = defaultPlannerRepository) {}

  private resolveCourseName(courseId?: string): string | undefined {
    if (!courseId) return undefined;
    return db.data.domains.find((d) => d.id === courseId)?.name;
  }

  private resolveCompetencyName(competencyId?: string): string | undefined {
    if (!competencyId) return undefined;
    return db.data.competencies.find((c) => c.id === competencyId)?.name;
  }

  private getCompletedAssessmentDatesForStudent(studentId: string): string[] {
    const dates: string[] = [];
    for (const a of db.data.assessments || []) {
      if (a.studentId === studentId && a.status === "completed") {
        const ts = a.submittedAt || a.startedAt;
        if (ts) dates.push(ts.slice(0, 10));
      }
    }
    return dates;
  }

  private getDomainsVisibleToStudent(studentId: string) {
    const user = db.getUserById(studentId);
    const enrolledIds = new Set(user?.enrolledCourseIds || []);
    return (db.data.domains || []).filter(
      (d) =>
        d.studentId === studentId ||
        d.appliedToAll ||
        enrolledIds.has(d.id) ||
        (Array.isArray(d.assignedStudentIds) && d.assignedStudentIds.includes(studentId))
    );
  }

  private getTemplatesVisibleToStudent(studentId: string) {
    const visibleDomainIds = new Set(this.getDomainsVisibleToStudent(studentId).map((d) => d.id));
    return (db.data.assessmentTemplates || []).filter((tmpl) => {
      if (!tmpl.isPublished) return false;
      if (Array.isArray(tmpl.assignedStudentIds) && tmpl.assignedStudentIds.length > 0) {
        return tmpl.assignedStudentIds.includes(studentId);
      }
      return visibleDomainIds.has(tmpl.domainId);
    });
  }

  private normalizeTaskTimeAndDuration(input: {
    startTime?: string | null;
    endTime?: string | null;
    estimatedDuration?: number;
  }): { startTime?: string; endTime?: string; estimatedDuration: number } {
    const startTime =
      input.startTime && typeof input.startTime === "string" && input.startTime.trim() !== ""
        ? input.startTime.trim()
        : undefined;
    const endTime =
      input.endTime && typeof input.endTime === "string" && input.endTime.trim() !== ""
        ? input.endTime.trim()
        : undefined;

    if (startTime && !isValidTimeString(startTime)) {
      throw new PlannerValidationError("Start time must be in HH:MM format.");
    }
    if (endTime && !isValidTimeString(endTime)) {
      throw new PlannerValidationError("End time must be in HH:MM format.");
    }
    if ((startTime && !endTime) || (!startTime && endTime)) {
      throw new PlannerValidationError("Please provide both start time and end time, or leave both blank.");
    }
    if (startTime && endTime && toMinutes(endTime) <= toMinutes(startTime)) {
      throw new PlannerValidationError("End time must be later than start time.");
    }

    let estimatedDuration = Number(input.estimatedDuration);
    if (!Number.isFinite(estimatedDuration) || estimatedDuration <= 0) {
      if (startTime && endTime) {
        estimatedDuration = toMinutes(endTime) - toMinutes(startTime);
      } else {
        throw new PlannerValidationError("Estimated duration must be a positive number of minutes.");
      }
    }
    estimatedDuration = Math.round(estimatedDuration);
    if (estimatedDuration < 5 || estimatedDuration > 600) {
      throw new PlannerValidationError("Estimated duration must be between 5 and 600 minutes.");
    }

    return { startTime, endTime, estimatedDuration };
  }

  private hydrateGoal(goal: StudyGoal, todayIso: string): StudyGoal {
    return {
      ...goal,
      status: computeGoalStatus(goal, todayIso),
    };
  }

  // ==================== TASKS ====================

  listTasks(studentId: string, filters: { date?: string; from?: string; to?: string; status?: string } = {}): StudyTask[] {
    let tasks = this.repository.listTasksForStudent(studentId);
    if (filters.date && isValidIsoDate(filters.date)) {
      tasks = tasks.filter((t) => t.scheduledDate === filters.date);
    }
    if (filters.from && isValidIsoDate(filters.from)) {
      tasks = tasks.filter((t) => t.scheduledDate >= filters.from!);
    }
    if (filters.to && isValidIsoDate(filters.to)) {
      tasks = tasks.filter((t) => t.scheduledDate <= filters.to!);
    }
    if (filters.status && VALID_STATUSES.has(filters.status as StudyTaskStatus)) {
      tasks = tasks.filter((t) => t.status === filters.status);
    }
    return tasks.sort((a, b) => {
      if (a.scheduledDate !== b.scheduledDate) return a.scheduledDate.localeCompare(b.scheduledDate);
      const aTime = a.startTime || "99:99";
      const bTime = b.startTime || "99:99";
      if (aTime !== bTime) return aTime.localeCompare(bTime);
      return a.createdAt.localeCompare(b.createdAt);
    });
  }

  createTask(
    studentId: string,
    input: CreateStudyTaskInput,
    source: { sourceType?: "personal" | "teacher_recommended"; assignedById?: string; assignedByName?: string } = {}
  ): { task: StudyTask; warnings: StudyConflictWarning[] } {
    const title = cleanText(input?.title, 160);
    if (!title) {
      throw new PlannerValidationError("Task title is required.");
    }
    const scheduledDate = typeof input?.scheduledDate === "string" ? input.scheduledDate.trim() : "";
    if (!isValidIsoDate(scheduledDate)) {
      throw new PlannerValidationError("Please provide a valid scheduled date (YYYY-MM-DD).");
    }

    const { startTime, endTime, estimatedDuration } = this.normalizeTaskTimeAndDuration({
      startTime: input.startTime,
      endTime: input.endTime,
      estimatedDuration: input.estimatedDuration,
    });

    const priority: StudyTaskPriority =
      input.priority && VALID_PRIORITIES.has(input.priority) ? input.priority : "Medium";
    const status: StudyTaskStatus =
      input.status && VALID_STATUSES.has(input.status) ? input.status : "Not Started";

    const rawCourseId = cleanText(input.courseId, 100) || undefined;
    const rawCompetencyId = cleanText(input.competencyId, 100) || undefined;
    const visibleDomainIds = new Set(this.getDomainsVisibleToStudent(studentId).map((d) => d.id));
    const courseId =
      rawCourseId && visibleDomainIds.has(rawCourseId) ? rawCourseId : undefined;
    const competencyId = rawCompetencyId;
    const existingTasks = this.repository.listTasksForStudent(studentId);

    const warnings = detectTaskWarnings({
      candidate: {
        scheduledDate,
        startTime,
        endTime,
        estimatedDuration,
        status,
      },
      existingTasks,
    });

    const task = this.repository.createTask({
      studentId,
      title,
      description: cleanText(input.description, 1000),
      courseId,
      courseName: this.resolveCourseName(courseId),
      competencyId,
      competencyName: this.resolveCompetencyName(competencyId),
      scheduledDate,
      startTime,
      endTime,
      estimatedDuration,
      priority,
      status,
      notes: source.sourceType === "teacher_recommended" ? undefined : cleanText(input.notes, 2000) || undefined,
      sourceType: source.sourceType || "personal",
      assignedById: source.assignedById,
      assignedByName: source.assignedByName,
      completedAt: status === "Completed" ? new Date().toISOString() : undefined,
    });

    return { task, warnings };
  }

  updateTask(
    studentId: string,
    taskId: string,
    input: UpdateStudyTaskInput
  ): { task: StudyTask; warnings: StudyConflictWarning[] } {
    const existing = this.repository.getTaskById(taskId);
    if (!existing) {
      throw new PlannerValidationError("Study task not found.", 404);
    }
    if (existing.studentId !== studentId) {
      throw new PlannerAccessError("You do not have permission to edit this study task.");
    }

    const title = input.title !== undefined ? cleanText(input.title, 160) : existing.title;
    if (!title) {
      throw new PlannerValidationError("Task title cannot be empty.");
    }

    const scheduledDate =
      input.scheduledDate !== undefined ? String(input.scheduledDate).trim() : existing.scheduledDate;
    if (!isValidIsoDate(scheduledDate)) {
      throw new PlannerValidationError("Please provide a valid scheduled date (YYYY-MM-DD).");
    }

    const nextStart = input.startTime === null ? undefined : input.startTime ?? existing.startTime;
    const nextEnd = input.endTime === null ? undefined : input.endTime ?? existing.endTime;
    const { startTime, endTime, estimatedDuration } = this.normalizeTaskTimeAndDuration({
      startTime: nextStart,
      endTime: nextEnd,
      estimatedDuration:
        input.estimatedDuration !== undefined ? input.estimatedDuration : existing.estimatedDuration,
    });

    const priority: StudyTaskPriority =
      input.priority !== undefined
        ? VALID_PRIORITIES.has(input.priority)
          ? input.priority
          : (() => {
              throw new PlannerValidationError("Priority must be Low, Medium, or High.");
            })()
        : existing.priority;

    const status: StudyTaskStatus =
      input.status !== undefined
        ? VALID_STATUSES.has(input.status)
          ? input.status
          : (() => {
              throw new PlannerValidationError("Status must be Not Started, In Progress, or Completed.");
            })()
        : existing.status;

    const rawCourseId =
      input.courseId === null
        ? undefined
        : input.courseId !== undefined
        ? cleanText(input.courseId, 100) || undefined
        : existing.courseId;
    const visibleDomainIds = new Set(this.getDomainsVisibleToStudent(studentId).map((d) => d.id));
    const courseId =
      rawCourseId && (rawCourseId === existing.courseId || visibleDomainIds.has(rawCourseId))
        ? rawCourseId
        : undefined;
    const competencyId =
      input.competencyId === null
        ? undefined
        : input.competencyId !== undefined
          ? cleanText(input.competencyId, 100) || undefined
          : existing.competencyId;

    const allTasks = this.repository.listTasksForStudent(studentId);
    const warnings = detectTaskWarnings({
      candidate: {
        id: existing.id,
        scheduledDate,
        startTime,
        endTime,
        estimatedDuration,
        status,
      },
      existingTasks: allTasks,
    });

    const updated = this.repository.updateTask(taskId, (cur) => ({
      ...cur,
      title,
      description: input.description !== undefined ? cleanText(input.description, 1000) : cur.description,
      courseId,
      courseName: this.resolveCourseName(courseId),
      competencyId,
      competencyName: this.resolveCompetencyName(competencyId),
      scheduledDate,
      startTime,
      endTime,
      estimatedDuration,
      priority,
      status,
      notes: input.notes !== undefined ? cleanText(input.notes, 2000) || undefined : cur.notes,
      completedAt:
        status === "Completed"
          ? cur.completedAt || new Date().toISOString()
          : undefined,
    }))!;

    return { task: updated, warnings };
  }

  toggleTaskComplete(studentId: string, taskId: string, completed?: boolean): StudyTask {
    const existing = this.repository.getTaskById(taskId);
    if (!existing) {
      throw new PlannerValidationError("Study task not found.", 404);
    }
    if (existing.studentId !== studentId) {
      throw new PlannerAccessError("You do not have permission to update this study task.");
    }
    const nextCompleted = completed !== undefined ? Boolean(completed) : existing.status !== "Completed";
    return this.repository.updateTask(taskId, (cur) => ({
      ...cur,
      status: nextCompleted ? "Completed" : "Not Started",
      completedAt: nextCompleted ? new Date().toISOString() : undefined,
    }))!;
  }

  deleteTask(studentId: string, taskId: string): void {
    const existing = this.repository.getTaskById(taskId);
    if (!existing) {
      throw new PlannerValidationError("Study task not found.", 404);
    }
    if (existing.studentId !== studentId) {
      throw new PlannerAccessError("You do not have permission to delete this study task.");
    }
    this.repository.deleteTask(taskId);
  }

  clearTasksForDate(studentId: string, date: string, includeTeacherRecommended = false): number {
    if (!isValidIsoDate(date)) {
      throw new PlannerValidationError("Please provide a valid date (YYYY-MM-DD).");
    }
    return this.repository.clearTasksForDate(studentId, date, includeTeacherRecommended);
  }

  // ==================== GOALS ====================

  listGoals(studentId: string, now: Date = new Date()): StudyGoal[] {
    const todayIso = getTodayIso(now);
    return this.repository
      .listGoalsForStudent(studentId)
      .map((g) => this.hydrateGoal(g, todayIso))
      .sort((a, b) => a.targetDate.localeCompare(b.targetDate));
  }

  createGoal(studentId: string, input: CreateStudyGoalInput, now: Date = new Date()): StudyGoal {
    const title = cleanText(input?.title, 160);
    if (!title) throw new PlannerValidationError("Goal title is required.");
    const unit = cleanText(input?.unit, 40) || "sessions";
    const targetValue = Number(input?.targetValue);
    if (!Number.isFinite(targetValue) || targetValue <= 0) {
      throw new PlannerValidationError("Target value must be greater than zero.");
    }
    const currentValue = Math.max(0, Number(input?.currentValue ?? 0));
    if (!Number.isFinite(currentValue)) {
      throw new PlannerValidationError("Current progress must be a valid number.");
    }
    const startDate = isValidIsoDate(input?.startDate) ? input.startDate : getTodayIso(now);
    const targetDate = typeof input?.targetDate === "string" ? input.targetDate.trim() : "";
    if (!isValidIsoDate(targetDate)) {
      throw new PlannerValidationError("Please provide a valid target date (YYYY-MM-DD).");
    }
    if (targetDate < startDate) {
      throw new PlannerValidationError("Target date cannot be earlier than start date.");
    }

    const todayIso = getTodayIso(now);
    const status = computeGoalStatus({ currentValue, targetValue, targetDate }, todayIso);
    return this.repository.createGoal({
      studentId,
      title,
      description: cleanText(input?.description, 800),
      targetValue,
      currentValue,
      unit,
      startDate,
      targetDate,
      status,
    });
  }

  updateGoal(studentId: string, goalId: string, input: UpdateStudyGoalInput, now: Date = new Date()): StudyGoal {
    const existing = this.repository.getGoalById(goalId);
    if (!existing) throw new PlannerValidationError("Study goal not found.", 404);
    if (existing.studentId !== studentId) {
      throw new PlannerAccessError("You do not have permission to edit this study goal.");
    }

    const title = input.title !== undefined ? cleanText(input.title, 160) : existing.title;
    if (!title) throw new PlannerValidationError("Goal title cannot be empty.");

    const targetValue = input.targetValue !== undefined ? Number(input.targetValue) : existing.targetValue;
    if (!Number.isFinite(targetValue) || targetValue <= 0) {
      throw new PlannerValidationError("Target value must be greater than zero.");
    }

    const currentValue =
      input.currentValue !== undefined ? Math.max(0, Number(input.currentValue)) : existing.currentValue;
    if (!Number.isFinite(currentValue)) {
      throw new PlannerValidationError("Current progress must be a valid number.");
    }

    const startDate = input.startDate !== undefined ? String(input.startDate).trim() : existing.startDate;
    const targetDate = input.targetDate !== undefined ? String(input.targetDate).trim() : existing.targetDate;
    if (!isValidIsoDate(startDate) || !isValidIsoDate(targetDate)) {
      throw new PlannerValidationError("Start and target dates must be valid YYYY-MM-DD dates.");
    }
    if (targetDate < startDate) {
      throw new PlannerValidationError("Target date cannot be earlier than start date.");
    }

    const todayIso = getTodayIso(now);
    const computedStatus = computeGoalStatus({ currentValue, targetValue, targetDate }, todayIso);

    return this.repository.updateGoal(goalId, (cur) => ({
      ...cur,
      title,
      description: input.description !== undefined ? cleanText(input.description, 800) : cur.description,
      unit: input.unit !== undefined ? cleanText(input.unit, 40) || cur.unit : cur.unit,
      targetValue,
      currentValue,
      startDate,
      targetDate,
      status: computedStatus,
    }))!;
  }

  deleteGoal(studentId: string, goalId: string): void {
    const existing = this.repository.getGoalById(goalId);
    if (!existing) throw new PlannerValidationError("Study goal not found.", 404);
    if (existing.studentId !== studentId) {
      throw new PlannerAccessError("You do not have permission to delete this study goal.");
    }
    this.repository.deleteGoal(goalId);
  }

  // ==================== STUDY SESSIONS ====================

  listSessions(studentId: string, limit = 50): StudySession[] {
    return this.repository.listSessionsForStudent(studentId).slice(0, Math.max(1, Math.min(200, limit)));
  }

  logSession(studentId: string, input: LogStudySessionInput): { session: StudySession; updatedTask?: StudyTask } {
    const startMs = Date.parse(input?.startedAt || "");
    const endMs = Date.parse(input?.endedAt || "");
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      throw new PlannerValidationError("Valid start and end timestamps are required.");
    }
    if (endMs < startMs) {
      throw new PlannerValidationError("Session end time cannot be earlier than start time.");
    }

    const rawDuration = input.actualDuration !== undefined
      ? Number(input.actualDuration)
      : Math.max(1, Math.round((endMs - startMs) / 60_000));
    if (!Number.isFinite(rawDuration) || rawDuration <= 0 || rawDuration > 720) {
      throw new PlannerValidationError("Session duration must be between 1 and 720 minutes.");
    }
    const actualDuration = Math.round(rawDuration);

    const completionStatus: StudySessionStatus = VALID_SESSION_STATUSES.has(input.completionStatus)
      ? input.completionStatus
      : "completed";

    let task: StudyTask | undefined;
    if (input.taskId) {
      task = this.repository.getTaskById(input.taskId);
      if (!task) throw new PlannerValidationError("Linked study task not found.", 404);
      if (task.studentId !== studentId) {
        throw new PlannerAccessError("You do not have permission to log a session for this task.");
      }
    }

    const startedAt = new Date(startMs).toISOString();
    const endedAt = new Date(endMs).toISOString();
    const sessionDate = startedAt.slice(0, 10);

    const session = this.repository.createSession({
      studentId,
      taskId: task?.id,
      taskTitle: task?.title,
      courseId: task?.courseId || cleanText(input.courseId, 100) || undefined,
      competencyId: task?.competencyId || cleanText(input.competencyId, 100) || undefined,
      startedAt,
      endedAt,
      sessionDate,
      actualDuration,
      completionStatus,
    });

    let updatedTask: StudyTask | undefined;
    if (task) {
      if (input.markTaskCompleted || completionStatus === "completed") {
        updatedTask = this.repository.updateTask(task.id, (cur) => ({
          ...cur,
          status: "Completed",
          completedAt: cur.completedAt || endedAt,
        }));
      } else if (task.status === "Not Started") {
        updatedTask = this.repository.updateTask(task.id, (cur) => ({
          ...cur,
          status: "In Progress",
        }));
      }
    }

    return { session, updatedTask };
  }

  // ==================== DEADLINES (REUSES EXISTING MODELS) ====================

  getUpcomingDeadlines(studentId: string, now: Date = new Date()): StudyDeadlineItem[] {
    const todayIso = getTodayIso(now);
    const items: StudyDeadlineItem[] = [];

    // 1. Existing Course deadlines
    for (const domain of this.getDomainsVisibleToStudent(studentId)) {
      if (!domain.deadline || !isValidIsoDate(domain.deadline.slice(0, 10))) continue;
      const dueDate = domain.deadline.slice(0, 10);
      const daysRemaining = diffDaysIso(todayIso, dueDate);
      items.push({
        id: `dl-course-${domain.id}`,
        source: "course",
        title: domain.name,
        subtitle: "Course deadline",
        dueDate,
        daysRemaining,
        overdue: daysRemaining < 0,
        priority: daysRemaining <= 3 ? "High" : daysRemaining <= 10 ? "Medium" : "Low",
        courseId: domain.id,
        completed: domain.status === "archived",
      });
    }

    // 2. Existing Published AssessmentTemplate deadlines
    for (const tmpl of this.getTemplatesVisibleToStudent(studentId)) {
      if (!tmpl.deadline || !isValidIsoDate(tmpl.deadline.slice(0, 10))) continue;
      const dueDate = tmpl.deadline.slice(0, 10);
      const daysRemaining = diffDaysIso(todayIso, dueDate);
      const completed = (db.data.assessments || []).some(
        (a) => a.studentId === studentId && a.templateId === tmpl.id && a.status === "completed"
      );
      items.push({
        id: `dl-tmpl-${tmpl.id}`,
        source: "assessment_template",
        title: tmpl.title,
        subtitle: `${this.resolveCourseName(tmpl.domainId) || "Course"} · Scheduled exam`,
        dueDate,
        daysRemaining,
        overdue: !completed && daysRemaining < 0,
        priority: !completed && daysRemaining <= 5 ? "High" : "Medium",
        courseId: tmpl.domainId,
        completed,
      });
    }

    // 3. Active in-progress assessments with deadline
    for (const a of db.data.assessments || []) {
      if (a.studentId !== studentId || a.status === "completed" || !a.deadline) continue;
      const dueDate = a.deadline.slice(0, 10);
      if (!isValidIsoDate(dueDate)) continue;
      const daysRemaining = diffDaysIso(todayIso, dueDate);
      items.push({
        id: `dl-assess-${a.id}`,
        source: "active_assessment",
        title: a.title || `${this.resolveCourseName(a.domainId) || "Diagnostic"} Assessment`,
        subtitle: "In-progress assessment",
        dueDate,
        daysRemaining,
        overdue: daysRemaining < 0,
        priority: "High",
        courseId: a.domainId,
        completed: false,
      });
    }

    // 4. Incomplete Study Goals
    for (const g of this.listGoals(studentId, now)) {
      if (g.status === "completed") continue;
      const daysRemaining = diffDaysIso(todayIso, g.targetDate);
      items.push({
        id: `dl-goal-${g.id}`,
        source: "study_goal",
        title: g.title,
        subtitle: `Study goal · ${g.currentValue}/${g.targetValue} ${g.unit}`,
        dueDate: g.targetDate,
        daysRemaining,
        overdue: daysRemaining < 0,
        priority: daysRemaining <= 2 ? "High" : "Medium",
        completed: false,
      });
    }

    // 5. High priority pending personal study tasks (next 14 days or overdue)
    for (const t of this.repository.listTasksForStudent(studentId)) {
      if (t.status === "Completed") continue;
      const daysRemaining = diffDaysIso(todayIso, t.scheduledDate);
      if (t.priority === "High" || daysRemaining < 0 || daysRemaining <= 3) {
        items.push({
          id: `dl-task-${t.id}`,
          source: "study_task",
          title: t.title,
          subtitle: t.courseName ? `${t.courseName} · Study task` : "Study task",
          dueDate: t.scheduledDate,
          daysRemaining,
          overdue: daysRemaining < 0,
          priority: t.priority,
          courseId: t.courseId,
          completed: false,
        });
      }
    }

    return items.sort((a, b) => {
      if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? 1 : -1;
      return a.dueDate.localeCompare(b.dueDate);
    });
  }

  // ==================== DAILY & CALENDAR VIEWS ====================

  private buildDaySummary(params: {
    date: string;
    tasks: StudyTask[];
    sessions: StudySession[];
    deadlineDates: Set<string>;
    todayIso: string;
  }): StudyDaySummary {
    const dayTasks = params.tasks.filter((t) => t.scheduledDate === params.date);
    const totalTasks = dayTasks.length;
    const completedTasks = dayTasks.filter((t) => t.status === "Completed").length;
    const pendingTasks = totalTasks - completedTasks;
    const overdueTasks = dayTasks.filter((t) => isTaskOverdue(t, params.todayIso)).length;
    const plannedMinutes = dayTasks.reduce((sum, t) => sum + (t.estimatedDuration || 0), 0);
    const daySessions = params.sessions.filter((s) => s.sessionDate === params.date);
    const actualMinutes = daySessions.reduce((sum, s) => sum + (s.actualDuration || 0), 0);
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    const activePending = dayTasks.filter((t) => t.status !== "Completed");
    const activePendingMinutes = activePending.reduce((sum, t) => sum + (t.estimatedDuration || 0), 0);
    const overloadWarning =
      activePending.length > DAILY_OVERLOAD_TASK_LIMIT ||
      activePendingMinutes > DAILY_OVERLOAD_MINUTES_LIMIT;

    return {
      date: params.date,
      totalTasks,
      completedTasks,
      pendingTasks,
      overdueTasks,
      plannedMinutes,
      actualMinutes,
      completionRate,
      sessionsCount: daySessions.length,
      hasDeadline: params.deadlineDates.has(params.date),
      overloadWarning,
    };
  }

  getDailyPlanner(studentId: string, date?: string, now: Date = new Date()) {
    const todayIso = getTodayIso(now);
    const selectedDate = date && isValidIsoDate(date) ? date : todayIso;
    const allTasks = this.repository.listTasksForStudent(studentId);
    const sessions = this.repository.listSessionsForStudent(studentId);
    const deadlines = this.getUpcomingDeadlines(studentId, now);
    const deadlineDates = new Set(deadlines.filter((d) => !d.completed).map((d) => d.dueDate));

    const tasks = this.listTasks(studentId, { date: selectedDate });
    const summary = this.buildDaySummary({
      date: selectedDate,
      tasks: allTasks,
      sessions,
      deadlineDates,
      todayIso,
    });
    const dayDeadlines = deadlines.filter((d) => d.dueDate === selectedDate);
    const daySessions = sessions.filter((s) => s.sessionDate === selectedDate);

    return {
      date: selectedDate,
      summary,
      tasks,
      deadlines: dayDeadlines,
      sessions: daySessions,
    };
  }

  getCalendarView(
    studentId: string,
    view: "month" | "week",
    anchorDate?: string,
    now: Date = new Date()
  ) {
    const todayIso = getTodayIso(now);
    const anchor = anchorDate && isValidIsoDate(anchorDate) ? anchorDate : todayIso;
    const allTasks = this.repository.listTasksForStudent(studentId);
    const sessions = this.repository.listSessionsForStudent(studentId);
    const deadlines = this.getUpcomingDeadlines(studentId, now);
    const deadlineDates = new Set(deadlines.filter((d) => !d.completed).map((d) => d.dueDate));

    let rangeStart: string;
    let rangeEnd: string;

    if (view === "week") {
      rangeStart = getWeekStartSundayIso(anchor);
      rangeEnd = addDaysIso(rangeStart, 6);
    } else {
      const [y, m] = anchor.split("-").map(Number);
      const firstOfMonth = `${y}-${String(m).padStart(2, "0")}-01`;
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const lastOfMonth = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
      rangeStart = getWeekStartSundayIso(firstOfMonth);
      const lastDow = new Date(Date.UTC(y, m - 1, lastDay)).getUTCDay();
      rangeEnd = addDaysIso(lastOfMonth, 6 - lastDow);
    }

    const days: StudyDaySummary[] = [];
    const totalDays = diffDaysIso(rangeStart, rangeEnd) + 1;
    for (let i = 0; i < totalDays; i += 1) {
      const d = addDaysIso(rangeStart, i);
      days.push(
        this.buildDaySummary({
          date: d,
          tasks: allTasks,
          sessions,
          deadlineDates,
          todayIso,
        })
      );
    }

    const tasksInRange = this.listTasks(studentId, { from: rangeStart, to: rangeEnd });
    return {
      view,
      anchorDate: anchor,
      rangeStart,
      rangeEnd,
      days,
      tasks: tasksInRange,
    };
  }

  // ==================== ANALYTICS & HEATMAP ====================

  getAnalytics(studentId: string, rangeDays = 365, now: Date = new Date()): StudyAnalyticsSummary {
    const todayIso = getTodayIso(now);
    const tasks = this.repository.listTasksForStudent(studentId);
    const sessions = this.repository.listSessionsForStudent(studentId);
    const assessmentDates = this.getCompletedAssessmentDatesForStudent(studentId);

    const { heatmap, totalSessionsLastYear } = buildLearningHeatmap({
      tasks,
      sessions,
      assessmentDates,
      todayIso,
      rangeDays,
    });

    const activeDates = collectActiveStudyDates({ tasks, sessions, assessmentDates });
    const { currentStreakDays, longestStreakDays } = computeStreaksFromActiveDates(activeDates, todayIso);

    const weekStart = getWeekStartSundayIso(todayIso);
    const weekEnd = addDaysIso(weekStart, 6);
    const last30Start = addDaysIso(todayIso, -29);

    const sessionsLast30 = sessions.filter((s) => s.sessionDate >= last30Start && s.sessionDate <= todayIso);
    const completedTasksNoSessionLast30 = tasks.filter(
      (t) =>
        t.status === "Completed" &&
        t.scheduledDate >= last30Start &&
        t.scheduledDate <= todayIso &&
        !sessions.some((s) => s.taskId === t.id)
    );
    const totalStudyMinutesLast30Days =
      sessionsLast30.reduce((sum, s) => sum + s.actualDuration, 0) +
      completedTasksNoSessionLast30.reduce((sum, t) => sum + t.estimatedDuration, 0);

    const sessionsThisWeek = sessions.filter((s) => s.sessionDate >= weekStart && s.sessionDate <= weekEnd);
    const completedTasksNoSessionThisWeek = tasks.filter(
      (t) =>
        t.status === "Completed" &&
        t.scheduledDate >= weekStart &&
        t.scheduledDate <= weekEnd &&
        !sessions.some((s) => s.taskId === t.id)
    );
    const totalStudyMinutesThisWeek =
      sessionsThisWeek.reduce((sum, s) => sum + s.actualDuration, 0) +
      completedTasksNoSessionThisWeek.reduce((sum, t) => sum + t.estimatedDuration, 0);

    const tasksCompletedThisWeek = tasks.filter(
      (t) => t.status === "Completed" && t.scheduledDate >= weekStart && t.scheduledDate <= weekEnd
    ).length;

    const tasksMissedCount = tasks.filter((t) => isTaskOverdue(t, todayIso)).length;
    const overallCompletionRate =
      tasks.length > 0
        ? Math.round((tasks.filter((t) => t.status === "Completed").length / tasks.length) * 100)
        : 0;

    let activeDaysInLast30 = 0;
    for (let i = 0; i < 30; i += 1) {
      if (activeDates.has(addDaysIso(last30Start, i))) activeDaysInLast30 += 1;
    }
    const consistencyRate = Math.round((activeDaysInLast30 / 30) * 100);

    const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const dailySeries: StudyAnalyticsDailyPoint[] = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = addDaysIso(todayIso, -i);
      const dayTasks = tasks.filter((t) => t.scheduledDate === d);
      const daySessions = sessions.filter((s) => s.sessionDate === d);
      const completedTasks = dayTasks.filter((t) => t.status === "Completed").length;
      const plannedMinutes = dayTasks.reduce((sum, t) => sum + t.estimatedDuration, 0);
      const actualFromSessions = daySessions.reduce((sum, s) => sum + s.actualDuration, 0);
      const actualFromCompletedWithoutSession = dayTasks
        .filter((t) => t.status === "Completed" && !sessions.some((s) => s.taskId === t.id))
        .reduce((sum, t) => sum + t.estimatedDuration, 0);
      const [yy, mm, dd] = d.split("-").map(Number);
      const dow = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay();
      dailySeries.push({
        date: d,
        label: `${weekdayLabels[dow]} ${dd}`,
        plannedMinutes,
        actualMinutes: actualFromSessions + actualFromCompletedWithoutSession,
        completedTasks,
        totalTasks: dayTasks.length,
      });
    }

    return {
      rangeDays,
      totalSessionsLastYear,
      totalStudyMinutesLast30Days,
      totalStudyMinutesThisWeek,
      tasksCompletedThisWeek,
      tasksMissedCount,
      overallCompletionRate,
      consistencyRate,
      currentStreakDays,
      longestStreakDays,
      dailySeries,
      heatmap,
    };
  }

  // ==================== REMINDERS ====================

  syncAndListReminders(studentId: string, now: Date = new Date()): StudyReminder[] {
    const todayIso = getTodayIso(now);
    const tomorrowIso = addDaysIso(todayIso, 1);
    const tasks = this.repository.listTasksForStudent(studentId);
    const deadlines = this.getUpcomingDeadlines(studentId, now);
    let mutated = false;

    for (const t of tasks) {
      if (t.status === "Completed") continue;
      if (t.scheduledDate < todayIso) {
        this.repository.upsertReminder({
          studentId,
          reminderKey: `overdue-task-${t.id}`,
          type: "overdue_task",
          title: `Overdue: ${t.title}`,
          message: `Scheduled for ${t.scheduledDate}. Complete or reschedule this task.`,
          dueDate: t.scheduledDate,
          severity: "urgent",
          referenceId: t.id,
        });
        mutated = true;
      } else if (t.scheduledDate === todayIso || t.scheduledDate === tomorrowIso) {
        this.repository.upsertReminder({
          studentId,
          reminderKey: `upcoming-task-${t.id}-${t.scheduledDate}`,
          type: "upcoming_task",
          title: t.scheduledDate === todayIso ? `Due today: ${t.title}` : `Tomorrow: ${t.title}`,
          message: `${t.estimatedDuration} min study session${t.startTime ? ` at ${t.startTime}` : ""}.`,
          dueDate: t.scheduledDate,
          severity: t.priority === "High" ? "warning" : "info",
          referenceId: t.id,
        });
        mutated = true;
      }
    }

    for (const d of deadlines) {
      if (d.completed || d.source === "study_task") continue;
      if (d.daysRemaining <= 7) {
        const type =
          d.source === "study_goal"
            ? "goal_deadline"
            : d.source === "course"
              ? "course_deadline"
              : "assessment_deadline";
        this.repository.upsertReminder({
          studentId,
          reminderKey: `deadline-${d.id}`,
          type,
          title: d.overdue ? `Missed deadline: ${d.title}` : `Upcoming: ${d.title}`,
          message: d.overdue
            ? `${Math.abs(d.daysRemaining)} day(s) past due (${d.dueDate}).`
            : d.daysRemaining === 0
              ? `Due today (${d.dueDate}).`
              : `Due in ${d.daysRemaining} day(s) (${d.dueDate}).`,
          dueDate: d.dueDate,
          severity: d.overdue ? "urgent" : d.daysRemaining <= 2 ? "warning" : "info",
          referenceId: d.id,
        });
        mutated = true;
      }
    }

    if (mutated) this.repository.flush();

    return this.repository
      .listRemindersForStudent(studentId)
      .filter((r) => !r.dismissed)
      .sort((a, b) => {
        const sevRank = { urgent: 3, warning: 2, info: 1 };
        if (sevRank[b.severity] !== sevRank[a.severity]) {
          return sevRank[b.severity] - sevRank[a.severity];
        }
        return a.dueDate.localeCompare(b.dueDate);
      });
  }

  dismissReminder(studentId: string, reminderId: string): StudyReminder {
    const found = this.repository.dismissReminder(studentId, reminderId);
    if (!found) {
      throw new PlannerValidationError("Reminder not found.", 404);
    }
    return found;
  }

  markAllRemindersRead(studentId: string): number {
    return this.repository.markAllRemindersRead(studentId);
  }

  // ==================== DASHBOARD SUMMARY ====================

  getDashboardSummary(studentId: string, now: Date = new Date()): StudyDashboardSummary {
    const todayIso = getTodayIso(now);
    const tasks = this.repository.listTasksForStudent(studentId);
    const goals = this.listGoals(studentId, now);
    const sessions = this.repository.listSessionsForStudent(studentId);
    const deadlines = this.getUpcomingDeadlines(studentId, now);
    const reminders = this.syncAndListReminders(studentId, now);
    const assessmentDates = this.getCompletedAssessmentDatesForStudent(studentId);

    const todayTasks = tasks.filter((t) => t.scheduledDate === todayIso);
    const todayCompletedTasks = todayTasks.filter((t) => t.status === "Completed").length;
    const todayPlannedMinutes = todayTasks.reduce((sum, t) => sum + t.estimatedDuration, 0);
    const todayActualMinutes = sessions
      .filter((s) => s.sessionDate === todayIso)
      .reduce((sum, s) => sum + s.actualDuration, 0);
    const todayCompletionRate =
      todayTasks.length > 0 ? Math.round((todayCompletedTasks / todayTasks.length) * 100) : 0;

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === "Completed").length;
    const overdueTasks = tasks.filter((t) => isTaskOverdue(t, todayIso)).length;
    const pendingTasks = totalTasks - completedTasks;

    const weekStart = getWeekStartSundayIso(todayIso);
    const weekEnd = addDaysIso(weekStart, 6);
    const weekTasks = tasks.filter((t) => t.scheduledDate >= weekStart && t.scheduledDate <= weekEnd);
    const weekCompleted = weekTasks.filter((t) => t.status === "Completed").length;
    const weeklyCompletionRate =
      weekTasks.length > 0 ? Math.round((weekCompleted / weekTasks.length) * 100) : 0;
    const weeklyPlannedMinutes = weekTasks.reduce((sum, t) => sum + t.estimatedDuration, 0);
    const weeklyActualMinutes = sessions
      .filter((s) => s.sessionDate >= weekStart && s.sessionDate <= weekEnd)
      .reduce((sum, s) => sum + s.actualDuration, 0);

    const activeDates = collectActiveStudyDates({ tasks, sessions, assessmentDates });
    const { currentStreakDays, longestStreakDays } = computeStreaksFromActiveDates(activeDates, todayIso);

    const recommendations = generateRuleBasedRecommendations({
      todayIso,
      tasks,
      goals,
      deadlines,
      currentStreakDays,
      weeklyCompletionRate,
      weeklyTaskCount: weekTasks.length,
    });

    const activeUpcomingDeadlines = deadlines.filter((d) => !d.completed && d.daysRemaining >= -7);

    return {
      today: todayIso,
      todayTotalTasks: todayTasks.length,
      todayCompletedTasks,
      todayPendingTasks: todayTasks.length - todayCompletedTasks,
      todayPlannedMinutes,
      todayActualMinutes,
      todayCompletionRate,
      totalTasks,
      completedTasks,
      pendingTasks,
      overdueTasks,
      weeklyCompletionRate,
      weeklyPlannedMinutes,
      weeklyActualMinutes,
      currentStreakDays,
      longestStreakDays,
      activeGoalsCount: goals.filter((g) => g.status !== "completed").length,
      completedGoalsCount: goals.filter((g) => g.status === "completed").length,
      upcomingDeadlinesCount: activeUpcomingDeadlines.length,
      unreadRemindersCount: reminders.filter((r) => !r.read).length,
      recommendations,
      upcomingDeadlines: activeUpcomingDeadlines.slice(0, 8),
    };
  }

  // ==================== DETERMINISTIC STUDY PLAN GENERATOR ====================

  private buildCandidateTopicsForStudent(studentId: string, now: Date = new Date()): PlanCandidateTopic[] {
    const todayIso = getTodayIso(now);
    const candidates: PlanCandidateTopic[] = [];
    const seenKeys = new Set<string>();

    // 1. Overdue tasks first
    const overdue = this.repository
      .listTasksForStudent(studentId)
      .filter((t) => isTaskOverdue(t, todayIso))
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
    for (const t of overdue.slice(0, 4)) {
      const key = `task:${t.title.toLowerCase()}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      candidates.push({
        title: `Catch-up: ${t.title}`,
        description: t.description || `Follow-up session for overdue task originally scheduled on ${t.scheduledDate}.`,
        courseId: t.courseId,
        courseName: t.courseName,
        competencyId: t.competencyId,
        competencyName: t.competencyName,
        priority: "High",
        estimatedDuration: Math.min(60, Math.max(30, t.estimatedDuration)),
        reason: `Overdue from ${t.scheduledDate}`,
      });
    }

    // 2. Weak competencies from existing Skill Gaps
    const skillGaps = (db.getSkillGaps(studentId) || []).filter(
      (g) => g.level === "Weak" || g.level === "Moderate"
    );
    for (const g of skillGaps.sort((a, b) => a.score - b.score).slice(0, 6)) {
      const comp = db.data.competencies.find((c) => c.id === g.competencyId);
      const dom = comp ? db.data.domains.find((d) => d.id === comp.domainId) : undefined;
      const title = `Practice: ${g.competencyName || comp?.name || "Core Topic"}`;
      const key = `comp:${(g.competencyId || title).toLowerCase()}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      candidates.push({
        title,
        description: `Focused review and practice problems based on your current ${Math.round(g.score)}% score in ${g.competencyName || comp?.name}.`,
        courseId: dom?.id,
        courseName: dom?.name,
        competencyId: g.competencyId,
        competencyName: g.competencyName || comp?.name,
        priority: g.level === "Weak" ? "High" : "Medium",
        estimatedDuration: g.level === "Weak" ? 45 : 35,
        reason: `Skill gap (${Math.round(g.score)}% — ${g.level})`,
      });
    }

    // 3. Approaching course/exam deadlines
    const deadlines = this.getUpcomingDeadlines(studentId, now).filter(
      (d) => !d.completed && d.daysRemaining >= 0 && d.daysRemaining <= 14 && (d.source === "course" || d.source === "assessment_template")
    );
    for (const dl of deadlines.slice(0, 4)) {
      const title = `Prep: ${dl.title}`;
      const key = `dl:${dl.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      candidates.push({
        title,
        description: `Structured preparation ahead of the ${dl.dueDate} deadline.`,
        courseId: dl.courseId,
        courseName: this.resolveCourseName(dl.courseId),
        priority: dl.daysRemaining <= 5 ? "High" : "Medium",
        estimatedDuration: 45,
        reason: `Deadline in ${dl.daysRemaining} day(s) (${dl.dueDate})`,
      });
    }

    // 4. Enrolled course fallback topics when a student is just getting started
    if (candidates.length < 3) {
      const domains = this.getDomainsVisibleToStudent(studentId);
      for (const dom of domains.slice(0, 3)) {
        const comps = db.data.competencies.filter((c) => c.domainId === dom.id).slice(0, 2);
        for (const c of comps) {
          const key = `domcomp:${c.id}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          candidates.push({
            title: `Study: ${c.name}`,
            description: c.description || `Core competency review for ${dom.name}.`,
            courseId: dom.id,
            courseName: dom.name,
            competencyId: c.id,
            competencyName: c.name,
            priority: "Medium",
            estimatedDuration: 40,
            reason: `Enrolled course foundation (${dom.name})`,
          });
        }
      }
    }

    return candidates;
  }

  generatePlan(
    studentId: string,
    options: { startDate?: string; days?: number; minutesPerDay?: number; apply?: boolean } = {},
    source: { sourceType?: "personal" | "teacher_recommended"; assignedById?: string; assignedByName?: string } = {},
    now: Date = new Date()
  ): { plan: SuggestedPlanTask[]; createdTasks: StudyTask[]; method: "rule_based" } {
    const startDate =
      options.startDate && isValidIsoDate(options.startDate)
        ? options.startDate
        : getTodayIso(now);
    const days = Math.max(1, Math.min(14, Number(options.days || 5)));
    const minutesPerDay = Math.max(30, Math.min(240, Number(options.minutesPerDay || 90)));

    const existingTasks = this.repository.listTasksForStudent(studentId);
    const candidates = this.buildCandidateTopicsForStudent(studentId, now);
    const plan = generateDeterministicStudyPlan({
      startDate,
      days,
      minutesPerDay,
      existingTasks,
      candidates,
    });

    const createdTasks: StudyTask[] = [];
    if (options.apply) {
      for (const item of plan) {
        const { task } = this.createTask(
          studentId,
          {
            title: item.title,
            description: item.description,
            courseId: item.courseId,
            competencyId: item.competencyId,
            scheduledDate: item.scheduledDate,
            startTime: item.startTime,
            endTime: item.endTime,
            estimatedDuration: item.estimatedDuration,
            priority: item.priority,
            status: "Not Started",
          },
          source
        );
        createdTasks.push(task);
      }
    }

    return {
      plan,
      createdTasks,
      method: "rule_based",
    };
  }

  // ==================== TEACHER MONITORING & RECOMMENDATIONS ====================

  private getAccessibleStudentsForTeacher(teacherUserId: string, role: string) {
    const students = (db.data.users || []).filter((u) => u.role === "student" && !u.disabled);
    if (role === "admin") return students;
    return students.filter((s) => masteryService.canTeacherViewStudent(teacherUserId, s.id));
  }

  private assertTeacherAccess(teacherUserId: string, role: string, targetStudentId: string) {
    const target = db.getUserById(targetStudentId);
    if (!target || target.role !== "student") {
      throw new PlannerValidationError("Student not found.", 404);
    }
    if (role !== "admin" && !masteryService.canTeacherViewStudent(teacherUserId, targetStudentId)) {
      throw new PlannerAccessError("You do not have access to this student's study planner.");
    }
    return target;
  }

  getClassStudyOverview(teacherUserId: string, role: string, now: Date = new Date()): TeacherClassStudyOverview {
    const todayIso = getTodayIso(now);
    const weekStart = getWeekStartSundayIso(todayIso);
    const weekEnd = addDaysIso(weekStart, 6);
    const students = this.getAccessibleStudentsForTeacher(teacherUserId, role);

    const summaries: TeacherStudentStudySummary[] = students.map((s) => {
      const tasks = this.repository.listTasksForStudent(s.id);
      const sessions = this.repository.listSessionsForStudent(s.id);
      const goals = this.listGoals(s.id, now);
      const assessmentDates = this.getCompletedAssessmentDatesForStudent(s.id);
      const activeDates = collectActiveStudyDates({ tasks, sessions, assessmentDates });
      const { currentStreakDays } = computeStreaksFromActiveDates(activeDates, todayIso);

      const completedTasks = tasks.filter((t) => t.status === "Completed").length;
      const overdueTasks = tasks.filter((t) => isTaskOverdue(t, todayIso)).length;
      const completionRate = tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0;

      const weekSessions = sessions.filter((sess) => sess.sessionDate >= weekStart && sess.sessionDate <= weekEnd);
      const weekCompletedNoSession = tasks.filter(
        (t) =>
          t.status === "Completed" &&
          t.scheduledDate >= weekStart &&
          t.scheduledDate <= weekEnd &&
          !sessions.some((sess) => sess.taskId === t.id)
      );
      const weeklyStudyMinutes =
        weekSessions.reduce((sum, sess) => sum + sess.actualDuration, 0) +
        weekCompletedNoSession.reduce((sum, t) => sum + t.estimatedDuration, 0);

      const sortedDates = Array.from(activeDates).sort();
      const lastActiveDate = sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : null;
      const missedActivityFlag = overdueTasks >= 2 || (tasks.length >= 2 && completionRate < 40);

      return {
        studentId: s.id,
        studentName: s.name,
        studentEmail: s.email,
        totalTasks: tasks.length,
        completedTasks,
        pendingTasks: tasks.length - completedTasks,
        overdueTasks,
        completionRate,
        weeklyStudyMinutes,
        currentStreakDays,
        lastActiveDate,
        activeGoalsCount: goals.filter((g) => g.status !== "completed").length,
        missedActivityFlag,
        teacherRecommendedCount: tasks.filter((t) => t.sourceType === "teacher_recommended").length,
      };
    });

    const activeStudentsThisWeek = summaries.filter((s) => s.weeklyStudyMinutes > 0 || s.currentStreakDays > 0).length;
    const totalWeeklyStudyMinutes = summaries.reduce((sum, s) => sum + s.weeklyStudyMinutes, 0);
    const studentsWithTasks = summaries.filter((s) => s.totalTasks > 0);
    const averageCompletionRate =
      studentsWithTasks.length > 0
        ? Math.round(studentsWithTasks.reduce((sum, s) => sum + s.completionRate, 0) / studentsWithTasks.length)
        : 0;
    const studentsNeedingAttentionCount = summaries.filter((s) => s.missedActivityFlag).length;

    // Collect course & exam deadlines authorized for this teacher
    const actor = { userId: teacherUserId, role: (role === "admin" ? "admin" : "teacher") as "admin" | "teacher" };
    const teacherDeadlines: StudyDeadlineItem[] = [];
    for (const d of db.data.domains || []) {
      if (!d.deadline || !isValidIsoDate(d.deadline.slice(0, 10))) continue;
      if (!canManageCourse(actor, d)) continue;
      const dueDate = d.deadline.slice(0, 10);
      const daysRemaining = diffDaysIso(todayIso, dueDate);
      teacherDeadlines.push({
        id: `tdl-course-${d.id}`,
        source: "course",
        title: d.name,
        subtitle: "Course deadline",
        dueDate,
        daysRemaining,
        overdue: daysRemaining < 0,
        priority: daysRemaining <= 3 ? "High" : "Medium",
        courseId: d.id,
      });
    }
    for (const tmpl of db.data.assessmentTemplates || []) {
      if (!tmpl.isPublished || !tmpl.deadline || !isValidIsoDate(tmpl.deadline.slice(0, 10))) continue;
      if (!canManageAssessment(actor, tmpl)) continue;
      const dueDate = tmpl.deadline.slice(0, 10);
      const daysRemaining = diffDaysIso(todayIso, dueDate);
      teacherDeadlines.push({
        id: `tdl-tmpl-${tmpl.id}`,
        source: "assessment_template",
        title: tmpl.title,
        subtitle: `${this.resolveCourseName(tmpl.domainId) || "Course"} · Scheduled exam`,
        dueDate,
        daysRemaining,
        overdue: daysRemaining < 0,
        priority: daysRemaining <= 5 ? "High" : "Medium",
        courseId: tmpl.domainId,
      });
    }
    teacherDeadlines.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    return {
      totalStudents: summaries.length,
      activeStudentsThisWeek,
      averageCompletionRate,
      totalWeeklyStudyMinutes,
      studentsNeedingAttentionCount,
      students: summaries.sort((a, b) => Number(b.missedActivityFlag) - Number(a.missedActivityFlag)),
      upcomingDeadlines: teacherDeadlines.slice(0, 8),
    };
  }

  getStudentStudySummaryForTeacher(
    teacherUserId: string,
    role: string,
    targetStudentId: string,
    now: Date = new Date()
  ): {
    student: { id: string; name: string; email?: string };
    dashboard: StudyDashboardSummary;
    analytics: StudyAnalyticsSummary;
    tasks: TeacherSafeStudyTask[]; // Private notes strictly stripped
    goals: StudyGoal[];
  } {
    const student = this.assertTeacherAccess(teacherUserId, role, targetStudentId);
    const dashboard = this.getDashboardSummary(targetStudentId, now);
    const analytics = this.getAnalytics(targetStudentId, 180, now);
    const tasks = this.listTasks(targetStudentId).map(toTeacherSafeTask);
    const goals = this.listGoals(targetStudentId, now);

    return {
      student: { id: student.id, name: student.name, email: student.email },
      dashboard,
      analytics,
      tasks,
      goals,
    };
  }

  recommendTask(
    teacherUserId: string,
    role: string,
    teacherName: string,
    payload: {
      studentIds?: string[];
      assignToAll?: boolean;
      task: CreateStudyTaskInput;
    }
  ): { createdCount: number; createdTasks: TeacherSafeStudyTask[] } {
    const targetStudents = payload.assignToAll
      ? this.getAccessibleStudentsForTeacher(teacherUserId, role)
      : (Array.isArray(payload.studentIds) ? Array.from(new Set(payload.studentIds)) : []).map((id) =>
          this.assertTeacherAccess(teacherUserId, role, String(id))
        );

    if (targetStudents.length === 0) {
      throw new PlannerValidationError("Select at least one student to assign this recommendation.");
    }

    const createdTasks: TeacherSafeStudyTask[] = [];
    for (const student of targetStudents) {
      const { task } = this.createTask(student.id, payload.task, {
        sourceType: "teacher_recommended",
        assignedById: teacherUserId,
        assignedByName: teacherName,
      });
      createdTasks.push(toTeacherSafeTask(task));
    }

    return { createdCount: createdTasks.length, createdTasks };
  }

  suggestScheduleForStudent(
    teacherUserId: string,
    role: string,
    teacherName: string,
    targetStudentId: string,
    options: { startDate?: string; days?: number; minutesPerDay?: number; apply?: boolean } = {}
  ) {
    this.assertTeacherAccess(teacherUserId, role, targetStudentId);
    const result = this.generatePlan(
      targetStudentId,
      options,
      {
        sourceType: "teacher_recommended",
        assignedById: teacherUserId,
        assignedByName: teacherName,
      }
    );
    return {
      plan: result.plan,
      createdTasks: result.createdTasks.map(toTeacherSafeTask),
      method: result.method,
    };
  }
}

export const plannerService = new PlannerService();
