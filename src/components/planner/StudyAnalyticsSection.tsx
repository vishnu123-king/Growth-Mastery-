import React from "react";
import { Activity, CheckCircle2, Clock, Flame, TrendingUp, AlertCircle } from "lucide-react";
import type { StudyAnalyticsSummary } from "../../types";
import { LearningSessionsHeatmap } from "./LearningSessionsHeatmap";

interface StudyAnalyticsSectionProps {
  analytics: StudyAnalyticsSummary;
  onSelectDate?: (date: string) => void;
}

export const StudyAnalyticsSection: React.FC<StudyAnalyticsSectionProps> = ({
  analytics,
  onSelectDate,
}) => {
  const maxBarMinutes = Math.max(
    60,
    ...analytics.dailySeries.map((d) => Math.max(d.plannedMinutes, d.actualMinutes))
  );

  return (
    <div className="space-y-6">
      {/* KPI Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
            <Clock size={13} className="text-[#C47C4A]" /> Study Time (7d)
          </div>
          <div className="text-2xl font-bold font-mono text-[#F3EEE6] tabular-nums">
            {analytics.totalStudyMinutesThisWeek} <span className="text-xs font-normal text-[#A8A29E]">min</span>
          </div>
          <p className="text-[11px] text-[#78716C]">
            {analytics.totalStudyMinutesLast30Days} min in last 30 days
          </p>
        </div>

        <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
            <CheckCircle2 size={13} className="text-[#6D927A]" /> Completion Rate
          </div>
          <div className="text-2xl font-bold font-mono text-[#6D927A] tabular-nums">
            {analytics.overallCompletionRate}%
          </div>
          <p className="text-[11px] text-[#78716C]">
            {analytics.tasksCompletedThisWeek} completed this week
          </p>
        </div>

        <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
            <AlertCircle size={13} className={analytics.tasksMissedCount > 0 ? "text-[#D96B6B]" : "text-[#78716C]"} /> Missed Tasks
          </div>
          <div className={`text-2xl font-bold font-mono tabular-nums ${analytics.tasksMissedCount > 0 ? "text-[#D96B6B]" : "text-[#F3EEE6]"}`}>
            {analytics.tasksMissedCount}
          </div>
          <p className="text-[11px] text-[#78716C]">
            Overdue unfinished tasks
          </p>
        </div>

        <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 sm:p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
            <Flame size={13} className="text-[#D7B87B]" /> Consistency (30d)
          </div>
          <div className="text-2xl font-bold font-mono text-[#D7B87B] tabular-nums">
            {analytics.consistencyRate}%
          </div>
          <p className="text-[11px] text-[#78716C]">
            Streak: {analytics.currentStreakDays}d · Best: {analytics.longestStreakDays}d
          </p>
        </div>
      </div>

      {/* Full-year Learning Sessions Heatmap */}
      <LearningSessionsHeatmap
        heatmap={analytics.heatmap}
        totalSessionsLastYear={analytics.totalSessionsLastYear}
        onSelectDate={onSelectDate}
        compact={false}
      />

      {/* 14-day Planned vs Actual Study Minutes */}
      <section className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#F3EEE6] flex items-center gap-2">
              <TrendingUp size={18} className="text-[#C47C4A]" />
              Daily Study Time (Last 14 Days)
            </h3>
            <p className="text-xs text-[#A8A29E] mt-0.5">
              Compares planned task duration against actual recorded study minutes.
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-[#A8A29E]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#3A3A3A] inline-block" /> Planned
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#C47C4A] inline-block" /> Actual
            </span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-2 min-w-[640px] items-end h-44 pt-4 border-b border-[#2C2C2C]">
            {analytics.dailySeries.map((pt) => {
              const plannedPct = Math.round((pt.plannedMinutes / maxBarMinutes) * 100);
              const actualPct = Math.round((pt.actualMinutes / maxBarMinutes) * 100);
              return (
                <button
                  key={pt.date}
                  type="button"
                  onClick={() => onSelectDate && onSelectDate(pt.date)}
                  className="flex flex-col items-center justify-end h-full group cursor-pointer"
                  title={`${pt.date}: ${pt.actualMinutes}m actual / ${pt.plannedMinutes}m planned (${pt.completedTasks}/${pt.totalTasks} tasks)`}
                >
                  <div className="w-full flex items-end justify-center gap-1 h-32">
                    <div
                      className="w-2.5 sm:w-3 rounded-t bg-[#333333] group-hover:bg-[#444444] transition-all"
                      style={{ height: `${pt.plannedMinutes > 0 ? Math.max(6, plannedPct) : 0}%` }}
                    />
                    <div
                      className="w-2.5 sm:w-3 rounded-t bg-[#C47C4A] group-hover:bg-[#E09257] transition-all"
                      style={{ height: `${pt.actualMinutes > 0 ? Math.max(6, actualPct) : 0}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-[#78716C] group-hover:text-[#F3EEE6] font-mono mt-2 whitespace-nowrap">
                    {pt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {analytics.dailySeries.every((d) => d.plannedMinutes === 0 && d.actualMinutes === 0) && (
          <div className="flex items-center gap-2 text-xs text-[#A8A29E] justify-center pt-1">
            <Activity size={14} className="text-[#78716C]" />
            <span>Log study sessions or schedule tasks to compare planned vs. completed study time.</span>
          </div>
        )}
      </section>
    </div>
  );
};
