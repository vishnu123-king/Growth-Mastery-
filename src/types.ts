export type UserRole = 'admin' | 'teacher' | 'student';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  learningPreferences?: string;
  createdAt: string;
  passwordHash?: string;
  disabled?: boolean;
  featuresDisabled?: string[];
  enrolledCourseIds?: string[];
  authUserId?: string;
  legacyUserId?: string;
  pendingClaimRole?: UserRole;
  pendingClaimLegacyId?: string;
  emailVerified?: boolean;
  image?: string;
  headline?: string;
  bio?: string;
  location?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  qualifications?: string[];
  achievements?: string[];
  specializations?: string[];
  department?: string;
  experienceYears?: number;
}

export interface StudentProfile {
  id: string;
  userId: string;
  name: string;
  learningPreferences: string;
  createdAt: string;
  updatedAt: string;
}

export interface CourseSyllabusModule {
  topicName: string;
  summary: string;
  learningObjectives?: string[];
  resourceTitle?: string;
  resourceDescription?: string;
  questions?: Array<{
    questionText: string;
    questionType?: 'mcq' | 'fill_blank';
    options: string[];
    correctAnswer: string;
    acceptedAnswers?: string[];
    explanation: string;
    difficulty?: 'beginner' | 'intermediate' | 'advanced';
  }>;
}

export interface LearningDomain {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  deadline?: string;
  instructor?: string;
  instructorId?: string;
  status?: 'active' | 'archived';
  enrolledStudentsCount?: number;
  assignedStudentIds?: string[];
  studentId?: string;
  topics?: string[];
  syllabusModules?: CourseSyllabusModule[];
  appliedToAll?: boolean;
  aiGenerated?: boolean;
  resources?: LearningResource[];
}

export interface Competency {
  id: string;
  domainId: string;
  name: string;
  description: string;
  parentId?: string;
}

export interface Question {
  id: string;
  assessmentId: string;
  competencyId: string;
  questionText: string;
  questionType: 'mcq' | 'fill_blank';
  options: string[];
  correctAnswer: string;
  acceptedAnswers?: string[];
  explanation: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
}

export interface AssessmentTemplate {
  id: string;
  domainId: string;
  title: string;
  description: string;
  timeLimitMinutes: number;
  deadline?: string;
  proctoringStrict: boolean;
  questions: Question[];
  createdBy?: string;
  createdById?: string;
  createdAt: string;
  isPublished: boolean;
  assignedStudentIds?: string[]; // specific student assignments, or empty for course-wide
}

export interface Answer {
  id: string;
  assessmentId: string;
  questionId: string;
  studentAnswer: string;
  isCorrect: boolean;
  answeredAt: string;
}

export interface Assessment {
  id: string;
  templateId?: string;
  title?: string;
  studentId: string;
  domainId: string;
  status: 'started' | 'completed';
  startedAt: string;
  submittedAt?: string;
  questions: Question[];
  answers: Record<string, string>;
  score?: number;
  aiProvider?: string;
  aiModel?: string;
  generationTimestamp?: string;
  promptVersion?: string;
  timeLimitMinutes?: number;
  deadline?: string;
  autoSubmittedReason?: string;
}

export interface AssessmentResult {
  id: string;
  assessmentId: string;
  studentId: string;
  overallScore: number;
  completedAt: string;
  topicBreakdown: Record<string, {
    competencyId: string;
    competencyName: string;
    correct: number;
    total: number;
    percentage: number;
  }>;
  autoSubmittedReason?: string;
  assessment?: Assessment;
}

export interface SkillGap {
  id: string;
  studentId: string;
  competencyId: string;
  competencyName: string;
  domainId: string;
  score: number;
  level: 'Weak' | 'Moderate' | 'Strong';
  priority: 'High' | 'Medium' | 'Low';
  reason: string;
  updatedAt: string;
}

export interface LearningResource {
  id: string;
  title: string;
  description: string;
  resourceType: 'article' | 'video' | 'documentation' | 'tutorial';
  source: string;
  url: string;
  domainId: string;
  competencyId: string;
  createdAt: string;
}

export interface Recommendation {
  id: string;
  studentId: string;
  competencyId: string;
  competencyName: string;
  resourceId?: string;
  customTitle?: string;
  customDescription?: string;
  customUrl?: string;
  reason: string;
  priority: 'High' | 'Medium' | 'Low';
  createdAt: string;
  completed?: boolean;
}

