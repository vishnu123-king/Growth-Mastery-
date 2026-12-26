import type { Assessment, AssessmentResult, Competency, LearningDomain } from "../../src/types";
import type {
  CompetencyMastery,
  CompetencyObservation,
  DomainMastery,
  MasteryAssessmentHistoryItem,
  MasteryClassification,
  MasteryComputationResult,
  MasteryRecommendedFocus,
  MasterySummary,
  MasteryTrendDirection,
} from "./mastery.types";

export const OBSERVATION_WINDOW_SIZE = 5;

export function classifyMastery(score: number | null): MasteryClassification {
  if (score === null || !Number.isFinite(score)) return "Not Assessed";
  if (score < 50) return "Needs Support";
  if (score < 80) return "Developing";
  return "Mastered";
}

export function computeTrendDirection(delta: number | null): MasteryTrendDirection {
  if (delta === null || !Number.isFinite(delta)) return "none";
  if (delta > 0) return "improving";
  if (delta < 0) return "declining";
  return "stable";
}

function toValidIsoDate(input: string | undefined): string | null {
  if (!input || typeof input !== "string") return null;
  const ts = Date.parse(input);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts).toISOString();
}

export function toCalendarDayKey(isoDate: string): string {
  return new Date(isoDate).toISOString().slice(0, 10);
}

export function isValidObservationCounts(correct: unknown, total: unknown): boolean {
  if (typeof correct !== "number" || typeof total !== "number") return false;
  if (!Number.isFinite(correct) || !Number.isFinite(total)) return false;
  if (total <= 0) return false;
  if (correct < 0 || correct > total) return false;
  return true;
}

function buildRecommendedAction(
  classification: MasteryClassification,
  trend: MasteryTrendDirection,
  competencyName: string
): string {
  if (classification === "Not Assessed") {
    return `Complete a diagnostic assessment covering ${competencyName} to establish a mastery baseline.`;
  }
  if (classification === "Needs Support") {
    return trend === "improving"
      ? `Momentum is building in ${competencyName}. Review core lessons and attempt another short practice set.`
      : `Prioritize foundational review and remediation resources for ${competencyName}, then retake an assessment.`;
  }
  if (classification === "Developing") {
    return trend === "declining"
      ? `Recent performance dipped in ${competencyName}. Revisit missed question explanations before the next exam.`
      : `Practice applied questions in ${competencyName} to advance from Developing to Mastered (80%+).`;
  }
  return trend === "declining"
    ? `Mastery remains strong in ${competencyName}, though recent scores edged down. Schedule a quick refresher.`
    : `Maintain mastery in ${competencyName} with periodic spaced review and advanced challenges.`;
}

export interface MasteryCalculationInput {
  domains: LearningDomain[];
  competencies: Competency[];
  assessments: Assessment[];
  results: AssessmentResult[];
}

