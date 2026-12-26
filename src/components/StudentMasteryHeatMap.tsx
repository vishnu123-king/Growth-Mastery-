import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Filter,
  Minus,
  Target,
  X,
} from 'lucide-react';
import {
  CompetencyMastery,
  DomainMastery,
  MasteryClassification,
  MasterySummary,
} from '../types';

interface StudentMasteryHeatMapProps {
  domains: DomainMastery[];
  summary: MasterySummary;
  mode?: 'student' | 'teacher';
  compact?: boolean;
  onPracticeCompetency?: (competencyId: string, domainId: string) => void;
}

const CLASSIFICATION_STYLES: Record<
  MasteryClassification,
  {
    tileBg: string;
    tileBorder: string;
    selectedBorder: string;
    accentText: string;
    barColor: string;
    swatchColor: string;
    shortLabel: string;
  }
> = {
  Mastered: {
    tileBg: 'bg-[#6D927A]/14',
    tileBorder: 'border-[#6D927A]/40',
    selectedBorder: 'border-[#6D927A] ring-2 ring-[#6D927A]/35',
    accentText: 'text-[#6D927A]',
    barColor: '#6D927A',
    swatchColor: '#6D927A',
    shortLabel: 'Mastered (80–100%)',
  },
  Developing: {
    tileBg: 'bg-[#D7B87B]/14',
    tileBorder: 'border-[#D7B87B]/40',
    selectedBorder: 'border-[#D7B87B] ring-2 ring-[#D7B87B]/35',
    accentText: 'text-[#D7B87B]',
    barColor: '#D7B87B',
    swatchColor: '#D7B87B',
    shortLabel: 'Developing (50–79%)',
  },
  'Needs Support': {
    tileBg: 'bg-[#D96B6B]/14',
    tileBorder: 'border-[#D96B6B]/40',
    selectedBorder: 'border-[#D96B6B] ring-2 ring-[#D96B6B]/35',
    accentText: 'text-[#D96B6B]',
    barColor: '#D96B6B',
    swatchColor: '#D96B6B',
    shortLabel: 'Needs Support (0–49%)',
  },
  'Not Assessed': {
    tileBg: 'bg-[#242424]',
    tileBorder: 'border-[#333333]',
    selectedBorder: 'border-[#A8A29E] ring-2 ring-[#A8A29E]/30',
    accentText: 'text-[#A8A29E]',
    barColor: '#57534E',
    swatchColor: '#57534E',
    shortLabel: 'Not Assessed',
  },
};

function formatDate(iso: string | null): string {
  if (!iso) return 'Not yet assessed';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not yet assessed';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function renderTrend(comp: CompetencyMastery) {
  if (comp.trend === 'improving' && comp.scoreDelta !== null) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[#6D927A] tabular-nums">
        <ArrowUpRight size={12} />+{comp.scoreDelta}
      </span>
    );
  }
  if (comp.trend === 'declining' && comp.scoreDelta !== null) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[#D96B6B] tabular-nums">
        <ArrowDownRight size={12} />{comp.scoreDelta}
      </span>
    );
  }
  if (comp.trend === 'stable') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[#A8A29E] tabular-nums">
        <Minus size={11} />0
      </span>
    );
  }
  return null;
}