export interface Material {
  id: string;
  studentId: string;
  fileName: string;
  fileType: string;
  content: string;
  processingStatus: 'processing' | 'completed' | 'failed';
  createdAt: string;
}

export interface QuizQuestion {
  id: string;
  quizId: string;
  questionText: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface Quiz {
  id: string;
  studentId: string;
  materialId?: string;
  title: string;
  status: 'draft' | 'completed';
  createdAt: string;
  questions: QuizQuestion[];
  aiProvider?: string;
  aiModel?: string;
  generationTimestamp?: string;
  promptVersion?: string;
}

export interface QuizAttempt {
  id: string;
  quizId: string;
  studentId: string;
  score: number;
  answers: Record<string, string>;
  startedAt: string;
  completedAt: string;
  quiz?: Quiz;
}

export interface ProgressSummary {
  overallCompetency: number;
  topicScores: Array<{
    competencyId: string;
    competencyName: string;
    score: number;
    level: 'Weak' | 'Moderate' | 'Strong';
  }>;
  assessmentHistory: Array<{
    id: string;
    domainName: string;
    score: number;
    date: string;
  }>;
  quizHistory: Array<{
    id: string;
    quizTitle: string;
    score: number;
    date: string;
  }>;
  streakDays: number;
  completedResourcesCount: number;
}

export interface AIGenerationLog {
  id: string;
  studentId?: string;
  operation: 'QUESTION_GENERATION' | 'ANSWER_EVALUATION' | 'SKILL_GAP_ANALYSIS' | 'RECOMMENDATION_GENERATION' | 'QUIZ_GENERATION' | 'AI_TUTOR';
  provider: string;
  model: string;
  status: 'success' | 'failed';
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCost?: number;
  errorType?: string;
  createdAt: string;
}

export interface AITutorMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'model';
  content: string;
  timestamp: string;
}

export interface AITutorConversation {
  id: string;
  studentId: string;
  domainId?: string;
  competencyId?: string;
  title: string;
  createdAt: string;
  messages: AITutorMessage[];
}

export interface TutorMissedQuestionSummary {
  assessmentTitle: string;
  domainName: string;
  questionText: string;
  studentAnswer: string;
  correctAnswer: string;
  explanation?: string;
  competencyName?: string;
}

export interface TutorAssessmentSummary {
  id: string;
  title: string;
  domainId: string;
  domainName: string;
  score: number;
  totalQuestions: number;
  date: string;
  weakTopics: string[];
}

export interface StudentTutorContext {
  studentName: string;
  overallMastery: number;
  enrolledCourses: Array<{
    id: string;
    name: string;
    description?: string;
    topics: string[];
    competencies: string[];
  }>;
  assessmentHistory: TutorAssessmentSummary[];
  weakAreas: Array<{
    competencyId: string;
    competencyName: string;
    domainName: string;
    score: number;
    level: 'Weak' | 'Moderate' | 'Strong';
    priority: 'High' | 'Medium' | 'Low';
  }>;
  recentMistakes: TutorMissedQuestionSummary[];
  pendingRecommendations: Array<{
    id: string;
    title: string;
    competencyName: string;
    url?: string;
  }>;
}

export interface FreePracticeSource {
  id: string;
  name: string;
  category: string;
  description: string;
  url: string;
  difficulty: string;
  features: string[];
  cost: string;
  recommendedTopics: string[];
  iconType?: string;
  badge?: string;
  provider: string;
  interactive: boolean;
  requiresAccount: boolean;
}

export interface AIProviderPreset {
  id: string;
  name: string;
  defaultBaseUrl: string;
  defaultModel: string;
  recommendedModels: string[];
  requiresApiKey: boolean;
  description: string;
}

export interface AIConfigResponse {
  provider: string;
  model: string;
  baseUrl?: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  presets: Record<string, AIProviderPreset>;
}

export interface FeatureFlags {
  enableAIAssessments: boolean;
  enableAITutor: boolean;
  enableAIQuizStudio: boolean;
  enableStrictProctoring: boolean;
  enableFreePracticeSources: boolean;
  enableStudentRegistration: boolean;
  enablePeerDiscussions: boolean;
}

export interface StudentAssessmentReport {
  student: User;
  assessmentCount: number;
  averageScore: number;
  lastAssessmentDate?: string;
  weakTopicsCount: number;
  strongTopicsCount: number;
  enrolledCourses?: string[];
  topicBreakdowns?: Array<{
    competencyName: string;
    domainName?: string;
    score: number;
  }>;
  attempts: Array<{
    assessment: Assessment;
    result?: AssessmentResult;
  }>;
}

