import React from 'react';
import { BadgeTier, TeacherBadgeId } from '../types';

interface TeacherBadgeEmblemProps {
  badgeId: TeacherBadgeId;
  name: string;
  tier: BadgeTier;
  earned: boolean;
  size?: 'sm' | 'md';
}

const PALETTE: Record<
  BadgeTier,
  { primary: string; secondary: string; highlight: string; rim: string }
> = {
  bronze: {
    primary: '#C47C4A',
    secondary: '#76401D',
    highlight: '#F3C9A2',
    rim: '#D89668',
  },
  silver: {
    primary: '#8496A6',
    secondary: '#3C4B58',
    highlight: '#DCE6EE',
    rim: '#AEBFCB',
  },
  gold: {
    primary: '#D7B87B',
    secondary: '#73561E',
    highlight: '#FFF0C9',
    rim: '#E8CFA0',
  },
  platinum: {
    primary: '#E5D3A6',
    secondary: '#695731',
    highlight: '#FFF9EB',
    rim: '#F0E4C4',
  },
};

/**
 * Bespoke geometric SVG emblems for faculty achievement badges.
 */
export const TeacherBadgeEmblem: React.FC<TeacherBadgeEmblemProps> = ({
  badgeId,
  name,
  tier,
  earned,
  size = 'md',
}) => {
  const px = size === 'sm' ? 48 : 64;
  const pal = earned
    ? PALETTE[tier]
    : {
        primary: '#454340',
        secondary: '#262523',
        highlight: '#6F6C68',
        rim: '#504D49',
      };
  const uid = `gm-tbadge-${badgeId}-${earned ? 'on' : 'off'}`;
  const ink = earned ? '#161412' : '#33312E';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${
        earned ? 'opacity-100' : 'opacity-65 grayscale-[35%]'
      }`}
      style={{ width: px, height: px }}
      role="img"
      aria-label={`${name} educator badge (${earned ? 'earned' : 'locked'})`}
    >
      <svg viewBox="0 0 96 96" width={px} height={px} fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id={`${uid}-g`} x1="12" y1="8" x2="84" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal.highlight} />
            <stop offset="35%" stopColor={pal.primary} />
            <stop offset="100%" stopColor={pal.secondary} />
          </linearGradient>
          <linearGradient id={`${uid}-bg`} x1="16" y1="16" x2="80" y2="80" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={earned ? '#2A2520' : '#201F1D'} />
            <stop offset="100%" stopColor={earned ? '#141210' : '#181715'} />
          </linearGradient>
        </defs>

        {badgeId === 'curriculum_architect' && (
          <>
            <polygon points="18,10 78,10 88,36 48,88 8,36" fill={`url(#${uid}-g)`} stroke={pal.rim} strokeWidth="2.4" strokeLinejoin="round" />
            <polygon points="24,18 72,18 80,37 48,78 16,37" fill={`url(#${uid}-bg)`} stroke={pal.primary} strokeWidth="1.4" strokeLinejoin="round" />
            <rect x="29" y="29" width="38" height="7" rx="1.5" fill={pal.highlight} stroke={ink} strokeWidth="1" />
            <rect x="33" y="40" width="30" height="7" rx="1.5" fill={pal.primary} />
            <rect x="39" y="51" width="18" height="7" rx="1.5" fill={pal.rim} />
          </>
        )}

        {badgeId === 'assessment_builder' && (
          <>
            <rect x="14" y="10" width="68" height="76" rx="12" fill={`url(#${uid}-g)`} stroke={pal.rim} strokeWidth="2.4" />
            <rect x="21" y="17" width="54" height="62" rx="8" fill={`url(#${uid}-bg)`} stroke={pal.primary} strokeWidth="1.4" />
            <path d="M32 34L39 41L54 27" stroke={pal.highlight} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="31" y="50" width="34" height="4" rx="2" fill={pal.primary} />
            <rect x="31" y="60" width="24" height="4" rx="2" fill={pal.rim} />
          </>
        )}

        {badgeId === 'mentor_guide' && (
          <>
            <polygon points="48,6 90,36 74,86 22,86 6,36" fill={`url(#${uid}-g)`} stroke={pal.rim} strokeWidth="2.4" strokeLinejoin="round" />
            <polygon points="48,15 81,39 68,78 28,78 15,39" fill={`url(#${uid}-bg)`} stroke={pal.primary} strokeWidth="1.4" strokeLinejoin="round" />
            <circle cx="48" cy="36" r="9" fill={pal.highlight} stroke={ink} strokeWidth="1.2" />
            <path d="M30 66C30 54 38 48 48 48C58 48 66 54 66 66" fill={pal.primary} stroke={pal.highlight} strokeWidth="1.2" />
          </>
        )}

        {badgeId === 'grading_steward' && (
          <>
            <polygon points="48,6 84,22 84,74 48,90 12,74 12,22" fill={`url(#${uid}-g)`} stroke={pal.rim} strokeWidth="2.4" strokeLinejoin="round" />
            <polygon points="48,14 76,27 76,69 48,82 20,69 20,27" fill={`url(#${uid}-bg)`} stroke={pal.primary} strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M48 25V68M30 37H66" stroke={pal.highlight} strokeWidth="2.6" strokeLinecap="round" />
            <polygon points="26,37 36,53 16,53" fill={pal.primary} stroke={pal.highlight} strokeWidth="1" />
            <polygon points="70,37 80,53 60,53" fill={pal.primary} stroke={pal.highlight} strokeWidth="1" />
            <rect x="36" y="67" width="24" height="4" rx="2" fill={pal.rim} />
          </>
        )}

        {badgeId === 'verified_faculty' && (
          <>
            <polygon points="48,4 61,16 78,16 80,33 92,48 80,63 78,80 61,80 48,92 35,80 18,80 16,63 4,48 16,33 18,16 35,16" fill={`url(#${uid}-g)`} stroke={pal.rim} strokeWidth="2.2" strokeLinejoin="round" />
            <circle cx="48" cy="48" r="26" fill={`url(#${uid}-bg)`} stroke={pal.primary} strokeWidth="1.6" />
            <path d="M35 49L44 58L62 39" stroke={pal.highlight} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}

        {badgeId === 'master_educator' && (
          <>
            <polygon points="48,4 78,16 90,48 78,80 48,92 18,80 6,48 18,16" fill={`url(#${uid}-g)`} stroke={pal.rim} strokeWidth="2.6" strokeLinejoin="round" />
            <polygon points="48,13 72,22 81,48 72,74 48,83 24,74 15,48 24,22" fill={`url(#${uid}-bg)`} stroke={pal.primary} strokeWidth="1.5" />
            <polygon points="48,23 55,39 72,41 59,53 62,70 48,61 34,70 37,53 24,41 41,39" fill={`url(#${uid}-g)`} stroke={pal.highlight} strokeWidth="1.2" strokeLinejoin="round" />
            <polygon points="48,36 53,46 48,56 43,46" fill={ink} stroke={pal.highlight} strokeWidth="1" />
          </>
        )}
      </svg>
    </div>
  );
};
