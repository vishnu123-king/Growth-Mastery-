import type {
  BadgeDefinition,
  BadgeId,
  BadgeStatusItem,
  EarnedBadgeRecord,
  MasteryComputationResult,
} from "./mastery.types";

export const BADGE_CRITERIA_VERSION = "1.0.0";
export const DOMAIN_SPECIALIST_MIN_QUESTIONS = 3;

export const BADGE_CATALOG: readonly BadgeDefinition[] = [
  {
    id: "first_signal",
    code: "SIG-01",
    name: "First Signal",
    shortLabel: "First Assessment",
    description: "Established your initial academic baseline by completing your first diagnostic assessment.",
    criteriaText: "Complete at least 1 assessment.",
    criteriaVersion: BADGE_CRITERIA_VERSION,
    tier: "bronze",
    category: "milestone",
    targetValue: 1,
    accentColor: "#C47C4A",
  },
  {
    id: "skill_explorer",
    code: "EXP-05",
    name: "Skill Explorer",
    shortLabel: "5 Competencies",
    description: "Gathered evaluated assessment evidence across five distinct curriculum competencies.",
    criteriaText: "Earn valid assessment evidence in 5 distinct competencies.",
    criteriaVersion: BADGE_CRITERIA_VERSION,
    tier: "bronze",
    category: "breadth",
    targetValue: 5,
    accentColor: "#D7B87B",
  },
  {
    id: "foundation_builder",
    code: "FND-70",
    name: "Foundation Builder",
    shortLabel: "3 at 70%+",
    description: "Constructed solid academic footing with 70% or higher mastery across three distinct competencies.",
    criteriaText: "Reach at least 70% mastery in 3 different competencies.",
    criteriaVersion: BADGE_CRITERIA_VERSION,
    tier: "silver",
    category: "mastery",
    targetValue: 3,
    accentColor: "#6D927A",
  },
  {
    id: "domain_specialist",
    code: "DOM-85",
    name: "Domain Specialist",
    shortLabel: "5 in Domain 85%+",
    description: "Demonstrated deep command of a single discipline with 85%+ mastery across five well-evidenced competencies.",
    criteriaText: `Reach at least 85% mastery in 5 competencies within the same domain (each with ${DOMAIN_SPECIALIST_MIN_QUESTIONS}+ evaluated questions).`,
    criteriaVersion: BADGE_CRITERIA_VERSION,
    tier: "gold",
    category: "mastery",
    targetValue: 5,
    accentColor: "#D7B87B",
  },
  {
    id: "precision_ace",
    code: "PRC-100",
    name: "Precision Ace",
    shortLabel: "100% (5+ Qs)",
    description: "Achieved flawless accuracy on a competency assessment observation containing at least five valid questions.",
    criteriaText: "Score 100% in any single competency observation with at least 5 valid questions.",
    criteriaVersion: BADGE_CRITERIA_VERSION,
    tier: "gold",
    category: "precision",
    targetValue: 1,
    accentColor: "#C47C4A",
  },
  {
    id: "phoenix_rise",
    code: "PHX-20",
    name: "Phoenix Rise",
    shortLabel: "+20pt Growth",
    description: "Turned targeted study into measurable recovery with a 20+ percentage-point surge in a competency.",
    criteriaText: "Improve by at least 20 percentage points between two eligible observations of the same competency (each with 3+ valid questions).",
    criteriaVersion: BADGE_CRITERIA_VERSION,
    tier: "silver",
    category: "growth",
    targetValue: 20,
    accentColor: "#D96B6B",
  },
  {
    id: "consistent_learner",
    code: "CNS-03",
    name: "Consistent Learner",
    shortLabel: "3 Distinct Days",
    description: "Built disciplined study momentum by completing assessments across three distinct calendar days.",
    criteriaText: "Complete 3 assessments on 3 distinct calendar days.",
    criteriaVersion: BADGE_CRITERIA_VERSION,
    tier: "silver",
    category: "consistency",
    targetValue: 3,
    accentColor: "#6D927A",
  },
  {
    id: "mastery_crown",
    code: "CRN-10",
    name: "Mastery Crown",
    shortLabel: "10 Mastered",
    description: "Achieved pinnacle academic excellence by mastering ten or more distinct competencies at 80%+.",
    criteriaText: "Master at least 10 distinct competencies (80%+ mastery).",
    criteriaVersion: BADGE_CRITERIA_VERSION,
    tier: "platinum",
    category: "mastery",
    targetValue: 10,
    accentColor: "#D7B87B",
  },
] as const;

