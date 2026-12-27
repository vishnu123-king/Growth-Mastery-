import { apiFetch } from "./api";
import type {
  StudyAnalyticsSummary,
  StudyConflictWarning,
  StudyDashboardSummary,
  StudyDaySummary,
  StudyDeadlineItem,
  StudyGoal,
  StudyRecommendation,
  StudyReminder,
  StudySession,
  StudySessionStatus,
  StudyTask,
  StudyTaskPriority,
  StudyTaskStatus,
  SuggestedPlanTask,
  TeacherClassStudyOverview,
  TeacherSafeStudyTask,
} from "../types";

export interface CalendarViewResponse {
  view: "month" | "week";
  anchorDate: string;
  rangeStart: string;
  rangeEnd: string;
  days: StudyDaySummary[];
  tasks: StudyTask[];
}

export interface DailyPlannerResponse {
  date: string;
  summary: StudyDaySummary;
  tasks: StudyTask[];
  deadlines: StudyDeadlineItem[];
  sessions: StudySession[];
}

export interface SaveTaskPayload {
  title: string;
  description?: string;
  courseId?: string | null;
  competencyId?: string | null;
  scheduledDate: string;
  startTime?: string | null;
  endTime?: string | null;
  estimatedDuration: number;
  priority: StudyTaskPriority;
  status: StudyTaskStatus;
  notes?: string;
}

export interface SaveGoalPayload {
  title: string;
  description?: string;
  targetValue: number;
  currentValue?: number;
  unit: string;
  startDate: string;
  targetDate: string;
}

async function readJsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || fallback);
  }
  return data as T;
}

export async function fetchPlannerDashboard(): Promise<StudyDashboardSummary> {
  const res = await apiFetch("/api/v1/planner/dashboard");
  return readJsonOrThrow(res, "Failed to load study planner dashboard.");
}

export async function fetchCalendarView(view: "month" | "week", date: string): Promise<CalendarViewResponse> {
  const params = new URLSearchParams({ view, date });
  const res = await apiFetch(`/api/v1/planner/calendar?${params.toString()}`);
  return readJsonOrThrow(res, "Failed to load calendar.");
}

export async function fetchDailyPlanner(date: string): Promise<DailyPlannerResponse> {
  const res = await apiFetch(`/api/v1/planner/daily?date=${encodeURIComponent(date)}`);
  return readJsonOrThrow(res, "Failed to load daily tasks.");
}

export async function createStudyTask(payload: SaveTaskPayload): Promise<{ task: StudyTask; warnings: StudyConflictWarning[] }> {
  const res = await apiFetch("/api/v1/planner/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, "Failed to create study task.");
}

export async function updateStudyTask(
  taskId: string,
  payload: Partial<SaveTaskPayload>
): Promise<{ task: StudyTask; warnings: StudyConflictWarning[] }> {
  const res = await apiFetch(`/api/v1/planner/tasks/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, "Failed to update study task.");
}

export async function toggleStudyTaskComplete(taskId: string, completed?: boolean): Promise<{ task: StudyTask }> {
  const res = await apiFetch(`/api/v1/planner/tasks/${encodeURIComponent(taskId)}/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(completed === undefined ? {} : { completed }),
  });
  return readJsonOrThrow(res, "Failed to toggle task completion.");
}

export async function deleteStudyTask(taskId: string): Promise<void> {
  const res = await apiFetch(`/api/v1/planner/tasks/${encodeURIComponent(taskId)}`, {
    method: "DELETE",
  });
  await readJsonOrThrow(res, "Failed to delete study task.");
}

export async function clearTasksForDate(date: string): Promise<{ removedCount: number }> {
  const res = await apiFetch(`/api/v1/planner/tasks?date=${encodeURIComponent(date)}`, {
    method: "DELETE",
  });
  return readJsonOrThrow(res, "Failed to clear tasks for this date.");
}

export async function fetchStudyGoals(): Promise<{ goals: StudyGoal[] }> {
  const res = await apiFetch("/api/v1/planner/goals");
  return readJsonOrThrow(res, "Failed to load study goals.");
}

