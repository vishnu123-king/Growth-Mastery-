import type {
  LearningHeatmapDay,
  StudyConflictWarning,
  StudyDeadlineItem,
  StudyGoal,
  StudyRecommendation,
  StudySession,
  StudyTask,
  StudyTaskPriority,
  SuggestedPlanTask,
} from "./planner.types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DAILY_OVERLOAD_TASK_LIMIT = 5;
export const DAILY_OVERLOAD_MINUTES_LIMIT = 240;
export const LARGE_TASK_SPLIT_THRESHOLD_MIN = 90;
export const DEFAULT_SPLIT_CHUNK_MIN = 45;
export const DAY_WINDOW_START_MIN = 8 * 60; // 08:00
export const DAY_WINDOW_END_MIN = 21 * 60; // 21:00

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeString(value: unknown): value is string {
  return typeof value === "string" && TIME_RE.test(value);
}

export function toMinutes(time: string): number {
  const [hh, mm] = time.split(":").map(Number);
  return hh * 60 + mm;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function getTodayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function addDaysIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86_400_000);
}

export function getWeekStartSundayIso(dateIso: string): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0 = Sun
  return addDaysIso(dateIso, -day);
}

export function isTaskOverdue(task: StudyTask, todayIso: string): boolean {
  return task.status !== "Completed" && task.scheduledDate < todayIso;
}

export function computeGoalStatus(goal: Pick<StudyGoal, "currentValue" | "targetValue" | "targetDate">, todayIso: string): "active" | "completed" | "overdue" {
  if (goal.targetValue > 0 && goal.currentValue >= goal.targetValue) {
    return "completed";
  }
  if (goal.targetDate < todayIso) {
    return "overdue";
  }
  return "active";
}

export function detectTaskWarnings(params: {
  candidate: {
    id?: string;
    scheduledDate: string;
    startTime?: string;
    endTime?: string;
    estimatedDuration: number;
    status?: string;
  };
  existingTasks: StudyTask[];
}): StudyConflictWarning[] {
  const warnings: StudyConflictWarning[] = [];
  const { candidate, existingTasks } = params;

  const sameDayActive = existingTasks.filter(
    (t) =>
      t.scheduledDate === candidate.scheduledDate &&
      t.id !== candidate.id &&
      t.status !== "Completed"
  );

  // 1. Time overlap check
  if (candidate.startTime && candidate.endTime && candidate.status !== "Completed") {
    const cStart = toMinutes(candidate.startTime);
    const cEnd = toMinutes(candidate.endTime);
    const overlaps = sameDayActive.filter((t) => {
      if (!t.startTime || !t.endTime) return false;
      const tStart = toMinutes(t.startTime);
      const tEnd = toMinutes(t.endTime);
      return cStart < tEnd && cEnd > tStart;
    });
    if (overlaps.length > 0) {
      warnings.push({
        type: "time_overlap",
        message: `Overlaps with ${overlaps.length} scheduled task${overlaps.length === 1 ? "" : "s"} (${overlaps.map((o) => `"${o.title}"`).join(", ")}).`,
        conflictingTaskIds: overlaps.map((o) => o.id),
      });
    }
  }

  // 2. Daily overload warning
  if (candidate.status !== "Completed") {
    const projectedCount = sameDayActive.length + 1;
    const projectedMinutes =
      sameDayActive.reduce((sum, t) => sum + (t.estimatedDuration || 0), 0) +
      (candidate.estimatedDuration || 0);
    if (projectedCount > DAILY_OVERLOAD_TASK_LIMIT || projectedMinutes > DAILY_OVERLOAD_MINUTES_LIMIT) {
      warnings.push({
        type: "daily_overload",
        message: `Heavy schedule on ${candidate.scheduledDate}: ${projectedCount} pending tasks (${projectedMinutes} min). Consider moving a lower-priority task to another day.`,
      });
    }
  }

  // 3. Large task split suggestion
  if (candidate.estimatedDuration >= LARGE_TASK_SPLIT_THRESHOLD_MIN && candidate.status !== "Completed") {
    warnings.push({
      type: "large_task",
      message: `This task is ${candidate.estimatedDuration} min long. Splitting it into ${Math.ceil(candidate.estimatedDuration / DEFAULT_SPLIT_CHUNK_MIN)} focused ${DEFAULT_SPLIT_CHUNK_MIN}-min sessions can improve retention.`,
      suggestedMinutesPerSession: DEFAULT_SPLIT_CHUNK_MIN,
    });
  }

  return warnings;
}

