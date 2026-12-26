export type MasteryClassification =
  | "Not Assessed"
  | "Needs Support"
  | "Developing"
  | "Mastered";

export type MasteryTrendDirection = "improving" | "declining" | "stable" | "none";

export type BadgeId =
  | "first_signal"
  | "skill_explorer"
  | "foundation_builder"
  | "domain_specialist"
  | "precision_ace"
  | "phoenix_rise"
  | "consistent_learner"
  | "mastery_crown";

export type BadgeTier = "bronze" | "silver" | "gold" | "platinum";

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
  category: "milestone" | "breadth" | "mastery" | "precision" | "growth" | "consistency";
  targetValue: number;
  accentColor: string;
}

export interface EarnedBadgeRecord {
  id: string;
  studentId: string;
  badgeId: BadgeId;
  earnedAt: string;
  criteriaVersion: string;
  evidenceSummary: string;
  evidence: Record<string, unknown>;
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

export interface StudentMasterySnapshot {
  studentId: string;
  overallMastery: number | null;
  overallClassification: MasteryClassification;
  assessedCompetencies: number;
  masteredCount: number;
  developingCount: number;
  needsSupportCount: number;
  completedAssessmentsCount: number;
  earnedBadgesCount: number;
  updatedAt: string;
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

export interface MasteryComputationResult {
  summary: MasterySummary;
  domains: DomainMastery[];
  competencies: CompetencyMastery[];
  assessmentHistory: MasteryAssessmentHistoryItem[];
  observationsByCompetency: Map<string, CompetencyObservation[]>;
  distinctAssessmentDays: string[];
  recommendedFocus: MasteryRecommendedFocus[];
}
