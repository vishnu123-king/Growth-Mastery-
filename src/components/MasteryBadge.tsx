import React from 'react';
import { BadgeId, BadgeTier } from '../types';
import { getBadgeVisualMeta } from './BadgeCatalog';

interface MasteryBadgeProps {
  badgeId: BadgeId;
  name: string;
  tier?: BadgeTier;
  earned: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_PX: Record<NonNullable<MasteryBadgeProps['size']>, number> = {
  xs: 40,
  sm: 56,
  md: 76,
  lg: 100,
};

/**
 * Renders one of eight bespoke SVG geometric collectible emblems (beacon hexagon,
 * compass diamond, keystone shield, octagonal laurel, reticle square, ascending wing
 * chevron, tri-pillar ribbon medal, and platinum crown plaque).
 */
export const MasteryBadge: React.FC<MasteryBadgeProps> = ({
  badgeId,
  name,
  earned,
  size = 'md',
  className = '',
}) => {
  const meta = getBadgeVisualMeta(badgeId);
  const px = SIZE_PX[size];
  const uid = `gm-badge-${badgeId}-${earned ? 'on' : 'off'}`;

  const primary = earned ? meta.primaryHex : '#454340';
  const secondary = earned ? meta.secondaryHex : '#262523';
  const highlight = earned ? meta.highlightHex : '#6F6C68';
  const rim = earned ? meta.rimHex : '#504D49';
  const ink = earned ? '#161412' : '#33312E';
  const line = earned ? highlight : '#66635E';
  const opacityClass = earned ? 'opacity-100' : 'opacity-65 grayscale-[35%]';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${opacityClass} ${className}`}
      style={{ width: px, height: px }}
      role="img"
      aria-label={`${name} badge (${earned ? 'earned' : 'locked'})`}
    >
      <svg
        viewBox="0 0 96 96"
        width={px}
        height={px}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
      >
        <defs>
          <linearGradient id={`${uid}-body`} x1="16" y1="8" x2="80" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={highlight} />
            <stop offset="28%" stopColor={primary} />
            <stop offset="100%" stopColor={secondary} />
          </linearGradient>
          <linearGradient id={`${uid}-inner`} x1="20" y1="16" x2="76" y2="80" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={earned ? '#2A2520' : '#201F1D'} />
            <stop offset="100%" stopColor={earned ? '#141210' : '#181715'} />
          </linearGradient>
          <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="96" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity={earned ? '0.28' : '0.06'} />
            <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        {badgeId === 'first_signal' && (
          <>
            {/* Rounded Beacon Hexagon */}
            <polygon
              points="48,6 84,26.5 84,69.5 48,90 12,69.5 12,26.5"
              fill={`url(#${uid}-body)`}
              stroke={rim}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <polygon
              points="48,14 76,30.5 76,65.5 48,82 20,65.5 20,30.5"
              fill={`url(#${uid}-inner)`}
              stroke={primary}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            {/* Signal Arcs */}
            <path d="M31 44C35 34.5 41 30 48 30C55 30 61 34.5 65 44" stroke={line} strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
            <path d="M37 49C39.5 42.5 43.3 39.5 48 39.5C52.7 39.5 56.5 42.5 59 49" stroke={line} strokeWidth="2.6" strokeLinecap="round" />
            {/* Stepped Beacon Spire */}
            <path d="M48 45L54 67H42L48 45Z" fill={`url(#${uid}-body)`} stroke={highlight} strokeWidth="1.2" strokeLinejoin="round" />
            <circle cx="48" cy="44" r="4.2" fill={highlight} stroke={ink} strokeWidth="1.2" />
            <rect x="34" y="67" width="28" height="4" rx="2" fill={primary} />
            <polygon points="48,6 84,26.5 48,48 12,26.5" fill={`url(#${uid}-sheen)`} />
          </>
        )}

        {badgeId === 'skill_explorer' && (
          <>
            {/* Compass Diamond Medallion */}
            <polygon
              points="48,4 92,48 48,92 4,48"
              fill={`url(#${uid}-body)`}
              stroke={rim}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <polygon
              points="48,14 82,48 48,82 14,48"
              fill={`url(#${uid}-inner)`}
              stroke={primary}
              strokeWidth="1.5"
            />
            {/* Cardinal Tick Marks */}
            <path d="M48 19V25M48 71V77M19 48H25M71 48H77" stroke={rim} strokeWidth="2" strokeLinecap="round" />
            {/* Diagonal Compass Points */}
            <polygon points="48,48 33,33 43,43" fill={secondary} stroke={rim} strokeWidth="1" />
            <polygon points="48,48 63,33 53,43" fill={primary} stroke={highlight} strokeWidth="0.9" />
            <polygon points="48,48 63,63 53,53" fill={secondary} stroke={rim} strokeWidth="1" />
            <polygon points="48,48 33,63 43,53" fill={primary} stroke={highlight} strokeWidth="0.9" />
            {/* 4-Point Compass Rose Star */}
            <polygon points="48,22 54,42 74,48 54,54 48,74 42,54 22,48 42,42" fill={`url(#${uid}-body)`} stroke={highlight} strokeWidth="1.3" strokeLinejoin="round" />
            <polygon points="48,22 54,42 48,48" fill={highlight} opacity="0.85" />
            <circle cx="48" cy="48" r="4.5" fill={ink} stroke={highlight} strokeWidth="1.8" />
            <polygon points="48,4 92,48 48,48 4,48" fill={`url(#${uid}-sheen)`} />
          </>
        )}