export function findOpenTimeSlot(params: {
  date: string;
  durationMinutes: number;
  existingTasks: StudyTask[];
  windowStartMin?: number;
  windowEndMin?: number;
}): { date: string; startTime: string; endTime: string } | null {
  const duration = Math.max(15, Math.min(240, Math.round(params.durationMinutes || 45)));
  const winStart = params.windowStartMin ?? DAY_WINDOW_START_MIN;
  const winEnd = params.windowEndMin ?? DAY_WINDOW_END_MIN;

  const intervals = params.existingTasks
    .filter((t) => t.scheduledDate === params.date && t.status !== "Completed" && t.startTime && t.endTime)
    .map((t) => ({ start: toMinutes(t.startTime!), end: toMinutes(t.endTime!) }))
    .filter((iv) => iv.end > iv.start)
    .sort((a, b) => a.start - b.start);

  let cursor = winStart;
  for (const iv of intervals) {
    if (cursor + duration <= iv.start) {
      return {
        date: params.date,
        startTime: formatMinutesToTime(cursor),
        endTime: formatMinutesToTime(cursor + duration),
      };
    }
    if (iv.end > cursor) {
      // Leave a 15-minute breather after an existing block when possible
      cursor = iv.end + 15;
    }
  }

  if (cursor + duration <= winEnd) {
    return {
      date: params.date,
      startTime: formatMinutesToTime(cursor),
      endTime: formatMinutesToTime(cursor + duration),
    };
  }

  return null;
}

export function computeStreaksFromActiveDates(activeDatesSet: Set<string>, todayIso: string): {
  currentStreakDays: number;
  longestStreakDays: number;
} {
  if (activeDatesSet.size === 0) {
    return { currentStreakDays: 0, longestStreakDays: 0 };
  }

  // Current streak: count backwards from today (or yesterday if nothing logged today yet)
  let currentStreakDays = 0;
  let cursor = activeDatesSet.has(todayIso) ? todayIso : addDaysIso(todayIso, -1);
  while (activeDatesSet.has(cursor)) {
    currentStreakDays += 1;
    cursor = addDaysIso(cursor, -1);
  }

  // Longest streak across all recorded active dates
  const sorted = Array.from(activeDatesSet).sort();
  let longestStreakDays = 0;
  let running = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    if (prev && diffDaysIso(prev, d) === 1) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > longestStreakDays) longestStreakDays = running;
    prev = d;
  }

  return { currentStreakDays, longestStreakDays };
}

export function collectActiveStudyDates(params: {
  tasks: StudyTask[];
  sessions: StudySession[];
  assessmentDates: string[];
}): Set<string> {
  const active = new Set<string>();
  for (const t of params.tasks) {
    if (t.status === "Completed") {
      const dateIso = t.completedAt && isValidIsoDate(t.completedAt.slice(0, 10))
        ? t.completedAt.slice(0, 10)
        : t.scheduledDate;
      if (isValidIsoDate(dateIso)) active.add(dateIso);
    }
  }
  for (const s of params.sessions) {
    const d = isValidIsoDate(s.sessionDate)
      ? s.sessionDate
      : s.startedAt?.slice(0, 10);
    if (d && isValidIsoDate(d)) active.add(d);
  }
  for (const raw of params.assessmentDates) {
    const d = raw?.slice(0, 10);
    if (d && isValidIsoDate(d)) active.add(d);
  }
  return active;
}