export const StudentMasteryHeatMap: React.FC<StudentMasteryHeatMapProps> = ({
  domains,
  summary,
  mode = 'student',
  compact = false,
  onPracticeCompetency,
}) => {
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [classificationFilter, setClassificationFilter] = useState<
    'all' | MasteryClassification
  >('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const allCompetencies = useMemo(
    () => domains.flatMap((d) => d.competencies),
    [domains]
  );

  const filteredDomains = useMemo(() => {
    return domains
      .filter((d) => domainFilter === 'all' || d.domainId === domainFilter)
      .map((d) => ({
        ...d,
        competencies: d.competencies.filter(
          (c) =>
            classificationFilter === 'all' ||
            c.classification === classificationFilter
        ),
      }))
      .filter((d) => d.competencies.length > 0);
  }, [domains, domainFilter, classificationFilter]);

  const selectedCompetency = useMemo(() => {
    if (!selectedId) return null;
    return allCompetencies.find((c) => c.competencyId === selectedId) || null;
  }, [allCompetencies, selectedId]);

  const overallTrendLabel =
    summary.overallTrend === 'improving' && summary.averageImprovementDelta !== null
      ? `+${summary.averageImprovementDelta}%`
      : summary.overallTrend === 'declining' && summary.averageImprovementDelta !== null
      ? `${summary.averageImprovementDelta}%`
      : summary.overallTrend === 'stable'
      ? '0% stable'
      : '—';

  const overallTrendColor =
    summary.overallTrend === 'improving'
      ? 'text-[#6D927A]'
      : summary.overallTrend === 'declining'
      ? 'text-[#D96B6B]'
      : 'text-[#A8A29E]';

  if (domains.length === 0) {
    return (
      <div className="p-8 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl text-center space-y-2">
        <p className="text-sm font-semibold text-[#F3EEE6]">
          No learning domains mapped yet
        </p>
        <p className="text-xs text-[#A8A29E]">
          Once courses and competencies are configured, the mastery heat map will populate automatically from completed assessments.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5" id="student-mastery-heatmap">
      {/* Compact KPI Summary Strip */}
      {!compact && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3.5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
              Overall Mastery
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#F3EEE6] mt-1">
              {summary.overallMastery === null ? '—' : `${summary.overallMastery}%`}
            </div>
            <div className="text-[11px] text-[#78716C] mt-0.5">
              {summary.overallClassification}
            </div>
          </div>

          <div className="p-3.5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#6D927A]">
              Mastered
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#6D927A] mt-1">
              {summary.masteredCount}
            </div>
            <div className="text-[11px] text-[#78716C] mt-0.5">80–100% score</div>
          </div>

          <div className="p-3.5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#D7B87B]">
              Developing
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#D7B87B] mt-1">
              {summary.developingCount}
            </div>
            <div className="text-[11px] text-[#78716C] mt-0.5">50–79% score</div>
          </div>

          <div className="p-3.5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#D96B6B]">
              Needs Support
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#D96B6B] mt-1">
              {summary.needsSupportCount}
            </div>
            <div className="text-[11px] text-[#78716C] mt-0.5">0–49% score</div>
          </div>

          <div className="p-3.5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
              Coverage
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#F3EEE6] mt-1">
              {summary.assessedCompetencies}/{summary.totalCompetencies}
            </div>
            <div className="text-[11px] text-[#78716C] mt-0.5 font-mono tabular-nums">
              {summary.coveragePercentage}% assessed
            </div>
          </div>

          <div className="p-3.5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
              Trend & Exams
            </div>
            <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${overallTrendColor}`}>
              {overallTrendLabel}
            </div>
            <div className="text-[11px] text-[#78716C] mt-0.5 font-mono tabular-nums">
              {summary.completedAssessmentsCount} completed
            </div>
          </div>
        </div>
      )}

      {/* Legend + Filters Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-mono text-[#A8A29E]">
          {(['Mastered', 'Developing', 'Needs Support', 'Not Assessed'] as const).map(
            (cls) => (
              <span key={cls} className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                  style={{ backgroundColor: CLASSIFICATION_STYLES[cls].swatchColor }}
                />
                <span>{CLASSIFICATION_STYLES[cls].shortLabel}</span>
              </span>
            )
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Filter size={13} className="text-[#78716C] hidden sm:block" />
          <select
            aria-label="Filter by learning domain"
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-[#2C2C2C] bg-[#222222] text-xs text-[#F3EEE6] min-h-[38px]"
          >
            <option value="all">All Domains ({domains.length})</option>
            {domains.map((d) => (
              <option key={d.domainId} value={d.domainId}>
                {d.domainName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by mastery classification"
            value={classificationFilter}
            onChange={(e) =>
              setClassificationFilter(e.target.value as 'all' | MasteryClassification)
            }
            className="px-2.5 py-1.5 rounded-lg border border-[#2C2C2C] bg-[#222222] text-xs text-[#F3EEE6] min-h-[38px]"
          >
            <option value="all">All Levels</option>
            <option value="Needs Support">Needs Support</option>
            <option value="Developing">Developing</option>
            <option value="Mastered">Mastered</option>
            <option value="Not Assessed">Not Assessed</option>
          </select>
        </div>
      </div>

      {/* Heat Map Domains Grid + Detail Drawer Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div
          className={`space-y-4 ${
            selectedCompetency ? 'lg:col-span-8' : 'lg:col-span-12'
          }`}
        >
          {filteredDomains.length === 0 ? (
            <div className="p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl text-center text-xs text-[#A8A29E]">
              No competencies match the selected filters.
            </div>
          ) : (
            filteredDomains.map((domain) => (
              <section
                key={domain.domainId}
                className="p-4 sm:p-5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-3.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[#262626]">
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold text-[#F3EEE6] truncate">
                      {domain.domainName}
                    </h4>
                    <p className="text-[11px] font-mono text-[#78716C] tabular-nums">
                      {domain.assessedCompetencies}/{domain.totalCompetencies} competencies assessed ·{' '}
                      {domain.coveragePercentage}% coverage
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums ${
                        CLASSIFICATION_STYLES[domain.classification].accentText
                      }`}
                    >
                      {domain.masteryScore === null
                        ? 'Not Assessed'
                        : `${domain.masteryScore}%`}
                    </span>
                  </div>
                </div>

                <div
                  className={`grid gap-2.5 ${
                    compact
                      ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4'
                      : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4'
                  }`}
                >
                  {domain.competencies.map((comp) => {
                    const style = CLASSIFICATION_STYLES[comp.classification];
                    const isSelected = comp.competencyId === selectedId;

                    return (
                      <button
                        key={comp.competencyId}
                        type="button"
                        onClick={() =>
                          setSelectedId(isSelected ? null : comp.competencyId)
                        }
                        aria-pressed={isSelected}
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2 min-h-[86px] ${
                          style.tileBg
                        } ${isSelected ? style.selectedBorder : style.tileBorder} hover:brightness-110`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F3EEE6] leading-snug line-clamp-2">
                            {comp.competencyName}
                          </span>
                          {renderTrend(comp)}
                        </div>

                        <div className="flex items-baseline justify-between gap-2 mt-auto pt-1">
                          <span
                            className={`text-base font-bold font-mono tabular-nums ${style.accentText}`}
                          >
                            {comp.masteryScore === null
                              ? '—'
                              : `${comp.masteryScore}%`}
                          </span>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-[#A8A29E]">
                            {comp.classification}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>

        {/* Click-to-Inspect Detail Panel */}
        {selectedCompetency && (
          <aside
            className="lg:col-span-4 lg:sticky lg:top-20 p-5 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4"
            aria-label="Competency detail panel"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#262626]">
              <div className="min-w-0 space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#78716C] truncate">
                  {selectedCompetency.domainName}
                </div>
                <h4 className="text-base font-semibold text-[#F3EEE6] leading-snug">
                  {selectedCompetency.competencyName}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-1.5 rounded-lg text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#282828] cursor-pointer shrink-0"
                aria-label="Close competency details"
              >
                <X size={16} />
              </button>
            </div>

            {selectedCompetency.competencyDescription && (
              <p className="text-xs text-[#A8A29E] leading-relaxed">
                {selectedCompetency.competencyDescription}
              </p>
            )}

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl">
                <div className="text-[10px] font-mono uppercase text-[#78716C]">
                  Mastery
                </div>
                <div
                  className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                    CLASSIFICATION_STYLES[selectedCompetency.classification].accentText
                  }`}
                >
                  {selectedCompetency.masteryScore === null
                    ? '—'
                    : `${selectedCompetency.masteryScore}%`}
                </div>
              </div>

              <div className="p-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl">
                <div className="text-[10px] font-mono uppercase text-[#78716C]">
                  Latest
                </div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#F3EEE6] mt-0.5">
                  {selectedCompetency.latestScore === null
                    ? '—'
                    : `${selectedCompetency.latestScore}%`}
                </div>
              </div>

              <div className="p-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl">
                <div className="text-[10px] font-mono uppercase text-[#78716C]">
                  Previous
                </div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#A8A29E] mt-0.5">
                  {selectedCompetency.previousScore === null
                    ? '—'
                    : `${selectedCompetency.previousScore}%`}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-[#A8A29E]">
                <span>Classification</span>
                <span
                  className={`font-mono font-semibold ${
                    CLASSIFICATION_STYLES[selectedCompetency.classification].accentText
                  }`}
                >
                  {selectedCompetency.classification}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#A8A29E]">
                <span>Attempts recorded</span>
                <span className="font-mono tabular-nums text-[#F3EEE6]">
                  {selectedCompetency.attemptCount}
                  {selectedCompetency.attemptCount > selectedCompetency.windowCount
                    ? ` (latest ${selectedCompetency.windowCount} scored)`
                    : ''}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#A8A29E]">
                <span>Questions in window</span>
                <span className="font-mono tabular-nums text-[#F3EEE6]">
                  {selectedCompetency.totalCorrectInWindow} /{' '}
                  {selectedCompetency.totalQuestionsEvaluated}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#A8A29E]">
                <span>Last assessed</span>
                <span className="font-mono text-[#F3EEE6] inline-flex items-center gap-1">
                  <Calendar size={11} className="text-[#78716C]" />
                  {formatDate(selectedCompetency.lastAssessedAt)}
                </span>
              </div>
            </div>

            {/* Historical Observations List */}
            <div className="space-y-2 pt-3 border-t border-[#262626]">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
                Observation History
              </div>
              {selectedCompetency.observations.length === 0 ? (
                <p className="text-xs text-[#78716C]">
                  No completed assessment observations for this competency yet.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {selectedCompetency.observations.map((obs, idx) => (
                    <div
                      key={`${obs.resultId}-${idx}`}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 bg-[#222222] border border-[#2C2C2C] rounded-lg text-xs"
                    >
                      <div className="min-w-0">
                        <div className="text-[#F3EEE6] font-medium truncate">
                          {obs.assessmentTitle || `Assessment ${idx + 1}`}
                        </div>
                        <div className="text-[10px] font-mono text-[#78716C]">
                          {formatDate(obs.completedAt)} · {obs.correct}/{obs.total} Qs
                        </div>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-[#F3EEE6] shrink-0">
                        {obs.percentage}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recommended Next Action */}
            <div className="p-3.5 bg-[#222222] border border-[#2C2C2C] rounded-xl space-y-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#D7B87B]">
                {mode === 'teacher' ? 'Instructional Next Step' : 'Recommended Next Action'}
              </div>
              <p className="text-xs text-[#D6D0C7] leading-relaxed">
                {selectedCompetency.recommendedAction}
              </p>
              {mode === 'student' && onPracticeCompetency && (
                <button
                  type="button"
                  onClick={() =>
                    onPracticeCompetency(
                      selectedCompetency.competencyId,
                      selectedCompetency.domainId
                    )
                  }
                  className="btn-copper-primary w-full text-xs"
                >
                  <Target size={14} />
                  <span>Practice {selectedCompetency.competencyName}</span>
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
