import { BadgeDefinition, BadgeId, BadgeTier } from '../types';

export type BadgeSilhouette =
  | 'beacon-hex'
  | 'compass-diamond'
  | 'keystone-shield'
  | 'laurel-octagon'
  | 'reticle-square'
  | 'wing-chevron'
  | 'tri-pillar-medal'
  | 'crown-plaque';

export interface BadgeVisualMeta {
  id: BadgeId;
  silhouette: BadgeSilhouette;
  tierLabel: string;
  primaryHex: string;
  secondaryHex: string;
  highlightHex: string;
  rimHex: string;
  categoryLabel: string;
}

export const BADGE_VISUAL_META: Record<BadgeId, BadgeVisualMeta> = {
  first_signal: {
    id: 'first_signal',
    silhouette: 'beacon-hex',
    tierLabel: 'Bronze Crest',
    primaryHex: '#C47C4A',
    secondaryHex: '#7A4220',
    highlightHex: '#F3C9A2',
    rimHex: '#D89668',
    categoryLabel: 'Milestone',
  },
  skill_explorer: {
    id: 'skill_explorer',
    silhouette: 'compass-diamond',
    tierLabel: 'Bronze Medallion',
    primaryHex: '#548C92',
    secondaryHex: '#274E54',
    highlightHex: '#B6E1E6',
    rimHex: '#79B1B8',
    categoryLabel: 'Breadth',
  },
  foundation_builder: {
    id: 'foundation_builder',
    silhouette: 'keystone-shield',
    tierLabel: 'Silver Shield',
    primaryHex: '#8496A6',
    secondaryHex: '#404E5C',
    highlightHex: '#DCE6EE',
    rimHex: '#AEBFCB',
    categoryLabel: 'Mastery',
  },
  domain_specialist: {
    id: 'domain_specialist',
    silhouette: 'laurel-octagon',
    tierLabel: 'Gold Laurel',
    primaryHex: '#6D927A',
    secondaryHex: '#2F4D3B',
    highlightHex: '#CFE8D7',
    rimHex: '#92B99F',
    categoryLabel: 'Mastery',
  },
  precision_ace: {
    id: 'precision_ace',
    silhouette: 'reticle-square',
    tierLabel: 'Gold Insignia',
    primaryHex: '#D7B87B',
    secondaryHex: '#7A5B22',
    highlightHex: '#FFF0C9',
    rimHex: '#E8CFA0',
    categoryLabel: 'Precision',
  },
  phoenix_rise: {
    id: 'phoenix_rise',
    silhouette: 'wing-chevron',
    tierLabel: 'Gold Emblem',
    primaryHex: '#D97757',
    secondaryHex: '#7E2E1D',
    highlightHex: '#FFD0BC',
    rimHex: '#EA987C',
    categoryLabel: 'Growth',
  },
  consistent_learner: {
    id: 'consistent_learner',
    silhouette: 'tri-pillar-medal',
    tierLabel: 'Silver Medal',
    primaryHex: '#C29A63',
    secondaryHex: '#6B4E24',
    highlightHex: '#F3DFBE',
    rimHex: '#D9B684',
    categoryLabel: 'Consistency',
  },
  mastery_crown: {
    id: 'mastery_crown',
    silhouette: 'crown-plaque',
    tierLabel: 'Platinum Crown',
    primaryHex: '#E5D3A6',
    secondaryHex: '#6C5932',
    highlightHex: '#FFF8E5',
    rimHex: '#F0E4C4',
    categoryLabel: 'Mastery',
  },
};

export const BADGE_TIER_STYLE: Record<
  BadgeTier,
  { text: string; border: string; bg: string }
> = {
  bronze: {
    text: 'text-[#D89668]',
    border: 'border-[#C47C4A]/35',
    bg: 'bg-[#C47C4A]/10',
  },
  silver: {
    text: 'text-[#AEBFCB]',
    border: 'border-[#8496A6]/35',
    bg: 'bg-[#8496A6]/10',
  },
  gold: {
    text: 'text-[#D7B87B]',
    border: 'border-[#D7B87B]/40',
    bg: 'bg-[#D7B87B]/10',
  },
  platinum: {
    text: 'text-[#E5D3A6]',
    border: 'border-[#E5D3A6]/45',
    bg: 'bg-[#E5D3A6]/12',
  },
};