        {badgeId === 'foundation_builder' && (
          <>
            {/* Architectural Keystone Shield */}
            <path
              d="M16 14H80V46C80 68 64 81 48 90C32 81 16 68 16 46V14Z"
              fill={`url(#${uid}-body)`}
              stroke={rim}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path
              d="M23 21H73V45C73 63 60 74 48 81.5C36 74 23 63 23 45V21Z"
              fill={`url(#${uid}-inner)`}
              stroke={primary}
              strokeWidth="1.4"
            />
            {/* Stepped Masonry Foundation Blocks */}
            <rect x="30" y="55" width="16.5" height="9" rx="1.5" fill={`url(#${uid}-body)`} stroke={ink} strokeWidth="1.1" />
            <rect x="49.5" y="55" width="16.5" height="9" rx="1.5" fill={`url(#${uid}-body)`} stroke={ink} strokeWidth="1.1" />
            <rect x="34" y="43.5" width="12.5" height="9" rx="1.5" fill={primary} stroke={highlight} strokeWidth="0.9" />
            <rect x="49.5" y="43.5" width="12.5" height="9" rx="1.5" fill={primary} stroke={highlight} strokeWidth="0.9" />
            {/* Central Keystone */}
            <polygon points="40,28 56,28 52.5,41 43.5,41" fill={highlight} stroke={ink} strokeWidth="1.2" strokeLinejoin="round" />
            <rect x="39" y="66.5" width="18" height="4" rx="1.5" fill={rim} />
            <path d="M16 14H80V38L16 50V14Z" fill={`url(#${uid}-sheen)`} />
          </>
        )}

        {badgeId === 'domain_specialist' && (
          <>
            {/* Octagonal Academic Laurel Crest */}
            <polygon
              points="31,8 65,8 88,31 88,65 65,88 31,88 8,65 8,31"
              fill={`url(#${uid}-body)`}
              stroke={rim}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <polygon
              points="34,15 62,15 81,34 81,62 62,81 34,81 15,62 15,34"
              fill={`url(#${uid}-inner)`}
              stroke={primary}
              strokeWidth="1.5"
            />
            {/* Twin Laurel Fronds */}
            <path d="M36 69C24 62 21 44 29 31" stroke={rim} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M27 59L22 55M24 49L20 44M26 39L23 33M33 65L29 70" stroke={highlight} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M60 69C72 62 75 44 67 31" stroke={rim} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M69 59L74 55M72 49L76 44M70 39L73 33M63 65L67 70" stroke={highlight} strokeWidth="2.2" strokeLinecap="round" />
            {/* Academic Facet Star */}
            <polygon
              points="48,25 54,39 69,41 58,51 61,66 48,58.5 35,66 38,51 27,41 42,39"
              fill={`url(#${uid}-body)`}
              stroke={highlight}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <polygon points="48,25 54,39 48,47" fill={highlight} opacity="0.7" />
            <polygon points="31,8 65,8 88,31 8,65 8,31" fill={`url(#${uid}-sheen)`} />
          </>
        )}

        {badgeId === 'precision_ace' && (
          <>
            {/* Chamfered Reticle Emblem */}
            <path
              d="M22 10H74L86 22V74L74 86H22L10 74V22L22 10Z"
              fill={`url(#${uid}-body)`}
              stroke={rim}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path
              d="M25 17H71L79 25V71L71 79H25L17 71V25L25 17Z"
              fill={`url(#${uid}-inner)`}
              stroke={primary}
              strokeWidth="1.5"
            />
            {/* Optical Reticle Rings */}
            <circle cx="48" cy="48" r="22" stroke={primary} strokeWidth="2.2" strokeDasharray="8 4" />
            <circle cx="48" cy="48" r="13.5" stroke={highlight} strokeWidth="2" />
            {/* Precision Crosshairs */}
            <path d="M48 19V32M48 64V77M19 48H32M64 48H77" stroke={line} strokeWidth="2.4" strokeLinecap="round" />
            {/* Razor Diamond Bullseye */}
            <polygon points="48,38 58,48 48,58 38,48" fill={`url(#${uid}-body)`} stroke={highlight} strokeWidth="1.3" />
            <circle cx="48" cy="48" r="3" fill={ink} />
            <path d="M22 10H74L86 22L10 74V22L22 10Z" fill={`url(#${uid}-sheen)`} />
          </>
        )}