export function buildLearningHeatmap(params: {
  tasks: StudyTask[];
  sessions: StudySession[];
  assessmentDates: string[];
  todayIso: string;
  rangeDays?: number;
}): { heatmap: LearningHeatmapDay[]; totalSessionsLastYear: number } {
  const rangeDays = Math.max(7, Math.min(371, params.rangeDays ?? 365));
  const startIso = addDaysIso(params.todayIso, -(rangeDays - 1));

  const map = new Map<
    string,
    { sessionsCount: number; completedTasksCount: number; assessmentsCount: number; studyMinutes: number }
  >();

  const ensure = (dateIso: string) => {
    let entry = map.get(dateIso);
    if (!entry) {
      entry = { sessionsCount: 0, completedTasksCount: 0, assessmentsCount: 0, studyMinutes: 0 };
      map.set(dateIso, entry);
    }
    return entry;
  };

  let totalSessionsLastYear = 0;

  for (const s of params.sessions) {
    const d = isValidIsoDate(s.sessionDate) ? s.sessionDate : s.startedAt?.slice(0, 10);
    if (!d || d < startIso || d > params.todayIso) continue;
    const entry = ensure(d);
    entry.sessionsCount += 1;
    entry.studyMinutes += Math.max(0, Math.round(s.actualDuration || 0));
    totalSessionsLastYear += 1;
  }

  for (const t of params.tasks) {
    if (t.status !== "Completed") continue;
    const d =
      t.completedAt && isValidIsoDate(t.completedAt.slice(0, 10))
        ? t.completedAt.slice(0, 10)
        : t.scheduledDate;
    if (!d || d < startIso || d > params.todayIso) continue;
    const entry = ensure(d);
    entry.completedTasksCount += 1;
    // Only add estimated minutes if no explicit study session was logged for this task
    const hasSession = params.sessions.some((s) => s.taskId === t.id);
    if (!hasSession) {
      entry.studyMinutes += Math.max(0, Math.round(t.estimatedDuration || 0));
    }
    // Count completed study task as a learning session if no session record exists for it
    if (!hasSession) {
      totalSessionsLastYear += 1;
    }
  }

  for (const raw of params.assessmentDates) {
    const d = raw?.slice(0, 10);
    if (!d || d < startIso || d > params.todayIso) continue;
    const entry = ensure(d);
    entry.assessmentsCount += 1;
    totalSessionsLastYear += 1;
  }

  const heatmap: LearningHeatmapDay[] = [];
  for (let i = 0; i < rangeDays; i += 1) {
    const date = addDaysIso(startIso, i);
    const e = map.get(date) || {
      sessionsCount: 0,
      completedTasksCount: 0,
      assessmentsCount: 0,
      studyMinutes: 0,
    };
    const totalActivity = e.sessionsCount + e.completedTasksCount + e.assessmentsCount;
    let intensity: 0 | 1 | 2 | 3 | 4 = 0;
    if (totalActivity > 0) {
      const score = totalActivity * 30 + e.studyMinutes;
      if (score >= 150 || totalActivity >= 5) intensity = 4;
      else if (score >= 95 || totalActivity >= 3) intensity = 3;
      else if (score >= 50 || totalActivity >= 2) intensity = 2;
      else intensity = 1;
    }
    heatmap.push({
      date,
      sessionsCount: e.sessionsCount,
      completedTasksCount: e.completedTasksCount,
      assessmentsCount: e.assessmentsCount,
      studyMinutes: e.studyMinutes,
      totalActivity,
      intensity,
    });
  }

  return { heatmap, totalSessionsLastYear };
}