interface EvaluatedRule {
  badgeId: BadgeId;
  eligible: boolean;
  progressCurrent: number;
  progressTarget: number;
  evidenceSummary: string;
  evidence: Record<string, unknown>;
}

export interface BadgeEvaluationOutput {
  statuses: BadgeStatusItem[];
  newlyEarned: EarnedBadgeRecord[];
}

export function evaluateBadgeEligibility(params: {
  studentId: string;
  computation: MasteryComputationResult;
  existingEarned: EarnedBadgeRecord[];
  nowIso?: string;
}): BadgeEvaluationOutput {
  const { studentId, computation, existingEarned } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const earnedByBadgeId = new Map<BadgeId, EarnedBadgeRecord>();
  for (const rec of existingEarned) {
    if (!earnedByBadgeId.has(rec.badgeId)) {
      earnedByBadgeId.set(rec.badgeId, rec);
    }
  }

  const evaluations = new Map<BadgeId, EvaluatedRule>();

  // 1. FIRST SIGNAL — First completed assessment
  const completedCount = computation.summary.completedAssessmentsCount;
  const firstAssessment =
    computation.assessmentHistory.length > 0
      ? computation.assessmentHistory[computation.assessmentHistory.length - 1]
      : null;
  evaluations.set("first_signal", {
    badgeId: "first_signal",
    eligible: completedCount >= 1,
    progressCurrent: Math.min(completedCount, 1),
    progressTarget: 1,
    evidenceSummary:
      completedCount >= 1 && firstAssessment
        ? `Completed "${firstAssessment.title}" (${firstAssessment.overallScore}%).`
        : "No completed assessments yet.",
    evidence: firstAssessment
      ? {
          assessmentId: firstAssessment.assessmentId,
          title: firstAssessment.title,
          overallScore: firstAssessment.overallScore,
          completedAt: firstAssessment.completedAt,
          completedAssessmentsCount: completedCount,
        }
      : { completedAssessmentsCount: 0 },
  });

  // 2. SKILL EXPLORER — Assessment evidence across 5 distinct competencies
  const assessedComps = computation.competencies.filter((c) => c.masteryScore !== null);
  evaluations.set("skill_explorer", {
    badgeId: "skill_explorer",
    eligible: assessedComps.length >= 5,
    progressCurrent: Math.min(assessedComps.length, 5),
    progressTarget: 5,
    evidenceSummary: `Assessed across ${assessedComps.length} distinct competenc${
      assessedComps.length === 1 ? "y" : "ies"
    }.`,
    evidence: {
      assessedCount: assessedComps.length,
      competencyIds: assessedComps.slice(0, 10).map((c) => c.competencyId),
    },
  });

  // 3. FOUNDATION BUILDER — >= 70% mastery in 3 different competencies
  const above70 = assessedComps.filter((c) => (c.masteryScore ?? 0) >= 70);
  evaluations.set("foundation_builder", {
    badgeId: "foundation_builder",
    eligible: above70.length >= 3,
    progressCurrent: Math.min(above70.length, 3),
    progressTarget: 3,
    evidenceSummary: `${above70.length} competenc${
      above70.length === 1 ? "y" : "ies"
    } at 70%+ mastery.`,
    evidence: {
      qualifyingCount: above70.length,
      competencies: above70.slice(0, 10).map((c) => ({
        competencyId: c.competencyId,
        name: c.competencyName,
        masteryScore: c.masteryScore,
      })),
    },
  });

  // 4. DOMAIN SPECIALIST — >= 85% mastery in 5 competencies within the same domain, sufficient evidence
  let bestDomainCount = 0;
  let bestDomainInfo: {
    domainId: string;
    domainName: string;
    qualifying: Array<{ competencyId: string; name: string; masteryScore: number | null; questions: number }>;
  } | null = null;

  for (const domain of computation.domains) {
    const qualifying = domain.competencies.filter(
      (c) =>
        c.masteryScore !== null &&
        c.masteryScore >= 85 &&
        c.totalQuestionsEvaluated >= DOMAIN_SPECIALIST_MIN_QUESTIONS
    );
    if (qualifying.length > bestDomainCount) {
      bestDomainCount = qualifying.length;
      bestDomainInfo = {
        domainId: domain.domainId,
        domainName: domain.domainName,
        qualifying: qualifying.map((c) => ({
          competencyId: c.competencyId,
          name: c.competencyName,
          masteryScore: c.masteryScore,
          questions: c.totalQuestionsEvaluated,
        })),
      };
    }
  }
  evaluations.set("domain_specialist", {
    badgeId: "domain_specialist",
    eligible: bestDomainCount >= 5,
    progressCurrent: Math.min(bestDomainCount, 5),
    progressTarget: 5,
    evidenceSummary:
      bestDomainInfo && bestDomainCount > 0
        ? `${bestDomainCount}/5 competencies at 85%+ in ${bestDomainInfo.domainName}.`
        : "No domain has 5 competencies at 85%+ with sufficient evidence yet.",
    evidence: bestDomainInfo || { qualifyingCount: 0 },
  });

  // 5. PRECISION ACE — 100% in a competency observation containing at least 5 valid questions
  let precisionObs: {
    competencyId: string;
    competencyName: string;
    assessmentId: string;
    correct: number;
    total: number;
    completedAt: string;
  } | null = null;

  for (const obsList of computation.observationsByCompetency.values()) {
    for (const obs of obsList) {
      if (obs.total >= 5 && obs.correct === obs.total) {
        if (!precisionObs || obs.total > precisionObs.total) {
          precisionObs = {
            competencyId: obs.competencyId,
            competencyName: obs.competencyName,
            assessmentId: obs.assessmentId,
            correct: obs.correct,
            total: obs.total,
            completedAt: obs.completedAt,
          };
        }
      }
    }
  }
  evaluations.set("precision_ace", {
    badgeId: "precision_ace",
    eligible: precisionObs !== null,
    progressCurrent: precisionObs ? 1 : 0,
    progressTarget: 1,
    evidenceSummary: precisionObs
      ? `Scored ${precisionObs.correct}/${precisionObs.total} (100%) in ${precisionObs.competencyName}.`
      : "Score 100% on a competency with 5+ questions.",
    evidence: precisionObs || { qualified: false },
  });

  // 6. PHOENIX RISE — >= +20 percentage-point improvement between two eligible obs (each >= 3 valid Qs)
  let bestImprovement = 0;
  let bestImprovementEvidence: {
    competencyId: string;
    competencyName: string;
    earlierScore: number;
    laterScore: number;
    earlierTotal: number;
    laterTotal: number;
    delta: number;
    earlierDate: string;
    laterDate: string;
  } | null = null;

  for (const obsList of computation.observationsByCompetency.values()) {
    const eligibleObs = obsList.filter((o) => o.total >= 3);
    if (eligibleObs.length < 2) continue;

    let minObs = eligibleObs[0];
    for (let i = 1; i < eligibleObs.length; i++) {
      const curr = eligibleObs[i];
      const delta = curr.percentage - minObs.percentage;
      if (delta > bestImprovement) {
        bestImprovement = delta;
        bestImprovementEvidence = {
          competencyId: curr.competencyId,
          competencyName: curr.competencyName,
          earlierScore: minObs.percentage,
          laterScore: curr.percentage,
          earlierTotal: minObs.total,
          laterTotal: curr.total,
          delta,
          earlierDate: minObs.completedAt,
          laterDate: curr.completedAt,
        };
      }
      if (curr.percentage < minObs.percentage) {
        minObs = curr;
      }
    }
  }
  evaluations.set("phoenix_rise", {
    badgeId: "phoenix_rise",
    eligible: bestImprovement >= 20,
    progressCurrent: Math.max(0, Math.min(bestImprovement, 20)),
    progressTarget: 20,
    evidenceSummary:
      bestImprovementEvidence && bestImprovement >= 20
        ? `Improved ${bestImprovementEvidence.competencyName} from ${bestImprovementEvidence.earlierScore}% to ${bestImprovementEvidence.laterScore}% (+${bestImprovementEvidence.delta} pts).`
        : bestImprovement > 0
        ? `Best observed gain so far: +${bestImprovement} pts (target: +20 pts).`
        : "Needs two 3+ question attempts on the same competency.",
    evidence: bestImprovementEvidence || { bestImprovement },
  });

  // 7. CONSISTENT LEARNER — 3 completed assessments on 3 distinct calendar days
  const distinctDays = computation.distinctAssessmentDays;
  evaluations.set("consistent_learner", {
    badgeId: "consistent_learner",
    eligible: distinctDays.length >= 3,
    progressCurrent: Math.min(distinctDays.length, 3),
    progressTarget: 3,
    evidenceSummary: `Completed assessments on ${distinctDays.length} distinct calendar day${
      distinctDays.length === 1 ? "" : "s"
    }.`,
    evidence: {
      distinctDaysCount: distinctDays.length,
      days: distinctDays.slice(-10),
    },
  });

  // 8. MASTERY CROWN — At least 10 mastered competencies (80%+)
  const masteredComps = computation.competencies.filter((c) => c.classification === "Mastered");
  evaluations.set("mastery_crown", {
    badgeId: "mastery_crown",
    eligible: masteredComps.length >= 10,
    progressCurrent: Math.min(masteredComps.length, 10),
    progressTarget: 10,
    evidenceSummary: `${masteredComps.length}/10 competencies mastered at 80%+.`,
    evidence: {
      masteredCount: masteredComps.length,
      competencies: masteredComps.slice(0, 15).map((c) => ({
        competencyId: c.competencyId,
        name: c.competencyName,
        masteryScore: c.masteryScore,
      })),
    },
  });

  const newlyEarned: EarnedBadgeRecord[] = [];
  const statuses: BadgeStatusItem[] = BADGE_CATALOG.map((def) => {
    const existing = earnedByBadgeId.get(def.id);
    const rule = evaluations.get(def.id)!;

    // Never revoke previously earned badges even if subsequent scores decline
    if (existing) {
      return {
        ...def,
        earned: true,
        earnedAt: existing.earnedAt,
        evidenceSummary: existing.evidenceSummary,
        evidence: existing.evidence,
        progressCurrent: def.targetValue,
        progressTarget: def.targetValue,
        progressPercent: 100,
      };
    }

    if (rule.eligible) {
      const award: EarnedBadgeRecord = {
        id: `badge-${studentId}-${def.id}`,
        studentId,
        badgeId: def.id,
        earnedAt: nowIso,
        criteriaVersion: BADGE_CRITERIA_VERSION,
        evidenceSummary: rule.evidenceSummary,
        evidence: rule.evidence,
      };
      newlyEarned.push(award);
      earnedByBadgeId.set(def.id, award);

      return {
        ...def,
        earned: true,
        earnedAt: award.earnedAt,
        evidenceSummary: award.evidenceSummary,
        evidence: award.evidence,
        progressCurrent: def.targetValue,
        progressTarget: def.targetValue,
        progressPercent: 100,
      };
    }

    const progressPercent =
      rule.progressTarget > 0
        ? Math.min(99, Math.round((rule.progressCurrent / rule.progressTarget) * 100))
        : 0;

    return {
      ...def,
      earned: false,
      earnedAt: null,
      evidenceSummary: rule.evidenceSummary,
      evidence: null,
      progressCurrent: rule.progressCurrent,
      progressTarget: rule.progressTarget,
      progressPercent,
    };
  });

  return { statuses, newlyEarned };
}
