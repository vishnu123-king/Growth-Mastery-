import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  Calendar,
  RefreshCw,
  Target,
  TrendingUp,
} from 'lucide-react';
import { StudentMasteryProfile as StudentMasteryProfileData } from '../types';
import {
  fetchMyMastery,
  fetchStudentMasteryForTeacher,
} from '../lib/MasteryBadgeService';
import { BadgeCollection } from './BadgeCollection';
import { StudentMasteryHeatMap } from './StudentMasteryHeatMap';

interface StudentMasteryProfileProps {
  mode: 'student' | 'teacher';
  studentId?: string;
  initialProfile?: StudentMasteryProfileData | null;
  refreshKey?: number;
  onStartAssessment?: () => void;
  onPracticeCompetency?: (competencyId: string, domainId: string) => void;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getScoreBarColor(score: number | null): string {
  if (score === null) return '#57534E';
  if (score >= 80) return '#6D927A';
  if (score >= 50) return '#D7B87B';
  return '#D96B6B';
}

function getScoreTextClass(score: number | null): string {
  if (score === null) return 'text-[#A8A29E]';
  if (score >= 80) return 'text-[#6D927A]';
  if (score >= 50) return 'text-[#D7B87B]';
  return 'text-[#D96B6B]';
}

export const StudentMasteryProfile: React.FC<StudentMasteryProfileProps> = ({
  mode,
  studentId,
  initialProfile = null,
  refreshKey = 0,
  onStartAssessment,
  onPracticeCompetency,
}) => {
  const [profile, setProfile] = useState<StudentMasteryProfileData | null>(
    initialProfile
  );
  const [loading, setLoading] = useState<boolean>(!initialProfile);
  const [error, setError] = useState<string>('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data =
        mode === 'teacher' && studentId
          ? await fetchStudentMasteryForTeacher(studentId)
          : await fetchMyMastery();
      setProfile(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load skill mastery profile.');
    } finally {
      setLoading(false);
    }
  }, [mode, studentId]);