export function generateRuleBasedRecommendations(params: {
  todayIso: string;
  tasks: StudyTask[];
  goals: StudyGoal[];
  deadlines: StudyDeadlineItem[];
  currentStreakDays: number;
  weeklyCompletionRate: number;
  weeklyTaskCount: number;
}): StudyRecommendation[] {
  const { todayIso, tasks, goals, deadlines, currentStreakDays, weeklyCompletionRate, weeklyTaskCount } = params;
  const recs: StudyRecommendation[] = [];

  const priorityRank: Record<StudyTaskPriority, number> = { High: 3, Medium: 2, Low: 1 };

  // 1. Overdue tasks
  const overdueTasks = tasks
    .filter((t) => isTaskOverdue(t, todayIso))
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  if (overdueTasks.length > 0) {
    const first = overdueTasks[0];
    recs.push({
      id: `rec-overdue-${first.id}`,
      category: "overdue_task",
      title: `${overdueTasks.length} overdue study task${overdueTasks.length === 1 ? "" : "s"}`,
      description: `"${first.title}" was planned for ${first.scheduledDate}. Reschedule or complete it first to keep momentum.`,
      severity: "warning",
      actionLabel: "Review task",
      targetDate: first.scheduledDate,
      taskId: first.id,
    });
  }

  // 2. Approaching deadlines (next 7 days, non-completed)
  const soonDeadlines = deadlines.filter(
    (d) => !d.completed && !d.overdue && d.daysRemaining >= 0 && d.daysRemaining <= 7
  );
  if (soonDeadlines.length > 0) {
    const next = soonDeadlines[0];
    recs.push({
      id: `rec-deadline-${next.id}`,
      category: "approaching_deadline",
      title: `Deadline in ${next.daysRemaining === 0 ? "today" : `${next.daysRemaining} day${next.daysRemaining === 1 ? "" : "s"}`}`,
      description: `"${next.title}" is due on ${next.dueDate}. Prioritize related study blocks ahead of the deadline.`,
      severity: next.daysRemaining <= 2 ? "warning" : "info",
      actionLabel: "Prioritize",
      targetDate: next.dueDate,
    });
  }

  // 3. Recommend unfinished task for next study session
  const pendingTodayOrFuture = tasks
    .filter((t) => t.status !== "Completed" && t.scheduledDate >= todayIso)
    .sort((a, b) => {
      if (a.scheduledDate !== b.scheduledDate) return a.scheduledDate.localeCompare(b.scheduledDate);
      return priorityRank[b.priority] - priorityRank[a.priority];
    });
  if (pendingTodayOrFuture.length > 0) {
    const nextTask = pendingTodayOrFuture[0];
    recs.push({
      id: `rec-next-${nextTask.id}`,
      category: "next_task",
      title: "Next recommended session",
      description: `Start with "${nextTask.title}" (${nextTask.estimatedDuration} min, ${nextTask.priority} priority) scheduled for ${nextTask.scheduledDate}.`,
      severity: "info",
      actionLabel: "Open day",
      targetDate: nextTask.scheduledDate,
      taskId: nextTask.id,
    });
  }

  // 4. Open time slot today
  const openSlot = findOpenTimeSlot({
    date: todayIso,
    durationMinutes: 45,
    existingTasks: tasks,
  });
  if (openSlot) {
    recs.push({
      id: `rec-slot-${todayIso}`,
      category: "open_slot",
      title: "Open study window today",
      description: `You have an unscheduled 45-minute window from ${openSlot.startTime} to ${openSlot.endTime} today.`,
      severity: "info",
      actionLabel: "Schedule task",
      targetDate: todayIso,
      suggestedSlot: openSlot,
    });
  }

  // 5. Large task split suggestion
  const largeTask = tasks.find(
    (t) => t.status !== "Completed" && t.estimatedDuration >= LARGE_TASK_SPLIT_THRESHOLD_MIN
  );
  if (largeTask) {
    const chunks = Math.ceil(largeTask.estimatedDuration / DEFAULT_SPLIT_CHUNK_MIN);
    recs.push({
      id: `rec-split-${largeTask.id}`,
      category: "split_task",
      title: "Split a long study block",
      description: `"${largeTask.title}" is ${largeTask.estimatedDuration} min. Break it into ${chunks} sessions of ~${DEFAULT_SPLIT_CHUNK_MIN} min for better focus.`,
      severity: "info",
      actionLabel: "Edit task",
      targetDate: largeTask.scheduledDate,
      taskId: largeTask.id,
    });
  }

  // 6. Overload warning
  const byDate = new Map<string, StudyTask[]>();
  for (const t of tasks) {
    if (t.status === "Completed" || t.scheduledDate < todayIso) continue;
    const arr = byDate.get(t.scheduledDate) || [];
    arr.push(t);
    byDate.set(t.scheduledDate, arr);
  }
  for (const [date, dayTasks] of Array.from(byDate.entries()).sort()) {
    const totalMin = dayTasks.reduce((s, t) => s + t.estimatedDuration, 0);
    if (dayTasks.length > DAILY_OVERLOAD_TASK_LIMIT || totalMin > DAILY_OVERLOAD_MINUTES_LIMIT) {
      recs.push({
        id: `rec-overload-${date}`,
        category: "overload_warning",
        title: `Heavy workload on ${date}`,
        description: `${dayTasks.length} tasks totaling ${totalMin} min are scheduled. Consider shifting lower-priority items to an open day.`,
        severity: "warning",
        actionLabel: "Rebalance",
        targetDate: date,
      });
      break;
    }
  }

  // 7. Incomplete goal reminders
  const activeGoals = goals
    .filter((g) => computeGoalStatus(g, todayIso) !== "completed")
    .sort((a, b) => a.targetDate.localeCompare(b.targetDate));
  if (activeGoals.length > 0) {
    const g = activeGoals[0];
    const pct = g.targetValue > 0 ? Math.min(100, Math.round((g.currentValue / g.targetValue) * 100)) : 0;
    const daysLeft = diffDaysIso(todayIso, g.targetDate);
    recs.push({
      id: `rec-goal-${g.id}`,
      category: "goal_reminder",
      title: `Goal progress: ${g.title}`,
      description: `${pct}% complete (${g.currentValue}/${g.targetValue} ${g.unit}). ${
        daysLeft < 0 ? `${Math.abs(daysLeft)} day(s) past target.` : `${daysLeft} day(s) left until ${g.targetDate}.`
      }`,
      severity: daysLeft < 0 ? "warning" : "info",
      goalId: g.id,
      targetDate: g.targetDate,
    });
  }

  // 8. Prioritize deadline-linked tasks
  const highUrgencyTask = tasks.find(
    (t) =>
      t.status !== "Completed" &&
      t.priority !== "High" &&
      soonDeadlines.some((d) => d.courseId && d.courseId === t.courseId)
  );
  if (highUrgencyTask) {
    recs.push({
      id: `rec-prio-${highUrgencyTask.id}`,
      category: "prioritize_deadline",
      title: "Raise priority for deadline course",
      description: `"${highUrgencyTask.title}" belongs to a course with a deadline this week. Consider marking it High priority.`,
      severity: "warning",
      targetDate: highUrgencyTask.scheduledDate,
      taskId: highUrgencyTask.id,
    });
  }

  // 9. Weekly completion feedback
  if (weeklyTaskCount > 0) {
    recs.push({
      id: `rec-weekly-${todayIso}`,
      category: "weekly_progress",
      title: `Weekly completion: ${weeklyCompletionRate}%`,
      description:
        weeklyCompletionRate >= 80
          ? "Strong consistency this week. Keep protecting your scheduled study blocks."
          : weeklyCompletionRate >= 50
            ? "Solid midpoint this week. Finishing one extra planned session today will boost your rate."
            : "Below half of this week's planned tasks are completed. Focus on short 30–45 minute wins.",
      severity: weeklyCompletionRate >= 80 ? "success" : "info",
    });
  }

  // 10. Streak tracking
  recs.push({
    id: `rec-streak-${todayIso}`,
    category: "streak",
    title: currentStreakDays > 0 ? `${currentStreakDays}-day study streak` : "Start a fresh study streak",
    description:
      currentStreakDays >= 7
        ? "Great habit — you have logged real learning activity for a full week or more."
        : currentStreakDays > 0
          ? "Complete at least one task or study session today to extend your streak."
          : "Complete one short study session today to begin tracking your daily consistency.",
    severity: currentStreakDays >= 3 ? "success" : "info",
  });

  return recs;
}