export async function createStudyGoal(payload: SaveGoalPayload): Promise<{ goal: StudyGoal }> {
  const res = await apiFetch("/api/v1/planner/goals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, "Failed to create study goal.");
}

export async function updateStudyGoal(goalId: string, payload: Partial<SaveGoalPayload>): Promise<{ goal: StudyGoal }> {
  const res = await apiFetch(`/api/v1/planner/goals/${encodeURIComponent(goalId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, "Failed to update study goal.");
}

export async function deleteStudyGoal(goalId: string): Promise<void> {
  const res = await apiFetch(`/api/v1/planner/goals/${encodeURIComponent(goalId)}`, {
    method: "DELETE",
  });
  await readJsonOrThrow(res, "Failed to delete study goal.");
}

export async function logStudySession(payload: {
  taskId?: string;
  courseId?: string;
  competencyId?: string;
  startedAt: string;
  endedAt: string;
  actualDuration?: number;
  completionStatus: StudySessionStatus;
  markTaskCompleted?: boolean;
}): Promise<{ session: StudySession; updatedTask?: StudyTask }> {
  const res = await apiFetch("/api/v1/planner/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, "Failed to record study session.");
}

export async function fetchStudyDeadlines(): Promise<{ deadlines: StudyDeadlineItem[] }> {
  const res = await apiFetch("/api/v1/planner/deadlines");
  return readJsonOrThrow(res, "Failed to load deadlines.");
}

export async function fetchStudyAnalytics(rangeDays = 365): Promise<StudyAnalyticsSummary> {
  const res = await apiFetch(`/api/v1/planner/analytics?rangeDays=${rangeDays}`);
  return readJsonOrThrow(res, "Failed to load study analytics.");
}

export async function fetchRecommendations(): Promise<{ recommendations: StudyRecommendation[]; method: "rule_based" }> {
  const res = await apiFetch("/api/v1/planner/recommendations");
  return readJsonOrThrow(res, "Failed to load study recommendations.");
}

export async function generateStudyPlan(payload: {
  startDate: string;
  days: number;
  minutesPerDay: number;
  apply: boolean;
}): Promise<{ plan: SuggestedPlanTask[]; createdTasks: StudyTask[]; method: "rule_based" }> {
  const res = await apiFetch("/api/v1/planner/generate-plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, "Failed to generate study plan.");
}

export async function fetchStudyReminders(): Promise<{ reminders: StudyReminder[]; unreadCount: number }> {
  const res = await apiFetch("/api/v1/planner/reminders");
  return readJsonOrThrow(res, "Failed to load reminders.");
}

export async function dismissStudyReminder(id: string): Promise<void> {
  const res = await apiFetch(`/api/v1/planner/reminders/${encodeURIComponent(id)}/dismiss`, {
    method: "POST",
  });
  await readJsonOrThrow(res, "Failed to dismiss reminder.");
}

export async function markAllRemindersRead(): Promise<void> {
  const res = await apiFetch("/api/v1/planner/reminders/read-all", {
    method: "POST",
  });
  await readJsonOrThrow(res, "Failed to mark reminders as read.");
}

// Teacher endpoints
export async function fetchTeacherStudyOverview(): Promise<TeacherClassStudyOverview> {
  const res = await apiFetch("/api/v1/teacher/planner/overview");
  return readJsonOrThrow(res, "Failed to load class study overview.");
}

export async function fetchTeacherStudentStudySummary(studentId: string): Promise<{
  student: { id: string; name: string; email?: string };
  dashboard: StudyDashboardSummary;
  analytics: StudyAnalyticsSummary;
  tasks: TeacherSafeStudyTask[];
  goals: StudyGoal[];
}> {
  const res = await apiFetch(`/api/v1/teacher/planner/students/${encodeURIComponent(studentId)}`);
  return readJsonOrThrow(res, "Failed to load student study summary.");
}

export async function assignTeacherStudyTask(payload: {
  studentIds?: string[];
  assignToAll?: boolean;
  task: SaveTaskPayload;
}): Promise<{ createdCount: number; createdTasks: TeacherSafeStudyTask[] }> {
  const res = await apiFetch("/api/v1/teacher/planner/recommend-task", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, "Failed to assign study task.");
}

export async function suggestTeacherSchedule(payload: {
  studentId: string;
  startDate: string;
  days: number;
  minutesPerDay: number;
  apply: boolean;
}): Promise<{ plan: SuggestedPlanTask[]; createdTasks: TeacherSafeStudyTask[]; method: "rule_based" }> {
  const res = await apiFetch("/api/v1/teacher/planner/suggest-schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res, "Failed to generate suggested schedule.");
}