  useEffect(() => {
    if (initialProfile && refreshKey === 0) {
      setProfile(initialProfile);
      setLoading(false);
      return;
    }
    loadProfile();
  }, [initialProfile, loadProfile, refreshKey]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading skill mastery profile">
        <div className="h-32 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl"
            />
          ))}
        </div>
        <div className="h-64 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 bg-[#1B1B1B] border border-[#D96B6B]/40 rounded-2xl text-center space-y-4">
        <AlertCircle size={24} className="text-[#D96B6B] mx-auto" />
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[#F3EEE6]">
            Could not load mastery data
          </h3>
          <p className="text-xs text-[#A8A29E] max-w-md mx-auto">{error}</p>
        </div>
        <button
          type="button"
          onClick={loadProfile}
          className="btn-charcoal-secondary text-xs mx-auto"
        >
          <RefreshCw size={14} />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  if (!profile) {
    return null;
  }

  const { summary, domains, assessmentHistory, badges, recommendedFocus } = profile;
  const hasHistory = summary.completedAssessmentsCount > 0;

  return (
    <div className="space-y-8" id="student-mastery-profile">
      {/* Header Banner */}
      <header className="p-6 sm:p-7 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1.5 min-w-0">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#D7B87B] inline-flex items-center gap-1.5">
            <TrendingUp size={13} />
            <span>
              {mode === 'teacher'
                ? 'Instructor Mastery Inspection'
                : 'Skill Mastery Engine'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-[#F3EEE6] truncate">
            {mode === 'teacher' ? profile.student.name : 'Your Skill Mastery Profile'}
          </h1>
          <p className="text-xs text-[#A8A29E] leading-relaxed max-w-2xl">
            {mode === 'teacher' ? (
              <>
                <span className="font-mono text-[#D6D0C7]">{profile.student.email}</span>{' '}
                · Calculated from the latest {summary.observationWindowSize} valid completed assessment observations per competency.
              </>
            ) : (
              <>
                Live competency mastery weighted across your latest {summary.observationWindowSize} valid assessment observations per skill, paired with permanent achievement credentials.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="px-4 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-center">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#A8A29E]">
              Overall Mastery
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums ${getScoreTextClass(
                summary.overallMastery
              )}`}
            >
              {summary.overallMastery === null ? '—' : `${summary.overallMastery}%`}
            </div>
          </div>

          <div className="px-4 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-center">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#A8A29E]">
              Badges
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#D7B87B]">
              {profile.earnedBadgesCount}/{profile.totalBadgesCount}
            </div>
          </div>

          {mode === 'student' && onStartAssessment && (
            <button
              type="button"
              onClick={onStartAssessment}
              className="btn-copper-primary text-xs"
            >
              <Target size={15} />
              <span>Take Assessment</span>
            </button>
          )}
        </div>
      </header>

      {/* Truthful empty state when zero completed assessments exist */}
      {!hasHistory && (
        <div className="p-6 sm:p-8 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-lg font-serif font-semibold text-[#F3EEE6]">
              No completed assessments yet
            </h2>
            <p className="text-xs text-[#A8A29E] max-w-xl leading-relaxed">
              {mode === 'teacher'
                ? 'This student has not completed any graded assessments yet. Competencies remain labeled Not Assessed rather than 0% until valid evidence is recorded.'
                : 'Your competencies stay labeled Not Assessed (never 0%) until you complete your first diagnostic exam. Complete an assessment to light up your heat map and unlock your first badge.'}
            </p>
          </div>
          {mode === 'student' && onStartAssessment && (
            <button
              type="button"
              onClick={onStartAssessment}
              className="btn-copper-primary text-xs shrink-0"
            >
              <span>Start First Assessment</span>
            </button>
          )}
        </div>
      )}

      {/* 1. Interactive Skill Mastery Heat Map */}
      <section className="space-y-3">
        <div>
          <h2 className="text-xl font-serif font-semibold text-[#F3EEE6]">
            Skill Mastery Heat Map
          </h2>
          <p className="text-xs text-[#A8A29E]">
            Click any competency tile to inspect historical scores, question coverage, trend delta, and next action.
          </p>
        </div>

        <StudentMasteryHeatMap
          domains={domains}
          summary={summary}
          mode={mode}
          onPracticeCompetency={onPracticeCompetency}
        />
      </section>

      {/* 2. Domain Performance + Recommended Focus */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
          <div className="border-b border-[#262626] pb-3">
            <h2 className="text-lg font-serif font-semibold text-[#F3EEE6]">
              Domain Performance
            </h2>
            <p className="text-xs text-[#A8A29E]">
              Question-weighted mastery across each learning domain
            </p>
          </div>

          {domains.length === 0 ? (
            <p className="text-xs text-[#78716C]">No learning domains available yet.</p>
          ) : (
            <div className="space-y-4">
              {domains.map((domain) => (
                <div key={domain.domainId} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-semibold text-[#F3EEE6] truncate">
                      {domain.domainName}
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums shrink-0 ${getScoreTextClass(
                        domain.masteryScore
                      )}`}
                    >
                      {domain.masteryScore === null
                        ? 'Not Assessed'
                        : `${domain.masteryScore}%`}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#282828] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${domain.masteryScore === null ? 0 : domain.masteryScore}%`,
                        backgroundColor: getScoreBarColor(domain.masteryScore),
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[#78716C] tabular-nums">
                    <span>{domain.masteredCount} mastered</span>
                    <span>{domain.developingCount} developing</span>
                    <span>{domain.needsSupportCount} needs support</span>
                    <span>
                      {domain.coveragePercentage}% coverage ({domain.totalQuestionsEvaluated} Qs)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
          <div className="border-b border-[#262626] pb-3">
            <h2 className="text-lg font-serif font-semibold text-[#F3EEE6]">
              Recommended Focus Areas
            </h2>
            <p className="text-xs text-[#A8A29E]">
              Highest-priority competencies for targeted review
            </p>
          </div>

          {recommendedFocus.length === 0 ? (
            <p className="text-xs text-[#A8A29E]">
              {hasHistory
                ? 'All assessed competencies are currently Mastered. Continue periodic reviews to sustain mastery.'
                : 'Complete an initial diagnostic assessment to generate focus priorities.'}
            </p>
          ) : (
            <div className="space-y-3">
              {recommendedFocus.map((item) => (
                <div
                  key={item.competencyId}
                  className="p-3.5 bg-[#222222] border border-[#2C2C2C] rounded-xl space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F3EEE6] truncate">
                      {item.competencyName}
                    </span>
                    <span
                      className={`text-xs font-mono font-bold tabular-nums shrink-0 ${getScoreTextClass(
                        item.masteryScore
                      )}`}
                    >
                      {item.masteryScore === null ? '—' : `${item.masteryScore}%`}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[#78716C] flex items-center gap-1.5">
                    <span className="truncate">{item.domainName}</span>
                    {item.trend === 'improving' && (
                      <ArrowUpRight size={12} className="text-[#6D927A] shrink-0" />
                    )}
                    {item.trend === 'declining' && (
                      <ArrowDownRight size={12} className="text-[#D96B6B] shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-[#A8A29E] leading-relaxed">
                    {item.action}
                  </p>
                  {mode === 'student' && onPracticeCompetency && (
                    <button
                      type="button"
                      onClick={() =>
                        onPracticeCompetency(item.competencyId, item.domainId)
                      }
                      className="text-xs font-semibold text-[#C47C4A] hover:text-[#D18958] cursor-pointer pt-0.5"
                    >
                      Launch targeted practice →
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 3. Achievement Badges Collection */}
      <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-[#262626] pb-3">
          <div>
            <h2 className="text-lg font-serif font-semibold text-[#F3EEE6] inline-flex items-center gap-2">
              <Award size={18} className="text-[#D7B87B]" />
              <span>Achievement Badges</span>
            </h2>
            <p className="text-xs text-[#A8A29E]">
              Verifiable credentials earned from completed assessment evidence
            </p>
          </div>
        </div>

        <BadgeCollection
          badges={badges}
          emptyMessage={
            mode === 'teacher'
              ? 'No badges earned by this student yet.'
              : 'Complete assessments to unlock your first achievement badge.'
          }
        />
      </section>

      {/* 4. Historical Assessment Improvement Timeline */}
      <section className="p-5 sm:p-6 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl space-y-4">
        <div className="border-b border-[#262626] pb-3">
          <h2 className="text-lg font-serif font-semibold text-[#F3EEE6]">
            Assessment History
          </h2>
          <p className="text-xs text-[#A8A29E]">
            Completed assessment records contributing to mastery calculations
          </p>
        </div>

        {assessmentHistory.length === 0 ? (
          <p className="text-xs text-[#78716C]">No completed assessments recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[#78716C] font-mono uppercase tracking-wider border-b border-[#262626]">
                <tr>
                  <th className="py-2.5 pr-4 font-semibold">Assessment</th>
                  <th className="py-2.5 pr-4 font-semibold">Domain</th>
                  <th className="py-2.5 pr-4 font-semibold">Correct</th>
                  <th className="py-2.5 pr-4 font-semibold">Score</th>
                  <th className="py-2.5 font-semibold text-right">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262626]">
                {[...assessmentHistory].reverse().map((item) => (
                  <tr key={item.resultId} className="hover:bg-[#222222]/60">
                    <td className="py-3 pr-4 font-medium text-[#F3EEE6]">
                      {item.title}
                    </td>
                    <td className="py-3 pr-4 text-[#A8A29E]">{item.domainName}</td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-[#A8A29E]">
                      {item.correctCount}/{item.totalQuestions}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`font-mono font-bold tabular-nums ${getScoreTextClass(
                          item.overallScore
                        )}`}
                      >
                        {item.overallScore}%
                      </span>
                    </td>
                    <td className="py-3 text-right font-mono text-[#78716C] whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Calendar size={11} />
                        {formatDate(item.completedAt)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