export interface PlanCandidateTopic {
  title: string;
  description: string;
  courseId?: string;
  courseName?: string;
  competencyId?: string;
  competencyName?: string;
  priority: StudyTaskPriority;
  estimatedDuration: number;
  reason: string;
}

export function generateDeterministicStudyPlan(params: {
  startDate: string;
  days: number;
  minutesPerDay: number;
  existingTasks: StudyTask[];
  candidates: PlanCandidateTopic[];
}): SuggestedPlanTask[] {
  const numDays = Math.max(1, Math.min(14, Math.round(params.days || 5)));
  const dailyBudget = Math.max(30, Math.min(300, Math.round(params.minutesPerDay || 90)));
  const plan: SuggestedPlanTask[] = [];
  const tempTasks: StudyTask[] = [...params.existingTasks];

  const priorityRank: Record<StudyTaskPriority, number> = { High: 3, Medium: 2, Low: 1 };
  const sortedCandidates = [...params.candidates].sort(
    (a, b) => priorityRank[b.priority] - priorityRank[a.priority]
  );

  if (sortedCandidates.length === 0) {
    return [];
  }

  let candidateIdx = 0;

  for (let dOffset = 0; dOffset < numDays && candidateIdx < sortedCandidates.length; dOffset += 1) {
    const dateIso = addDaysIso(params.startDate, dOffset);
    let minutesAssignedToday = 0;
    const existingPendingToday = tempTasks.filter(
      (t) => t.scheduledDate === dateIso && t.status !== "Completed"
    ).length;
    let tasksAssignedToday = 0;

    while (
      candidateIdx < sortedCandidates.length &&
      minutesAssignedToday < dailyBudget &&
      existingPendingToday + tasksAssignedToday < DAILY_OVERLOAD_TASK_LIMIT
    ) {
      const candidate = sortedCandidates[candidateIdx];
      const remainingBudget = dailyBudget - minutesAssignedToday;
      const duration = Math.min(
        candidate.estimatedDuration,
        Math.max(30, Math.min(60, remainingBudget))
      );

      if (minutesAssignedToday > 0 && minutesAssignedToday + duration > dailyBudget) {
        break;
      }

      const slot = findOpenTimeSlot({
        date: dateIso,
        durationMinutes: duration,
        existingTasks: tempTasks,
      });

      if (!slot) break;

      const suggested: SuggestedPlanTask = {
        title: candidate.title,
        description: candidate.description,
        courseId: candidate.courseId,
        courseName: candidate.courseName,
        competencyId: candidate.competencyId,
        competencyName: candidate.competencyName,
        scheduledDate: dateIso,
        startTime: slot.startTime,
        endTime: slot.endTime,
        estimatedDuration: duration,
        priority: candidate.priority,
        reason: candidate.reason,
      };
      plan.push(suggested);

      // Push virtual task so the next slot avoids overlapping this planned item
      tempTasks.push({
        id: `virtual-${plan.length}`,
        studentId: "virtual",
        title: suggested.title,
        description: suggested.description,
        scheduledDate: dateIso,
        startTime: slot.startTime,
        endTime: slot.endTime,
        estimatedDuration: duration,
        priority: suggested.priority,
        status: "Not Started",
        sourceType: "personal",
        createdAt: "",
        updatedAt: "",
      });

      minutesAssignedToday += duration;
      tasksAssignedToday += 1;
      candidateIdx += 1;
    }
  }

  return plan;
}