export type MasteryClassification =
  | 'Not Assessed'
  | 'Needs Support'
  | 'Developing'
  | 'Mastered';

export type MasteryTrendDirection = 'improving' | 'declining' | 'stable' | 'none';

export type BadgeId =
  | 'first_signal'
  | 'skill_explorer'
  | 'foundation_builder'
  | 'domain_specialist'
  | 'precision_ace'
  | 'phoenix_rise'
  | 'consistent_learner'
  | 'mastery_crown';

export type BadgeTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export interface CompetencyObservation {
  resultId: string;
  assessmentId: string;
  assessmentTitle?: string;
  domainId: string;
  competencyId: string;
  competencyName: string;
  correct: number;
  total: number;
  percentage: number;
  completedAt: string;
}

export interface CompetencyMastery {
  competencyId: string;
  competencyName: string;
  competencyDescription: string;
  domainId: string;
  domainName: string;
  classification: MasteryClassification;
  masteryScore: number | null;
  latestScore: number | null;
  previousScore: number | null;
  scoreDelta: number | null;
  trend: MasteryTrendDirection;
  attemptCount: number;
  windowCount: number;
  totalQuestionsEvaluated: number;
  totalCorrectInWindow: number;
  totalQuestionsAllTime: number;
  lastAssessedAt: string | null;
  observations: CompetencyObservation[];
  recommendedAction: string;
}

export interface DomainMastery {
  domainId: string;
  domainName: string;
  domainDescription: string;
  masteryScore: number | null;
  classification: MasteryClassification;
  totalCompetencies: number;
  assessedCompetencies: number;
  masteredCount: number;
  developingCount: number;
  needsSupportCount: number;
  notAssessedCount: number;
  coveragePercentage: number;
  totalQuestionsEvaluated: number;
  totalCorrectInWindow: number;
  competencies: CompetencyMastery[];
}

export interface MasteryAssessmentHistoryItem {
  assessmentId: string;
  resultId: string;
  title: string;
  domainId: string;
  domainName: string;
  overallScore: number;
  totalQuestions: number;
  correctCount: number;
  completedAt: string;
  autoSubmittedReason?: string;
}

export interface MasterySummary {
  overallMastery: number | null;
  overallClassification: MasteryClassification;
  overallTrend: MasteryTrendDirection;
  averageImprovementDelta: number | null;
  totalCompetencies: number;
  assessedCompetencies: number;
  masteredCount: number;
  developingCount: number;
  needsSupportCount: number;
  notAssessedCount: number;
  coveragePercentage: number;
  completedAssessmentsCount: number;
  distinctAssessmentDaysCount: number;
  totalQuestionsEvaluated: number;
  lastAssessedAt: string | null;
  observationWindowSize: number;
}

export interface BadgeDefinition {
  id: BadgeId;
  code: string;
  name: string;
  shortLabel: string;
  description: string;
  criteriaText: string;
  criteriaVersion: string;
  tier: BadgeTier;
  category: 'milestone' | 'breadth' | 'mastery' | 'precision' | 'growth' | 'consistency';
  targetValue: number;
  accentColor: string;
}

export interface BadgeStatusItem extends BadgeDefinition {
  earned: boolean;
  earnedAt: string | null;
  evidenceSummary: string | null;
  evidence: Record<string, unknown> | null;
  progressCurrent: number;
  progressTarget: number;
  progressPercent: number;
}

export interface MasteryRecommendedFocus {
  competencyId: string;
  competencyName: string;
  domainId: string;
  domainName: string;
  masteryScore: number | null;
  classification: MasteryClassification;
  trend: MasteryTrendDirection;
  reason: string;
  action: string;
}

export interface StudentMasteryProfile {
  student: {
    id: string;
    name: string;
    email: string;
    role: string;
    enrolledCourseIds: string[];
    createdAt?: string;
  };
  summary: MasterySummary;
  domains: DomainMastery[];
  competencies: CompetencyMastery[];
  assessmentHistory: MasteryAssessmentHistoryItem[];
  badges: BadgeStatusItem[];
  earnedBadgesCount: number;
  totalBadgesCount: number;
  recommendedFocus: MasteryRecommendedFocus[];
  generatedAt: string;
}

