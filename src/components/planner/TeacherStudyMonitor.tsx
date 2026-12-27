import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import type {
  LearningDomain,
  StudyAnalyticsSummary,
  StudyDashboardSummary,
  StudyGoal,
  SuggestedPlanTask,
  TeacherClassStudyOverview,
  TeacherSafeStudyTask,
} from "../../types";
import {
  assignTeacherStudyTask,
  fetchTeacherStudentStudySummary,
  fetchTeacherStudyOverview,
  suggestTeacherSchedule,
  type SaveTaskPayload,
} from "../../lib/plannerService";
import { StudyTaskModal } from "./StudyTaskModal";
import { LearningSessionsHeatmap } from "./LearningSessionsHeatmap";

interface TeacherStudyMonitorProps {
  courses: LearningDomain[];
}

export const TeacherStudyMonitor: React.FC<TeacherStudyMonitorProps> = ({ courses }) => {
  const [overview, setOverview] = useState<TeacherClassStudyOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Student drawer
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentDetail, setStudentDetail] = useState<{
    student: { id: string; name: string; email?: string };
    dashboard: StudyDashboardSummary;
    analytics: StudyAnalyticsSummary;
    tasks: TeacherSafeStudyTask[];
    goals: StudyGoal[];
  } | null>(null);

  // Recommend task modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignTargetId, setAssignTargetId] = useState<string>("all");

  // Suggest schedule modal
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);
  const [suggestTargetId, setSuggestTargetId] = useState<string>("");
  const [suggestDays, setSuggestDays] = useState(5);
  const [suggestMinutes, setSuggestMinutes] = useState(60);
  const [suggestedPlan, setSuggestedPlan] = useState<SuggestedPlanTask[]>([]);
  const [suggestBusy, setSuggestBusy] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);

  const loadOverview = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchTeacherStudyOverview();
      setOverview(data);
    } catch (err: any) {
      setError(err?.message || "Failed to load study planner overview.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const openStudent = async (studentId: string) => {
    setSelectedStudentId(studentId);
    setStudentLoading(true);
    setStudentDetail(null);
    try {
      const detail = await fetchTeacherStudentStudySummary(studentId);
      setStudentDetail(detail);
    } catch (err: any) {
      setError(err?.message || "Failed to load student study summary.");
      setSelectedStudentId(null);
    } finally {
      setStudentLoading(false);
    }
  };

  const handleAssignTask = async (payload: SaveTaskPayload) => {
    const res = await assignTeacherStudyTask({
      assignToAll: assignTargetId === "all",
      studentIds: assignTargetId === "all" ? undefined : [assignTargetId],
      task: payload,
    });
    setNotice(
      `Recommended study task assigned to ${res.createdCount} student${res.createdCount === 1 ? "" : "s"}.`
    );
    await loadOverview();
    if (selectedStudentId && (assignTargetId === "all" || assignTargetId === selectedStudentId)) {
      openStudent(selectedStudentId);
    }
  };

  const handlePreviewSuggestedSchedule = async () => {
    if (!suggestTargetId) return;
    setSuggestBusy(true);
    setError("");
    try {
      const res = await suggestTeacherSchedule({
        studentId: suggestTargetId,
        startDate: todayIso,
        days: suggestDays,
        minutesPerDay: suggestMinutes,
        apply: false,
      });
      setSuggestedPlan(res.plan);
    } catch (err: any) {
      setError(err?.message || "Failed to build suggested schedule.");
    } finally {
      setSuggestBusy(false);
    }
  };

  const handleApplySuggestedSchedule = async () => {
    if (!suggestTargetId) return;
    setSuggestBusy(true);
    setError("");
    try {
      const res = await suggestTeacherSchedule({
        studentId: suggestTargetId,
        startDate: todayIso,
        days: suggestDays,
        minutesPerDay: suggestMinutes,
        apply: true,
      });
      setNotice(
        `Added ${res.createdTasks.length} teacher-recommended study task${res.createdTasks.length === 1 ? "" : "s"} to the student's planner.`
      );
      setSuggestModalOpen(false);
      setSuggestedPlan([]);
      await loadOverview();
      if (selectedStudentId === suggestTargetId) {
        openStudent(suggestTargetId);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to apply suggested schedule.");
    } finally {
      setSuggestBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 gap-3">
        <Loader2 className="w-7 h-7 text-[#C47C4A] animate-spin" />
        <p className="text-xs text-[#A8A29E]">Loading class study activity...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} className="cursor-pointer">✕</button>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-[#6D927A]/15 border border-[#6D927A]/40 text-xs text-[#6D927A] flex items-center justify-between">
          <span className="flex items-center gap-2"><CheckCircle2 size={14} /> {notice}</span>
          <button type="button" onClick={() => setNotice("")} className="cursor-pointer">✕</button>
        </div>
      )}

      {/* Header actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#F3EEE6]">Study Activity Monitor</h2>
          <p className="text-xs text-[#A8A29E] mt-0.5">
            Track class completion, spot missed study tasks, and share recommended plans. Private student notes stay hidden.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadOverview}
            className="px-3 py-2 rounded-lg bg-[#222222] border border-[#2C2C2C] text-xs text-[#F3EEE6] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#2A2A2A]"
          >
            <RefreshCw size={13} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setAssignTargetId("all");
              setAssignModalOpen(true);
            }}
            className="btn-copper-primary text-xs"
          >
            <Plus size={14} /> Recommend Study Task
          </button>
        </div>
      </div>

      {/* Overview KPIs */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E] flex items-center gap-1.5">
              <Users size={13} className="text-[#C47C4A]" /> Students Active (7d)
            </span>
            <div className="text-2xl font-bold font-mono text-[#F3EEE6] tabular-nums">
              {overview.activeStudentsThisWeek} <span className="text-xs font-normal text-[#A8A29E]">/ {overview.totalStudents}</span>
            </div>
          </div>

          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E] flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-[#6D927A]" /> Avg Completion
            </span>
            <div className="text-2xl font-bold font-mono text-[#6D927A] tabular-nums">
              {overview.averageCompletionRate}%
            </div>
          </div>

          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E] flex items-center gap-1.5">
              <Clock size={13} className="text-[#D7B87B]" /> Weekly Study Time
            </span>
            <div className="text-2xl font-bold font-mono text-[#D7B87B] tabular-nums">
              {overview.totalWeeklyStudyMinutes} <span className="text-xs font-normal text-[#A8A29E]">min</span>
            </div>
          </div>

          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E] flex items-center gap-1.5">
              <AlertTriangle size={13} className={overview.studentsNeedingAttentionCount > 0 ? "text-[#D96B6B]" : "text-[#78716C]"} /> Missed Activity
            </span>
            <div className={`text-2xl font-bold font-mono tabular-nums ${overview.studentsNeedingAttentionCount > 0 ? "text-[#D96B6B]" : "text-[#F3EEE6]"}`}>
              {overview.studentsNeedingAttentionCount}
            </div>
          </div>
        </div>
      )}

      {/* Students Table */}
      <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#2C2C2C] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F3EEE6]">Student Study Completion</h3>
          <span className="text-[11px] text-[#78716C] font-mono">
            {overview?.students.length || 0} student(s)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[700px]">
            <thead>
              <tr className="border-b border-[#2C2C2C] text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
                <th className="px-5 py-3">Student</th>
                <th className="px-4 py-3">Completion</th>
                <th className="px-4 py-3">Tasks</th>
                <th className="px-4 py-3">Weekly Min</th>
                <th className="px-4 py-3">Streak</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2C]">
              {(overview?.students || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-[#A8A29E]">
                    No enrolled students found for your courses yet.
                  </td>
                </tr>
              ) : (
                overview!.students.map((st) => (
                  <tr key={st.studentId} className="hover:bg-[#222222]/60 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-[#F3EEE6]">{st.studentName}</div>
                      <div className="text-[11px] text-[#78716C]">{st.studentEmail || st.studentId}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-1.5 bg-[#262626] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${st.completionRate >= 70 ? "bg-[#6D927A]" : st.completionRate >= 40 ? "bg-[#D7B87B]" : "bg-[#D96B6B]"}`}
                            style={{ width: `${st.completionRate}%` }}
                          />
                        </div>
                        <span className="font-mono text-[#F3EEE6]">{st.completionRate}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[#D6D0C7]">
                      {st.completedTasks}/{st.totalTasks}
                      {st.overdueTasks > 0 && (
                        <span className="ml-1.5 text-[#D96B6B]">({st.overdueTasks} overdue)</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[#F3EEE6]">{st.weeklyStudyMinutes}m</td>
                    <td className="px-4 py-3.5 font-mono text-[#D7B87B]">
                      <span className="inline-flex items-center gap-1">
                        <Flame size={12} /> {st.currentStreakDays}d
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      {st.missedActivityFlag ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#D96B6B]/15 text-[#D96B6B] border border-[#D96B6B]/30">
                          Needs Follow-up
                        </span>
                      ) : st.totalTasks === 0 ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#2A2A2A] text-[#A8A29E] border border-[#333333]">
                          Not Planned
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#6D927A]/15 text-[#6D927A] border border-[#6D927A]/30">
                          On Track
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openStudent(st.studentId)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2C2C2C] text-[#F3EEE6] hover:bg-[#2B2B2B] cursor-pointer"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSuggestTargetId(st.studentId);
                          setSuggestedPlan([]);
                          setSuggestModalOpen(true);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#C47C4A]/15 border border-[#C47C4A]/40 text-[#C47C4A] hover:bg-[#C47C4A]/25 cursor-pointer inline-flex items-center gap-1"
                      >
                        <Sparkles size={11} /> Suggest Plan
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Upcoming Course & Exam Deadlines */}
      {overview && overview.upcomingDeadlines.length > 0 && (
        <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#F3EEE6] flex items-center gap-2">
            <Calendar size={15} className="text-[#C47C4A]" /> Upcoming Course & Exam Deadlines
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {overview.upcomingDeadlines.map((dl) => (
              <div
                key={dl.id}
                className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[#F3EEE6] truncate">{dl.title}</div>
                  <div className="text-[11px] text-[#A8A29E]">{dl.subtitle}</div>
                </div>
                <span className={`font-mono shrink-0 ${dl.overdue ? "text-[#D96B6B]" : "text-[#D7B87B]"}`}>
                  {dl.dueDate}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Student Detail Modal (private notes strictly omitted by server) */}
      {selectedStudentId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-[#2C2C2C] flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#F3EEE6]">
                  {studentDetail?.student.name || "Student Study Summary"}
                </h3>
                <p className="text-xs text-[#A8A29E]">
                  Study progress overview — private personal task notes are never shared.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedStudentId(null);
                  setStudentDetail(null);
                }}
                className="p-2 text-[#A8A29E] hover:text-[#F3EEE6] rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {studentLoading || !studentDetail ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#A8A29E]">
                  <Loader2 size={18} className="animate-spin text-[#C47C4A]" /> Loading summary...
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setAssignTargetId(studentDetail.student.id);
                        setAssignModalOpen(true);
                      }}
                      className="btn-copper-primary text-xs"
                    >
                      <Send size={13} /> Assign Recommended Task
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C]">
                      <div className="text-[10px] font-mono uppercase text-[#A8A29E]">Completed</div>
                      <div className="text-lg font-bold font-mono text-[#6D927A]">
                        {studentDetail.dashboard.completedTasks}/{studentDetail.dashboard.totalTasks}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C]">
                      <div className="text-[10px] font-mono uppercase text-[#A8A29E]">Overdue</div>
                      <div className="text-lg font-bold font-mono text-[#D96B6B]">
                        {studentDetail.dashboard.overdueTasks}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C]">
                      <div className="text-[10px] font-mono uppercase text-[#A8A29E]">Weekly Min</div>
                      <div className="text-lg font-bold font-mono text-[#F3EEE6]">
                        {studentDetail.analytics.totalStudyMinutesThisWeek}m
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C]">
                      <div className="text-[10px] font-mono uppercase text-[#A8A29E]">Streak</div>
                      <div className="text-lg font-bold font-mono text-[#D7B87B]">
                        {studentDetail.analytics.currentStreakDays}d
                      </div>
                    </div>
                  </div>

                  <LearningSessionsHeatmap
                    heatmap={studentDetail.analytics.heatmap}
                    totalSessionsLastYear={studentDetail.analytics.totalSessionsLastYear}
                    compact
                  />

                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[#A8A29E] font-mono">
                      Planned Study Tasks ({studentDetail.tasks.length})
                    </h4>
                    {studentDetail.tasks.length === 0 ? (
                      <p className="text-xs text-[#78716C]">No study tasks scheduled yet.</p>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {studentDetail.tasks.map((t) => (
                          <div
                            key={t.id}
                            className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C] flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`font-semibold ${t.status === "Completed" ? "line-through text-[#78716C]" : "text-[#F3EEE6]"}`}>
                                  {t.title}
                                </span>
                                {t.sourceType === "teacher_recommended" && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#C47C4A]/15 text-[#C47C4A] text-[10px] font-semibold">
                                    Teacher-Recommended
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#78716C] font-mono mt-0.5">
                                {t.scheduledDate} · {t.estimatedDuration} min · {t.priority} · {t.status}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Assign Teacher-Recommended Task Modal */}
      <StudyTaskModal
        open={assignModalOpen}
        defaultDate={todayIso}
        existingTasksForDay={[]}
        courses={courses}
        titleOverride={
          assignTargetId === "all"
            ? "Recommend Study Task to Class"
            : "Recommend Study Task to Student"
        }
        submitLabel="Assign Recommendation"
        hidePrivateNotes
        onClose={() => setAssignModalOpen(false)}
        onSave={handleAssignTask}
      />

      {/* Rule-Based Teacher Schedule Suggestion Modal */}
      {suggestModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-[#2C2C2C] flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#F3EEE6]">
                  Suggest Study Schedule
                </h3>
                <p className="text-xs text-[#A8A29E]">
                  Rule-based plan prioritizing weak competencies, overdue items, and upcoming deadlines.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSuggestModalOpen(false)}
                className="p-1.5 text-[#A8A29E] hover:text-[#F3EEE6] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Days</label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={suggestDays}
                    onChange={(e) => setSuggestDays(Number(e.target.value) || 5)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Minutes / Day</label>
                  <input
                    type="number"
                    min={30}
                    max={240}
                    step={15}
                    value={suggestMinutes}
                    onChange={(e) => setSuggestMinutes(Number(e.target.value) || 60)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handlePreviewSuggestedSchedule}
                disabled={suggestBusy}
                className="btn-charcoal-secondary text-xs w-full justify-center"
              >
                {suggestBusy ? "Building preview..." : "Preview Rule-Based Schedule"}
              </button>

              {suggestedPlan.length > 0 && (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {suggestedPlan.map((item, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C] text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#F3EEE6]">{item.title}</span>
                        <span className="font-mono text-[#D7B87B] shrink-0">
                          {item.scheduledDate} · {item.startTime}–{item.endTime}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#A8A29E]">{item.reason}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#2C2C2C]">
                <button
                  type="button"
                  onClick={() => setSuggestModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[#222222] border border-[#2C2C2C] text-xs text-[#F3EEE6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={suggestBusy || suggestedPlan.length === 0}
                  onClick={handleApplySuggestedSchedule}
                  className="btn-copper-primary text-xs disabled:opacity-50"
                >
                  Send to Student Planner
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
