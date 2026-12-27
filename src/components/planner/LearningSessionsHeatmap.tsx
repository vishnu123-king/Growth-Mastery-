import React, { useMemo, useState } from "react";
import type { LearningHeatmapDay } from "../../types";

interface LearningSessionsHeatmapProps {
  heatmap: LearningHeatmapDay[];
  totalSessionsLastYear: number;
  onSelectDate?: (date: string) => void;
  compact?: boolean;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_LABELS = ["", "Mon", "", "Wed", "", "Fri", ""];

const INTENSITY_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-[#262626] border-[#2F2F2F]",
  1: "bg-[#C47C4A]/25 border-[#C47C4A]/35",
  2: "bg-[#C47C4A]/50 border-[#C47C4A]/60",
  3: "bg-[#C47C4A]/78 border-[#D18958]/80",
  4: "bg-[#E09257] border-[#F0A973]",
};

function formatReadableDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export const LearningSessionsHeatmap: React.FC<LearningSessionsHeatmapProps> = ({
  heatmap,
  totalSessionsLastYear,
  onSelectDate,
  compact = false,
}) => {
  const [activeDay, setActiveDay] = useState<LearningHeatmapDay | null>(null);

  const { weeks, monthMarkers } = useMemo(() => {
    // Show recent ~26 weeks (6 months) in compact mode matching reference clarity, or full ~52 weeks when expanded
    const slice = compact ? heatmap.slice(-182) : heatmap;
    if (slice.length === 0) {
      return { weeks: [] as (LearningHeatmapDay | null)[][], monthMarkers: [] as { col: number; label: string }[] };
    }

    const first = slice[0];
    const [fy, fm, fd] = first.date.split("-").map(Number);
    const startPad = new Date(Date.UTC(fy, fm - 1, fd)).getUTCDay(); // 0 = Sun

    const padded: (LearningHeatmapDay | null)[] = Array(startPad).fill(null).concat(slice);
    const columns: (LearningHeatmapDay | null)[][] = [];
    for (let i = 0; i < padded.length; i += 7) {
      const col = padded.slice(i, i + 7);
      while (col.length < 7) col.push(null);
      columns.push(col);
    }

    const markers: { col: number; label: string }[] = [];
    let lastMonth = -1;
    columns.forEach((col, colIdx) => {
      const firstReal = col.find((c) => c !== null);
      if (!firstReal) return;
      const monthIdx = Number(firstReal.date.slice(5, 7)) - 1;
      if (monthIdx !== lastMonth) {
        markers.push({ col: colIdx, label: MONTH_NAMES[monthIdx] || "" });
        lastMonth = monthIdx;
      }
    });

    return { weeks: columns, monthMarkers: markers };
  }, [heatmap, compact]);

  const cellSize = compact ? "w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-[4px]" : "w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-[3px]";

  return (
    <section
      aria-label="Learning Sessions Activity Calendar"
      className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg sm:text-xl font-semibold text-[#F3EEE6] tracking-tight">
            Learning Sessions
          </h3>
          <p className="text-xs sm:text-sm text-[#A8A29E] mt-0.5 tabular-nums">
            {totalSessionsLastYear} {totalSessionsLastYear === 1 ? "study session" : "study sessions"} in the last year
          </p>
        </div>

        {activeDay && (
          <div className="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2C2C2C] text-[11px] text-[#F3EEE6] flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono">
            <span className="font-semibold text-[#D7B87B]">{formatReadableDate(activeDay.date)}</span>
            <span>{activeDay.sessionsCount} session{activeDay.sessionsCount === 1 ? "" : "s"}</span>
            <span>{activeDay.completedTasksCount} task{activeDay.completedTasksCount === 1 ? "" : "s"}</span>
            {activeDay.assessmentsCount > 0 && (
              <span>{activeDay.assessmentsCount} assessment{activeDay.assessmentsCount === 1 ? "" : "s"}</span>
            )}
            <span className="text-[#C47C4A]">{activeDay.studyMinutes} min</span>
          </div>
        )}
      </div>

      {weeks.length === 0 ? (
        <div className="py-10 text-center border border-dashed border-[#2C2C2C] rounded-xl text-xs text-[#A8A29E]">
          No learning activity recorded yet. Complete a study task, focus session, or assessment to populate your calendar.
        </div>
      ) : (
        <div className="overflow-x-auto pb-1">
          <div className="inline-block min-w-max">
            {/* Month labels row */}
            <div className="flex items-end mb-2 pl-8">
              {weeks.map((_, colIdx) => {
                const marker = monthMarkers.find((m) => m.col === colIdx);
                return (
                  <div
                    key={`m-${colIdx}`}
                    className={`${compact ? "w-3.5 sm:w-4 mr-1.5" : "w-3 sm:w-3.5 mr-1"} text-[10px] sm:text-[11px] font-medium text-[#A8A29E] overflow-visible whitespace-nowrap`}
                  >
                    {marker ? marker.label : ""}
                  </div>
                );
              })}
            </div>

            {/* Grid body: 7 day rows x weeks */}
            <div className="flex items-start">
              {/* Weekday axis labels */}
              <div className="flex flex-col mr-2 w-6 shrink-0">
                {DAY_LABELS.map((lbl, rowIdx) => (
                  <div
                    key={`d-${rowIdx}`}
                    className={`${compact ? "h-3.5 sm:h-4 mb-1.5" : "h-3 sm:h-3.5 mb-1"} text-[10px] text-[#78716C] flex items-center justify-end pr-0.5 font-mono`}
                  >
                    {lbl}
                  </div>
                ))}
              </div>

              {/* Week columns */}
              <div className="flex">
                {weeks.map((col, colIdx) => (
                  <div key={`w-${colIdx}`} className={`flex flex-col ${compact ? "mr-1.5" : "mr-1"}`}>
                    {col.map((cell, rowIdx) => {
                      if (!cell) {
                        return (
                          <div
                            key={`empty-${colIdx}-${rowIdx}`}
                            className={`${cellSize} ${compact ? "mb-1.5" : "mb-1"} opacity-0`}
                          />
                        );
                      }
                      const isSelected = activeDay?.date === cell.date;
                      const label = `${formatReadableDate(cell.date)}: ${cell.totalActivity} activity, ${cell.studyMinutes} min`;
                      return (
                        <button
                          key={cell.date}
                          type="button"
                          onMouseEnter={() => setActiveDay(cell)}
                          onFocus={() => setActiveDay(cell)}
                          onClick={() => {
                            setActiveDay(cell);
                            if (onSelectDate) onSelectDate(cell.date);
                          }}
                          title={label}
                          aria-label={label}
                          className={`${cellSize} ${compact ? "mb-1.5" : "mb-1"} border transition-transform cursor-pointer ${INTENSITY_CLASSES[cell.intensity]} ${
                            isSelected ? "ring-2 ring-[#F3EEE6] ring-offset-1 ring-offset-[#1B1B1B] scale-110 z-10" : "hover:scale-110"
                          }`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Legend matching reference image */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5 text-xs text-[#A8A29E]">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <span
              key={level}
              className={`inline-block w-3.5 h-3.5 rounded-[3px] border ${INTENSITY_CLASSES[level]}`}
              aria-hidden="true"
            />
          ))}
          <span>More</span>
        </div>

        <span className="text-[11px] text-[#78716C] font-mono">
          Click any day to inspect or open its tasks
        </span>
      </div>
    </section>
  );
};
