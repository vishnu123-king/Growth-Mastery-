import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, Lock } from 'lucide-react';
import { BadgeStatusItem } from '../types';
import { BADGE_TIER_STYLE, getBadgeVisualMeta } from './BadgeCatalog';
import { MasteryBadge } from './MasteryBadge';

interface BadgeCollectionProps {
  badges: BadgeStatusItem[];
  compact?: boolean;
  emptyMessage?: string;
  showFilters?: boolean;
}

type BadgeFilter = 'all' | 'earned' | 'locked';

function formatShortDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const BadgeCollection: React.FC<BadgeCollectionProps> = ({
  badges,
  compact = false,
  emptyMessage = 'Complete diagnostic assessments to unlock verified mastery badges.',
  showFilters = true,
}) => {
  const [filter, setFilter] = useState<BadgeFilter>('all');

  const earnedCount = useMemo(() => badges.filter((b) => b.earned).length, [badges]);
  const filtered = useMemo(() => {
    if (filter === 'earned') return badges.filter((b) => b.earned);
    if (filter === 'locked') return badges.filter((b) => !b.earned);
    return badges;
  }, [badges, filter]);

  if (badges.length === 0) {
    return (
      <div className="p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl text-center space-y-2">
        <Award size={20} className="text-[#78716C] mx-auto" />
        <p className="text-xs text-[#A8A29E]">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <span className="text-sm font-semibold text-[#F3EEE6] font-mono tabular-nums">
            {earnedCount} / {badges.length}
          </span>
          <span className="text-xs text-[#A8A29E]">
            badges earned · permanent credentials once unlocked
          </span>
        </div>

        {showFilters && (
          <div className="inline-flex items-center gap-1 p-1 bg-[#222222] border border-[#2C2C2C] rounded-lg self-start sm:self-auto">
            {(
              [
                { id: 'all', label: `All (${badges.length})` },
                { id: 'earned', label: `Earned (${earnedCount})` },
                { id: 'locked', label: `Locked (${badges.length - earnedCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  filter === opt.id
                    ? 'bg-[#1B1B1B] text-[#F3EEE6] border border-[#C47C4A]/50'
                    : 'text-[#A8A29E] hover:text-[#F3EEE6] border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl text-center text-xs text-[#A8A29E]">
          {filter === 'earned'
            ? emptyMessage
            : 'Every available achievement badge has been earned.'}
        </div>
      ) : (
        <div
          className={`grid gap-4 ${
            compact
              ? 'grid-cols-1 sm:grid-cols-2'
              : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4'
          }`}
        >
          {filtered.map((badge) => {
            const meta = getBadgeVisualMeta(badge.id);
            const tierStyle = BADGE_TIER_STYLE[badge.tier];
            const pct = Math.max(0, Math.min(100, badge.progressPercent || 0));

            return (
              <article
                key={badge.id}
                className={`p-4 rounded-2xl border flex flex-col gap-3 transition-colors ${
                  badge.earned
                    ? 'bg-[#1B1B1B] border-[#C47C4A]/35'
                    : 'bg-[#181818] border-[#2C2C2C]'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <MasteryBadge
                    badgeId={badge.id}
                    name={badge.name}
                    tier={badge.tier}
                    earned={badge.earned}
                    size={compact ? 'sm' : 'md'}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-mono uppercase tracking-wider font-semibold ${tierStyle.text}`}
                      >
                        {meta.tierLabel}
                      </span>
                      {badge.earned ? (
                        <CheckCircle2
                          size={14}
                          className="text-[#6D927A] shrink-0"
                          aria-label="Earned"
                        />
                      ) : (
                        <Lock
                          size={13}
                          className="text-[#78716C] shrink-0"
                          aria-label="Locked"
                        />
                      )}
                    </div>
                    <h4 className="text-sm font-semibold text-[#F3EEE6] leading-snug">
                      {badge.name}
                    </h4>
                    <p className="text-[11px] font-mono text-[#78716C]">
                      {meta.categoryLabel} · {badge.code}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-[#A8A29E] leading-relaxed">
                  {badge.description}
                </p>

                <div className="mt-auto pt-3 border-t border-[#262626] space-y-2">
                  {badge.earned ? (
                    <>
                      <div className="text-[11px] text-[#6D927A] font-medium leading-snug">
                        {badge.evidenceSummary || badge.criteriaText}
                      </div>
                      <div className="text-[11px] font-mono text-[#78716C]">
                        Awarded {formatShortDate(badge.earnedAt)}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[11px] text-[#A8A29E] leading-snug">
                        {badge.criteriaText}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono text-[#78716C] tabular-nums">
                          <span>Progress</span>
                          <span>
                            {badge.progressCurrent} / {badge.progressTarget} ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-[#282828] rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: meta.primaryHex,
                            }}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