export function calculateStudentMastery(input: MasteryCalculationInput): MasteryComputationResult {
  const domainMap = new Map<string, LearningDomain>();
  for (const d of input.domains || []) {
    domainMap.set(d.id, d);
  }

  const competencyMap = new Map<string, Competency>();
  for (const c of input.competencies || []) {
    competencyMap.set(c.id, c);
  }

  const assessmentById = new Map<string, Assessment>();
  for (const a of input.assessments || []) {
    if (a && a.id) {
      assessmentById.set(a.id, a);
    }
  }

  // Deduplicate completed results by assessmentId (keep latest valid record if duplicated)
  const validResults: Array<{
    result: AssessmentResult;
    assessment?: Assessment;
    completedAt: string;
    ts: number;
  }> = [];
  const seenAssessmentIds = new Set<string>();

  const candidateResults = [...(input.results || [])].sort((a, b) => {
    const ta = Date.parse(a?.completedAt || "") || 0;
    const tb = Date.parse(b?.completedAt || "") || 0;
    if (ta !== tb) return tb - ta;
    return String(b?.id || "").localeCompare(String(a?.id || ""));
  });

  for (const result of candidateResults) {
    if (!result || !result.assessmentId) continue;
    if (seenAssessmentIds.has(result.assessmentId)) continue;

    const linkedAssessment = assessmentById.get(result.assessmentId);
    // Skip results tied to assessments that are not completed
    if (linkedAssessment && linkedAssessment.status !== "completed") continue;

    const validIso = toValidIsoDate(result.completedAt || linkedAssessment?.submittedAt);
    if (!validIso) continue;

    seenAssessmentIds.add(result.assessmentId);
    validResults.push({
      result,
      assessment: linkedAssessment,
      completedAt: validIso,
      ts: Date.parse(validIso),
    });
  }

  // Sort chronologically ascending (oldest -> newest) for deterministic windows and trends
  validResults.sort((a, b) => {
    if (a.ts !== b.ts) return a.ts - b.ts;
    return String(a.result.assessmentId).localeCompare(String(b.result.assessmentId));
  });

  const observationsByCompetency = new Map<string, CompetencyObservation[]>();
  const distinctDaysSet = new Set<string>();
  const assessmentHistory: MasteryAssessmentHistoryItem[] = [];

  for (const entry of validResults) {
    const { result, assessment, completedAt } = entry;
    distinctDaysSet.add(toCalendarDayKey(completedAt));

    let totalQuestionsInResult = 0;
    let totalCorrectInResult = 0;
    const breakdownEntries = Object.entries(result.topicBreakdown || {});

    for (const [keyCompId, tb] of breakdownEntries) {
      if (!tb) continue;
      const competencyId = String(tb.competencyId || keyCompId || "").trim();
      if (!competencyId) continue;
      if (!isValidObservationCounts(tb.correct, tb.total)) continue;

      const compMeta = competencyMap.get(competencyId);
      const resolvedDomainId = compMeta?.domainId || assessment?.domainId || "unknown-domain";
      const resolvedCompName = compMeta?.name || tb.competencyName || "Core Competency";

      const percentage = Math.round((tb.correct / tb.total) * 100);
      totalQuestionsInResult += tb.total;
      totalCorrectInResult += tb.correct;

      const obs: CompetencyObservation = {
        resultId: result.id,
        assessmentId: result.assessmentId,
        assessmentTitle: assessment?.title,
        domainId: resolvedDomainId,
        competencyId,
        competencyName: resolvedCompName,
        correct: tb.correct,
        total: tb.total,
        percentage,
        completedAt,
      };

      const existingList = observationsByCompetency.get(competencyId) || [];
      existingList.push(obs);
      observationsByCompetency.set(competencyId, existingList);

      // Register competencies observed in historical assessments even if removed from seed list
      if (!competencyMap.has(competencyId)) {
        competencyMap.set(competencyId, {
          id: competencyId,
          domainId: resolvedDomainId,
          name: resolvedCompName,
          description: "Competency evaluated in completed assessment history.",
        });
      }
      if (!domainMap.has(resolvedDomainId)) {
        domainMap.set(resolvedDomainId, {
          id: resolvedDomainId,
          name: resolvedDomainId === "unknown-domain" ? "General Curriculum" : resolvedDomainId,
          description: "Learning domain derived from completed assessment history.",
          createdAt: completedAt,
        });
      }
    }

    const domainId = assessment?.domainId || "unknown-domain";
    const domainName = domainMap.get(domainId)?.name || "Curriculum Assessment";
    const computedOverall =
      totalQuestionsInResult > 0
        ? Math.round((totalCorrectInResult / totalQuestionsInResult) * 100)
        : Number.isFinite(result.overallScore)
        ? Math.max(0, Math.min(100, Math.round(result.overallScore)))
        : 0;

    assessmentHistory.push({
      assessmentId: result.assessmentId,
      resultId: result.id,
      title: assessment?.title || `${domainName} Diagnostic`,
      domainId,
      domainName,
      overallScore: computedOverall,
      totalQuestions: totalQuestionsInResult || assessment?.questions?.length || 0,
      correctCount: totalCorrectInResult,
      completedAt,
      autoSubmittedReason: result.autoSubmittedReason || assessment?.autoSubmittedReason,
    });
  }

  // Compute competency-level mastery using latest 5 valid observations
  const competencyMasteries: CompetencyMastery[] = [];
  for (const comp of competencyMap.values()) {
    const allObs = observationsByCompetency.get(comp.id) || [];
    const domainName = domainMap.get(comp.domainId)?.name || "General Curriculum";

    if (allObs.length === 0) {
      competencyMasteries.push({
        competencyId: comp.id,
        competencyName: comp.name,
        competencyDescription: comp.description || "",
        domainId: comp.domainId,
        domainName,
        classification: "Not Assessed",
        masteryScore: null,
        latestScore: null,
        previousScore: null,
        scoreDelta: null,
        trend: "none",
        attemptCount: 0,
        windowCount: 0,
        totalQuestionsEvaluated: 0,
        totalCorrectInWindow: 0,
        totalQuestionsAllTime: 0,
        lastAssessedAt: null,
        observations: [],
        recommendedAction: buildRecommendedAction("Not Assessed", "none", comp.name),
      });
      continue;
    }

    const windowObs = allObs.slice(-OBSERVATION_WINDOW_SIZE);
    const totalCorrectInWindow = windowObs.reduce((sum, o) => sum + o.correct, 0);
    const totalQuestionsEvaluated = windowObs.reduce((sum, o) => sum + o.total, 0);
    const totalQuestionsAllTime = allObs.reduce((sum, o) => sum + o.total, 0);

    const masteryScore =
      totalQuestionsEvaluated > 0
        ? Math.round((totalCorrectInWindow / totalQuestionsEvaluated) * 100)
        : null;

    const latestObs = allObs[allObs.length - 1];
    const previousObs = allObs.length >= 2 ? allObs[allObs.length - 2] : null;
    const latestScore = latestObs.percentage;
    const previousScore = previousObs ? previousObs.percentage : null;
    const scoreDelta = previousScore !== null ? latestScore - previousScore : null;
    const trend = computeTrendDirection(scoreDelta);
    const classification = classifyMastery(masteryScore);

    competencyMasteries.push({
      competencyId: comp.id,
      competencyName: comp.name,
      competencyDescription: comp.description || "",
      domainId: comp.domainId,
      domainName,
      classification,
      masteryScore,
      latestScore,
      previousScore,
      scoreDelta,
      trend,
      attemptCount: allObs.length,
      windowCount: windowObs.length,
      totalQuestionsEvaluated,
      totalCorrectInWindow,
      totalQuestionsAllTime,
      lastAssessedAt: latestObs.completedAt,
      observations: allObs.slice(-10),
      recommendedAction: buildRecommendedAction(classification, trend, comp.name),
    });
  }

  // Group competencies by domain and calculate domain-level mastery
  const domainMasteries: DomainMastery[] = [];
  for (const domain of domainMap.values()) {
    const comps = competencyMasteries.filter((c) => c.domainId === domain.id);
    if (comps.length === 0) continue;

    const assessedComps = comps.filter((c) => c.masteryScore !== null);
    const masteredCount = comps.filter((c) => c.classification === "Mastered").length;
    const developingCount = comps.filter((c) => c.classification === "Developing").length;
    const needsSupportCount = comps.filter((c) => c.classification === "Needs Support").length;
    const notAssessedCount = comps.filter((c) => c.classification === "Not Assessed").length;

    const totalCorrect = assessedComps.reduce((sum, c) => sum + c.totalCorrectInWindow, 0);
    const totalQuestions = assessedComps.reduce((sum, c) => sum + c.totalQuestionsEvaluated, 0);

    const domainScore =
      totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : null;
    const coveragePercentage =
      comps.length > 0 ? Math.round((assessedComps.length / comps.length) * 100) : 0;

    domainMasteries.push({
      domainId: domain.id,
      domainName: domain.name,
      domainDescription: domain.description || "",
      masteryScore: domainScore,
      classification: classifyMastery(domainScore),
      totalCompetencies: comps.length,
      assessedCompetencies: assessedComps.length,
      masteredCount,
      developingCount,
      needsSupportCount,
      notAssessedCount,
      coveragePercentage,
      totalQuestionsEvaluated: totalQuestions,
      totalCorrectInWindow: totalCorrect,
      competencies: comps,
    });
  }

  // Overall student mastery (weighted across assessed competency windows — unassessed excluded)
  const assessedAll = competencyMasteries.filter((c) => c.masteryScore !== null);
  const totalOverallCorrect = assessedAll.reduce((sum, c) => sum + c.totalCorrectInWindow, 0);
  const totalOverallQuestions = assessedAll.reduce((sum, c) => sum + c.totalQuestionsEvaluated, 0);
  const overallMastery =
    totalOverallQuestions > 0 ? Math.round((totalOverallCorrect / totalOverallQuestions) * 100) : null;

  const deltas = assessedAll
    .map((c) => c.scoreDelta)
    .filter((d): d is number => d !== null && Number.isFinite(d));

  let averageImprovementDelta: number | null = null;
  if (deltas.length > 0) {
    averageImprovementDelta = Math.round(deltas.reduce((s, d) => s + d, 0) / deltas.length);
  } else if (assessmentHistory.length >= 2) {
    const latest = assessmentHistory[assessmentHistory.length - 1];
    const prev = assessmentHistory[assessmentHistory.length - 2];
    averageImprovementDelta = latest.overallScore - prev.overallScore;
  }

  const lastAssessedAt =
    assessmentHistory.length > 0
      ? assessmentHistory[assessmentHistory.length - 1].completedAt
      : null;

  const distinctAssessmentDays = Array.from(distinctDaysSet).sort();

  const summary: MasterySummary = {
    overallMastery,
    overallClassification: classifyMastery(overallMastery),
    overallTrend: computeTrendDirection(averageImprovementDelta),
    averageImprovementDelta,
    totalCompetencies: competencyMasteries.length,
    assessedCompetencies: assessedAll.length,
    masteredCount: competencyMasteries.filter((c) => c.classification === "Mastered").length,
    developingCount: competencyMasteries.filter((c) => c.classification === "Developing").length,
    needsSupportCount: competencyMasteries.filter((c) => c.classification === "Needs Support").length,
    notAssessedCount: competencyMasteries.filter((c) => c.classification === "Not Assessed").length,
    coveragePercentage:
      competencyMasteries.length > 0
        ? Math.round((assessedAll.length / competencyMasteries.length) * 100)
        : 0,
    completedAssessmentsCount: assessmentHistory.length,
    distinctAssessmentDaysCount: distinctAssessmentDays.length,
    totalQuestionsEvaluated: totalOverallQuestions,
    lastAssessedAt,
    observationWindowSize: OBSERVATION_WINDOW_SIZE,
  };

  // Prioritize recommended focus areas: Needs Support (lowest first), then declining Developing, then unassessed
  const recommendedFocus: MasteryRecommendedFocus[] = competencyMasteries
    .filter((c) => c.classification === "Needs Support" || c.classification === "Developing")
    .sort((a, b) => {
      if (a.classification !== b.classification) {
        return a.classification === "Needs Support" ? -1 : 1;
      }
      return (a.masteryScore ?? 0) - (b.masteryScore ?? 0);
    })
    .slice(0, 5)
    .map((c) => ({
      competencyId: c.competencyId,
      competencyName: c.competencyName,
      domainId: c.domainId,
      domainName: c.domainName,
      masteryScore: c.masteryScore,
      classification: c.classification,
      trend: c.trend,
      reason:
        c.trend === "declining" && c.scoreDelta !== null
          ? `${c.masteryScore}% mastery with a ${c.scoreDelta} pt drop on the latest attempt.`
          : `Current mastery is ${c.masteryScore}% across ${c.totalQuestionsEvaluated} evaluated questions.`,
      action: c.recommendedAction,
    }));

  // Most recent assessments first for display
  const historyNewestFirst = [...assessmentHistory].reverse();

  return {
    summary,
    domains: domainMasteries,
    competencies: competencyMasteries,
    assessmentHistory: historyNewestFirst,
    observationsByCompetency,
    distinctAssessmentDays,
    recommendedFocus,
  };
}