/**
 * Fallback display catalog matching the backend's 8 badge definitions.
 * Always prefer live server data from `/api/v1/mastery/badges` when available.
 */
export const CLIENT_BADGE_CATALOG: BadgeDefinition[] = [
  {
    id: 'first_signal',
    code: 'FIRST-SIGNAL',
    name: 'First Signal',
    shortLabel: 'First Exam',
    description: 'Completed your very first diagnostic assessment and established a baseline.',
    criteriaText: 'Complete 1 assessment.',
    criteriaVersion: '1.0.0',
    tier: 'bronze',
    category: 'milestone',
    targetValue: 1,
    accentColor: '#C47C4A',
  },
  {
    id: 'skill_explorer',
    code: 'EXPLORER-05',
    name: 'Skill Explorer',
    shortLabel: '5 Skills',
    description: 'Mapped assessment evidence across five distinct competencies.',
    criteriaText: 'Record valid assessment evidence in 5 distinct competencies.',
    criteriaVersion: '1.0.0',
    tier: 'bronze',
    category: 'breadth',
    targetValue: 5,
    accentColor: '#548C92',
  },
  {
    id: 'foundation_builder',
    code: 'FOUNDATION-70',
    name: 'Foundation Builder',
    shortLabel: '3 ≥ 70%',
    description: 'Built solid working mastery across three core competencies.',
    criteriaText: 'Reach ≥ 70% mastery in 3 distinct competencies.',
    criteriaVersion: '1.0.0',
    tier: 'silver',
    category: 'mastery',
    targetValue: 3,
    accentColor: '#8496A6',
  },
  {
    id: 'domain_specialist',
    code: 'SPECIALIST-85',
    name: 'Domain Specialist',
    shortLabel: 'Domain ≥ 85%',
    description: 'Demonstrated sustained mastery across five competencies within one learning domain.',
    criteriaText: 'Reach ≥ 85% mastery in 5 competencies in the same domain (≥ 3 questions each).',
    criteriaVersion: '1.0.0',
    tier: 'gold',
    category: 'mastery',
    targetValue: 5,
    accentColor: '#6D927A',
  },
  {
    id: 'precision_ace',
    code: 'PRECISION-100',
    name: 'Precision Ace',
    shortLabel: '100% Ace',
    description: 'Achieved a flawless score on a rigorous multi-question competency check.',
    criteriaText: 'Score 100% on a competency observation with ≥ 5 valid questions.',
    criteriaVersion: '1.0.0',
    tier: 'gold',
    category: 'precision',
    targetValue: 1,
    accentColor: '#D7B87B',
  },
  {
    id: 'phoenix_rise',
    code: 'PHOENIX-20',
    name: 'Phoenix Rise',
    shortLabel: '+20 Rise',
    description: 'Engineered a major turnaround through focused review and re-evaluation.',
    criteriaText: 'Improve a competency by ≥ 20 percentage points between two eligible observations (≥ 3 questions each).',
    criteriaVersion: '1.0.0',
    tier: 'gold',
    category: 'growth',
    targetValue: 20,
    accentColor: '#D97757',
  },
  {
    id: 'consistent_learner',
    code: 'CADENCE-3D',
    name: 'Consistent Learner',
    shortLabel: '3 Days',
    description: 'Built disciplined assessment habits across three distinct calendar days.',
    criteriaText: 'Complete 3 assessments on 3 distinct calendar days (UTC).',
    criteriaVersion: '1.0.0',
    tier: 'silver',
    category: 'consistency',
    targetValue: 3,
    accentColor: '#C29A63',
  },
  {
    id: 'mastery_crown',
    code: 'CROWN-10',
    name: 'Mastery Crown',
    shortLabel: '10 Mastered',
    description: 'Achieved verified Mastery status across ten distinct competencies.',
    criteriaText: 'Reach Mastered (≥ 80%) in 10 distinct competencies.',
    criteriaVersion: '1.0.0',
    tier: 'platinum',
    category: 'mastery',
    targetValue: 10,
    accentColor: '#E5D3A6',
  },
];

export function getBadgeVisualMeta(id: BadgeId): BadgeVisualMeta {
  return BADGE_VISUAL_META[id] || BADGE_VISUAL_META.first_signal;
}