export type TeacherBadgeId =
  | 'curriculum_architect'
  | 'assessment_builder'
  | 'mentor_guide'
  | 'grading_steward'
  | 'verified_faculty'
  | 'master_educator';

export interface ProfileBadgeItem {
  id: TeacherBadgeId;
  name: string;
  tier: BadgeTier;
  description: string;
  criteriaText: string;
  earned: boolean;
  evidenceSummary: string;
  progressCurrent: number;
  progressTarget: number;
  progressPercent: number;
}

export interface StudentCompletedCourseSummary {
  domainId: string;
  domainName: string;
  instructor?: string;
  instructorId?: string;
  attemptsCount: number;
  bestScore: number;
  masteryScore: number | null;
  lastCompletedAt: string;
}

export interface TeacherCourseSummary {
  domainId: string;
  domainName: string;
  description: string;
  status?: 'active' | 'archived';
  enrolledCount: number;
  publishedExamsCount: number;
}

export interface UpdateOwnProfileInput {
  headline?: string;
  bio?: string;
  location?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  department?: string;
  experienceYears?: number;
  qualifications?: string[];
  achievements?: string[];
  specializations?: string[];
}

export interface PublicUserProfile {
  id: string;
  name: string;
  role: UserRole;
  email?: string;
  createdAt: string;
  headline: string;
  bio: string;
  location: string;
  githubUrl: string;
  linkedinUrl: string;
  isOwnProfile: boolean;
  studentData?: {
    enrolledCoursesCount: number;
    coursesCompletedCount: number;
    completedCourses: StudentCompletedCourseSummary[];
    assessmentsCompletedCount: number;
    assessments: MasteryAssessmentHistoryItem[];
    badges: BadgeStatusItem[];
    earnedBadgesCount: number;
    totalBadgesCount: number;
    mastery: StudentMasteryProfile;
  };
  teacherData?: {
    department: string;
    experienceYears?: number;
    qualifications: string[];
    achievements: string[];
    specializations: string[];
    coursesTaught: TeacherCourseSummary[];
    badges: ProfileBadgeItem[];
    earnedBadgesCount: number;
    totalBadgesCount: number;
    stats: {
      coursesLedCount: number;
      publishedExamsCount: number;
      studentsReachedCount: number;
      gradedSubmissionsCount: number;
    };
  };
}

export interface ProfileDirectoryEntry {
  id: string;
  name: string;
  role: UserRole;
  headline: string;
  department?: string;
  location: string;
  githubUrl: string;
  linkedinUrl: string;
  earnedBadgesCount: number;
  primaryMetricLabel: string;
  primaryMetricValue: string;
  secondaryMetricLabel: string;
  secondaryMetricValue: string;
}

// ==================== SMART STUDY PLANNER ====================

export type StudyTaskPriority = "Low" | "Medium" | "High";
export type StudyTaskStatus = "Not Started" | "In Progress" | "Completed";
export type StudyTaskSource = "personal" | "teacher_recommended";
export type StudyGoalStatus = "active" | "completed" | "overdue";
export type StudySessionStatus = "completed" | "partial" | "stopped";
export type StudyReminderType =
  | "upcoming_task"
  | "overdue_task"
  | "goal_deadline"
  | "course_deadline"
  | "assessment_deadline";