        {badgeId === 'phoenix_rise' && (
          <>
            {/* Ascending Wing-Chevron Crest */}
            <path
              d="M48 6L84 26V52C84 68 68 81 48 90C28 81 12 68 12 52V26L48 6Z"
              fill={`url(#${uid}-body)`}
              stroke={rim}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path
              d="M48 14L76 30V51C76 63.5 63.5 74 48 81.5C32.5 74 20 63.5 20 51V30L48 14Z"
              fill={`url(#${uid}-inner)`}
              stroke={primary}
              strokeWidth="1.4"
            />
            {/* Rising Solar Diamond */}
            <polygon points="48,21 56,31 48,40 40,31" fill={highlight} stroke={ink} strokeWidth="1.1" />
            {/* Double Ascending Wing Chevrons */}
            <path d="M26 51L48 35L70 51L64 56L48 44L32 56L26 51Z" fill={`url(#${uid}-body)`} stroke={highlight} strokeWidth="1.1" strokeLinejoin="round" />
            <path d="M30 64L48 50.5L66 64L60 69L48 59.5L36 69L30 64Z" fill={primary} stroke={rim} strokeWidth="1.1" strokeLinejoin="round" />
            <rect x="45.5" y="66" width="5" height="9" rx="1.5" fill={highlight} />
            <path d="M48 6L84 26L12 52V26L48 6Z" fill={`url(#${uid}-sheen)`} />
          </>
        )}

        {badgeId === 'consistent_learner' && (
          <>
            {/* Ribbon Suspension Bar */}
            <path d="M28 8H68L60 22H36L28 8Z" fill={secondary} stroke={rim} strokeWidth="2" strokeLinejoin="round" />
            <rect x="43" y="8" width="10" height="14" fill={primary} />
            {/* Interlocking Tri-Pillar Medal Shield */}
            <path
              d="M18 22H78L84 36V66L48 90L12 66V36L18 22Z"
              fill={`url(#${uid}-body)`}
              stroke={rim}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <path
              d="M23 28H73L77 38V62.5L48 82L19 62.5V38L23 28Z"
              fill={`url(#${uid}-inner)`}
              stroke={primary}
              strokeWidth="1.4"
            />
            {/* Three Distinct Day Prisms Connected in Cadence */}
            <path d="M29 50H67" stroke={rim} strokeWidth="2.4" strokeLinecap="round" />
            <polygon points="32,37 40,42 40,56 32,61 24,56 24,42" fill={primary} stroke={highlight} strokeWidth="1.2" strokeLinejoin="round" />
            <polygon points="48,33 56,38 56,56 48,61 40,56 40,38" fill={highlight} stroke={ink} strokeWidth="1.2" strokeLinejoin="round" />
            <polygon points="64,37 72,42 72,56 64,61 56,56 56,42" fill={primary} stroke={highlight} strokeWidth="1.2" strokeLinejoin="round" />
            <circle cx="32" cy="49" r="2.6" fill={ink} />
            <circle cx="48" cy="47" r="2.8" fill={ink} />
            <circle cx="64" cy="49" r="2.6" fill={ink} />
            <rect x="33" y="66" width="30" height="4" rx="2" fill={rim} />
            <path d="M18 22H78L12 66V36L18 22Z" fill={`url(#${uid}-sheen)`} />
          </>
        )}

        {badgeId === 'mastery_crown' && (
          <>
            {/* Royal Geometric Crown Plaque */}
            <polygon
              points="48,4 78,18 90,46 80,76 48,92 16,76 6,46 18,18"
              fill={`url(#${uid}-body)`}
              stroke={rim}
              strokeWidth="2.6"
              strokeLinejoin="round"
            />
            <polygon
              points="48,12 72,23.5 82,47 73.5,71 48,84 22.5,71 14,47 24,23.5"
              fill={`url(#${uid}-inner)`}
              stroke={primary}
              strokeWidth="1.5"
            />
            {/* Multi-Pointed Crown */}
            <path
              d="M25 60L21 36L35 47L48 26L61 47L75 36L71 60H25Z"
              fill={`url(#${uid}-body)`}
              stroke={highlight}
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            {/* Crown Spires & Jewels */}
            <circle cx="48" cy="24" r="3.4" fill={highlight} stroke={ink} strokeWidth="1" />
            <circle cx="21" cy="34" r="2.6" fill={highlight} stroke={ink} strokeWidth="0.9" />
            <circle cx="75" cy="34" r="2.6" fill={highlight} stroke={ink} strokeWidth="0.9" />
            <polygon points="48,44 53,50 48,56 43,50" fill={ink} stroke={highlight} strokeWidth="1.1" />
            <circle cx="34" cy="52" r="2.2" fill={ink} />
            <circle cx="62" cy="52" r="2.2" fill={ink} />
            {/* Crown Band & Base Bar */}
            <rect x="25" y="61" width="46" height="6" rx="2" fill={highlight} stroke={ink} strokeWidth="1" />
            <rect x="35" y="70" width="26" height="3.5" rx="1.5" fill={primary} />
            <polygon points="48,4 78,18 90,46 6,46 18,18" fill={`url(#${uid}-sheen)`} />
          </>
        )}
      </svg>
    </div>
  );
};
