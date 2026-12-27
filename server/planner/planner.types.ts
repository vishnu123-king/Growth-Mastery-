export type {
  StudyTaskPriority,
  StudyTaskStatus,
  StudyTaskSource,
  StudyGoalStatus,
  StudySessionStatus,
  StudyReminderType,
  StudyTask,
  TeacherSafeStudyTask,
  StudyGoal,
  StudySession,
  StudyReminder,
  StudyDeadlineItem,
  StudyConflictWarning,
  StudyRecommendation,
  StudyDaySummary,
  LearningHeatmapDay,
  StudyAnalyticsDailyPoint,
  StudyAnalyticsSummary,
  StudyDashboardSummary,
  SuggestedPlanTask,
  TeacherStudentStudySummary,
  TeacherClassStudyOverview,
} from "../../src/types";

export class PlannerValidationError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "PlannerValidationError";
    this.statusCode = statusCode;
  }
}

export class PlannerAccessError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = "PlannerAccessError";
    this.statusCode = statusCode;
  }
}

export interface CreateStudyTaskInput {
  title: string;
  description?: string;
  courseId?: string;
  competencyId?: string;
  scheduledDate: string;
  startTime?: string;
  endTime?: string;
  estimatedDuration: number;
  priority?: "Low" | "Medium" | "High";
  status?: "Not Started" | "In Progress" | "Completed";
  notes?: string;
}

export interface UpdateStudyTaskInput {
  title?: string;
  description?: string;
  courseId?: string | null;
  competencyId?: string | null;
  scheduledDate?: string;
  startTime?: string | null;
  endTime?: string | null;
  estimatedDuration?: number;
  priority?: "Low" | "Medium" | "High";
  status?: "Not Started" | "In Progress" | "Completed";
  notes?: string;
}

export interface CreateStudyGoalInput {
  title: string;
  description?: string;
  targetValue: number;
  currentValue?: number;
  unit: string;
  startDate: string;
  targetDate: string;
}

export interface UpdateStudyGoalInput {
  title?: string;
  description?: string;
  targetValue?: number;
  currentValue?: number;
  unit?: string;
  startDate?: string;
  targetDate?: string;
  status?: "active" | "completed" | "overdue";
}

export interface LogStudySessionInput {
  taskId?: string;
  courseId?: string;
  competencyId?: string;
  startedAt: string;
  endedAt: string;
  actualDuration?: number;
  completionStatus: "completed" | "partial" | "stopped";
  markTaskCompleted?: boolean;
}