export interface StudyTask {
  id: string;
  studentId: string;
  title: string;
  description: string;
  courseId?: string;
  courseName?: string;
  competencyId?: string;
  competencyName?: string;
  scheduledDate: string; // YYYY-MM-DD
  startTime?: string; // HH:MM (24h)
  endTime?: string; // HH:MM (24h)
  estimatedDuration: number; // minutes > 0
  priority: StudyTaskPriority;
  status: StudyTaskStatus;
  notes?: string; // Private to student — stripped from teacher views
  sourceType: StudyTaskSource;
  assignedById?: string;
  assignedByName?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type TeacherSafeStudyTask = Omit<StudyTask, "notes">;

export interface StudyGoal {
  id: string;
  studentId: string;
  title: string;
  description: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  startDate: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DD
  status: StudyGoalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StudySession {
  id: string;
  studentId: string;
  taskId?: string;
  taskTitle?: string;
  courseId?: string;
  competencyId?: string;
  startedAt: string; // ISO
  endedAt: string; // ISO
  sessionDate: string; // YYYY-MM-DD
  actualDuration: number; // minutes > 0
  completionStatus: StudySessionStatus;
  createdAt: string;
}

export interface StudyReminder {
  id: string;
  studentId: string;
  reminderKey: string; // Deterministic dedupe key
  type: StudyReminderType;
  title: string;
  message: string;
  dueDate: string; // YYYY-MM-DD
  severity: "info" | "warning" | "urgent";
  referenceId?: string;
  read: boolean;
  dismissed: boolean;
  createdAt: string;
}

export interface StudyDeadlineItem {
  id: string;
  source: "course" | "assessment_template" | "active_assessment" | "study_task" | "study_goal";
  title: string;
  subtitle?: string;
  dueDate: string; // YYYY-MM-DD
  daysRemaining: number;
  overdue: boolean;
  priority: StudyTaskPriority;
  courseId?: string;
  completed?: boolean;
}

export interface StudyConflictWarning {
  type: "time_overlap" | "daily_overload" | "large_task";
  message: string;
  conflictingTaskIds?: string[];
  suggestedMinutesPerSession?: number;
}

export interface StudyRecommendation {
  id: string;
  category:
    | "next_task"
    | "approaching_deadline"
    | "overdue_task"
    | "open_slot"
    | "split_task"
    | "weekly_progress"
    | "streak"
    | "goal_reminder"
    | "overload_warning"
    | "prioritize_deadline";
  title: string;
  description: string;
  severity: "info" | "warning" | "success";
  actionLabel?: string;
  targetDate?: string;
  taskId?: string;
  goalId?: string;
  suggestedSlot?: { date: string; startTime: string; endTime: string };
}

export interface StudyDaySummary {
  date: string; // YYYY-MM-DD
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  overdueTasks: number;
  plannedMinutes: number;
  actualMinutes: number;
  completionRate: number; // 0-100
  sessionsCount: number;
  hasDeadline: boolean;
  overloadWarning: boolean;
}

export interface LearningHeatmapDay {
  date: string; // YYYY-MM-DD
  sessionsCount: number;
  completedTasksCount: number;
  assessmentsCount: number;
  studyMinutes: number;
  totalActivity: number;
  intensity: 0 | 1 | 2 | 3 | 4;
}

export interface StudyAnalyticsDailyPoint {
  date: string;
  label: string;
  plannedMinutes: number;
  actualMinutes: number;
  completedTasks: number;
  totalTasks: number;
}

export interface StudyAnalyticsSummary {
  rangeDays: number;
  totalSessionsLastYear: number;
  totalStudyMinutesLast30Days: number;
  totalStudyMinutesThisWeek: number;
  tasksCompletedThisWeek: number;
  tasksMissedCount: number;
  overallCompletionRate: number;
  consistencyRate: number; // % of last 30 days with activity
  currentStreakDays: number;
  longestStreakDays: number;
  dailySeries: StudyAnalyticsDailyPoint[];
  heatmap: LearningHeatmapDay[];
}

export interface StudyDashboardSummary {
  today: string;
  todayTotalTasks: number;
  todayCompletedTasks: number;
  todayPendingTasks: number;
  todayPlannedMinutes: number;
  todayActualMinutes: number;
  todayCompletionRate: number;
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  overdueTasks: number;
  weeklyCompletionRate: number;
  weeklyPlannedMinutes: number;
  weeklyActualMinutes: number;
  currentStreakDays: number;
  longestStreakDays: number;
  activeGoalsCount: number;
  completedGoalsCount: number;
  upcomingDeadlinesCount: number;
  unreadRemindersCount: number;
  recommendations: StudyRecommendation[];
  upcomingDeadlines: StudyDeadlineItem[];
}

export interface SuggestedPlanTask {
  title: string;
  description: string;
  courseId?: string;
  courseName?: string;
  competencyId?: string;
  competencyName?: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  estimatedDuration: number;
  priority: StudyTaskPriority;
  reason: string;
}

export interface TeacherStudentStudySummary {
  studentId: string;
  studentName: string;
  studentEmail?: string;
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  overdueTasks: number;
  completionRate: number;
  weeklyStudyMinutes: number;
  currentStreakDays: number;
  lastActiveDate: string | null;
  activeGoalsCount: number;
  missedActivityFlag: boolean;
  teacherRecommendedCount: number;
}

export interface TeacherClassStudyOverview {
  totalStudents: number;
  activeStudentsThisWeek: number;
  averageCompletionRate: number;
  totalWeeklyStudyMinutes: number;
  studentsNeedingAttentionCount: number;
  students: TeacherStudentStudySummary[];
  upcomingDeadlines: StudyDeadlineItem[];
}
