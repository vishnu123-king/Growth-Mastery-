import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Calendar as CalendarIcon,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Edit3,
  Flame,
  Loader2,
  Play,
  Plus,
  Square,
  Target,
  Trash2,
  X,
} from "lucide-react";
import type {
  LearningDomain,
  StudyAnalyticsSummary,
  StudyConflictWarning,
  StudyDashboardSummary,
  StudyDaySummary,
  StudyDeadlineItem,
  StudyGoal,
  StudyReminder,
  StudyTask,
  SuggestedPlanTask,
  User,
} from "../../types";
import {
  clearTasksForDate,
  createStudyGoal,
  createStudyTask,
  deleteStudyGoal,
  deleteStudyTask,
  dismissStudyReminder,
  fetchCalendarView,
  fetchDailyPlanner,
  fetchPlannerDashboard,
  fetchStudyAnalytics,
  fetchStudyDeadlines,
  fetchStudyGoals,
  fetchStudyReminders,
  generateStudyPlan,
  logStudySession,
  markAllRemindersRead,
  toggleStudyTaskComplete,
  updateStudyGoal,
  updateStudyTask,
  type SaveGoalPayload,
  type SaveTaskPayload,
} from "../../lib/plannerService";
import { LearningSessionsHeatmap } from "./LearningSessionsHeatmap";
import { StudyTaskModal } from "./StudyTaskModal";
import { StudyGoalsSection } from "./StudyGoalsSection";
import { StudyAnalyticsSection } from "./StudyAnalyticsSection";

interface StudyPlannerProps {
  currentUser: User;
  domains: LearningDomain[];
}

type PlannerTab = "planner" | "goals" | "deadlines" | "analytics";
type CalendarMode = "month" | "week";
type GroupMode = "time" | "priority";

const WEEKDAYS_SUN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function addMonthsIso(iso: string, delta: number): string {
  const [y, m] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return dt.toISOString().slice(0, 10);
}

function formatMonthYear(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return dt.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function formatSlashDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export const StudyPlanner: React.FC<StudyPlannerProps> = ({ currentUser, domains }) => {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [activeTab, setActiveTab] = useState<PlannerTab>("planner");
  const [calendarMode, setCalendarMode] = useState<CalendarMode>("month");
  const [anchorDate, setAnchorDate] = useState<string>(todayIso);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [groupMode, setGroupMode] = useState<GroupMode>("time");

  // Data state
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<StudyDashboardSummary | null>(null);
  const [calendarDays, setCalendarDays] = useState<StudyDaySummary[]>([]);
  const [calendarTasks, setCalendarTasks] = useState<StudyTask[]>([]);
  const [dailyTasks, setDailyTasks] = useState<StudyTask[]>([]);
  const [dailyDeadlines, setDailyDeadlines] = useState<StudyDeadlineItem[]>([]);
  const [goals, setGoals] = useState<StudyGoal[]>([]);
  const [deadlines, setDeadlines] = useState<StudyDeadlineItem[]>([]);
  const [analytics, setAnalytics] = useState<StudyAnalyticsSummary | null>(null);
  const [reminders, setReminders] = useState<StudyReminder[]>([]);
  const [unreadRemindersCount, setUnreadRemindersCount] = useState(0);

  // UI feedback
  const [errorMsg, setErrorMsg] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [warnings, setWarnings] = useState<StudyConflictWarning[]>([]);
  const [remindersOpen, setRemindersOpen] = useState(false);

  // Task Modal
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [slotDefaults, setSlotDefaults] = useState<{ start?: string; end?: string }>({});

  // Clear-day confirmation modal
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Rule-Based Plan Generator Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [planDays, setPlanDays] = useState(5);
  const [planMinutesPerDay, setPlanMinutesPerDay] = useState(90);
  const [planStartDate, setPlanStartDate] = useState(todayIso);
  const [planPreview, setPlanPreview] = useState<SuggestedPlanTask[]>([]);
  const [planBusy, setPlanBusy] = useState(false);

  // Study Session Focus Timer / Manual Log Modal
  const [activeTimerTask, setActiveTimerTask] = useState<StudyTask | null>(null);
  const [timerStartedAt, setTimerStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [manualMinutes, setManualMinutes] = useState("25");
  const [sessionModalOpen, setSessionModalOpen] = useState(false);

  useEffect(() => {
    if (!timerStartedAt) return;
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - timerStartedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerStartedAt]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? "" : cur)), 3500);
  };

  const loadAll = useCallback(
    async (opts?: { silent?: boolean; calMode?: CalendarMode; anchor?: string; selDate?: string }) => {
      const mode = opts?.calMode ?? calendarMode;
      const anc = opts?.anchor ?? anchorDate;
      const sel = opts?.selDate ?? selectedDate;
      if (!opts?.silent) setLoading(true);
      setErrorMsg("");
      try {
        const [dashRes, calRes, dayRes, goalsRes, dlRes, analyticsRes, remRes] = await Promise.all([
          fetchPlannerDashboard(),
          fetchCalendarView(mode, anc),
          fetchDailyPlanner(sel),
          fetchStudyGoals(),
          fetchStudyDeadlines(),
          fetchStudyAnalytics(365),
          fetchStudyReminders(),
        ]);
        setDashboard(dashRes);
        setCalendarDays(calRes.days);
        setCalendarTasks(calRes.tasks);
        setDailyTasks(dayRes.tasks);
        setDailyDeadlines(dayRes.deadlines);
        setGoals(goalsRes.goals);
        setDeadlines(dlRes.deadlines);
        setAnalytics(analyticsRes);
        setReminders(remRes.reminders);
        setUnreadRemindersCount(remRes.unreadCount);
      } catch (err: any) {
        setErrorMsg(err?.message || "Failed to load Study Planner data.");
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [calendarMode, anchorDate, selectedDate]
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSelectDate = (dateIso: string) => {
    setSelectedDate(dateIso);
    if (dateIso.slice(0, 7) !== anchorDate.slice(0, 7) && calendarMode === "month") {
      setAnchorDate(dateIso);
    } else if (calendarMode === "week") {
      setAnchorDate(dateIso);
    }
  };

  const handleNavigateCalendar = (direction: -1 | 1) => {
    if (calendarMode === "month") {
      setAnchorDate((prev) => addMonthsIso(prev, direction));
    } else {
      setAnchorDate((prev) => addDaysIso(prev, direction * 7));
    }
  };

  const handleJumpToday = () => {
    setAnchorDate(todayIso);
    setSelectedDate(todayIso);
  };

  const handleSaveTask = async (payload: SaveTaskPayload) => {
    if (editingTask) {
      const res = await updateStudyTask(editingTask.id, payload);
      setWarnings(res.warnings || []);
      showToast("Study task updated.");
    } else {
      const res = await createStudyTask(payload);
      setWarnings(res.warnings || []);
      showToast("Study task added.");
      if (payload.scheduledDate !== selectedDate) {
        setSelectedDate(payload.scheduledDate);
        setAnchorDate(payload.scheduledDate);
      }
    }
    await loadAll({ silent: true, selDate: payload.scheduledDate });
  };

  const handleToggleTask = async (task: StudyTask) => {
    try {
      await toggleStudyTaskComplete(task.id);
      showToast(task.status === "Completed" ? "Marked incomplete." : "Task completed!");
      await loadAll({ silent: true });
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update task.");
    }
  };

  const handleDeleteTask = async (task: StudyTask) => {
    try {
      await deleteStudyTask(task.id);
      showToast("Task deleted.");
      await loadAll({ silent: true });
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to delete task.");
    }
  };

  const handleClearSelectedDay = async () => {
    try {
      const res = await clearTasksForDate(selectedDate);
      setConfirmClearOpen(false);
      showToast(`Cleared ${res.removedCount} personal task${res.removedCount === 1 ? "" : "s"} for ${formatShortDate(selectedDate)}.`);
      await loadAll({ silent: true });
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to clear tasks.");
    }
  };

  const handleCreateGoal = async (payload: SaveGoalPayload) => {
    await createStudyGoal(payload);
    showToast("Study goal created.");
    await loadAll({ silent: true });
  };

  const handleUpdateGoal = async (goalId: string, payload: Partial<SaveGoalPayload>) => {
    await updateStudyGoal(goalId, payload);
    showToast("Study goal updated.");
    await loadAll({ silent: true });
  };

  const handleDeleteGoal = async (goalId: string) => {
    await deleteStudyGoal(goalId);
    showToast("Study goal deleted.");
    await loadAll({ silent: true });
  };

  const handlePreviewPlan = async () => {
    setPlanBusy(true);
    setErrorMsg("");
    try {
      const res = await generateStudyPlan({
        startDate: planStartDate,
        days: planDays,
        minutesPerDay: planMinutesPerDay,
        apply: false,
      });
      setPlanPreview(res.plan);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to build study plan preview.");
    } finally {
      setPlanBusy(false);
    }
  };

  const handleApplyPlan = async () => {
    setPlanBusy(true);
    setErrorMsg("");
    try {
      const res = await generateStudyPlan({
        startDate: planStartDate,
        days: planDays,
        minutesPerDay: planMinutesPerDay,
        apply: true,
      });
      setPlanModalOpen(false);
      setPlanPreview([]);
      showToast(`Added ${res.createdTasks.length} scheduled study task${res.createdTasks.length === 1 ? "" : "s"} to your planner.`);
      await loadAll({ silent: true });
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to apply study plan.");
    } finally {
      setPlanBusy(false);
    }
  };

  const handleDismissReminder = async (id: string) => {
    await dismissStudyReminder(id);
    await loadAll({ silent: true });
  };

  const handleMarkAllRead = async () => {
    await markAllRemindersRead();
    setUnreadRemindersCount(0);
    setReminders((prev) => prev.map((r) => ({ ...r, read: true })));
  };

  const openFocusSession = (task?: StudyTask) => {
    setActiveTimerTask(task || null);
    setManualMinutes(task ? String(task.estimatedDuration) : "30");
    setTimerStartedAt(null);
    setElapsedSeconds(0);
    setSessionModalOpen(true);
  };

  const handleLogSession = async (markCompleted: boolean) => {
    try {
      const durationMin = timerStartedAt
        ? Math.max(1, Math.round(elapsedSeconds / 60))
        : Math.max(1, Math.round(Number(manualMinutes) || 30));
      const ended = new Date();
      const started = new Date(ended.getTime() - durationMin * 60_000);
      await logStudySession({
        taskId: activeTimerTask?.id,
        courseId: activeTimerTask?.courseId,
        competencyId: activeTimerTask?.competencyId,
        startedAt: started.toISOString(),
        endedAt: ended.toISOString(),
        actualDuration: durationMin,
        completionStatus: markCompleted ? "completed" : "partial",
        markTaskCompleted: markCompleted,
      });
      setTimerStartedAt(null);
      setElapsedSeconds(0);
      setSessionModalOpen(false);
      showToast(`Logged ${durationMin}-minute study session.`);
      await loadAll({ silent: true });
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to log study session.");
    }
  };

  const selectedDaySummary = calendarDays.find((d) => d.date === selectedDate);
  const selectedDayPct =
    dailyTasks.length > 0
      ? Math.round((dailyTasks.filter((t) => t.status === "Completed").length / dailyTasks.length) * 100)
      : 0;

  const groupedDailyTasks = useMemo(() => {
    if (groupMode === "priority") {
      const order = { High: 0, Medium: 1, Low: 2 };
      const sorted = [...dailyTasks].sort((a, b) => order[a.priority] - order[b.priority]);
      return [
        { label: "High Priority", items: sorted.filter((t) => t.priority === "High") },
        { label: "Medium Priority", items: sorted.filter((t) => t.priority === "Medium") },
        { label: "Low Priority", items: sorted.filter((t) => t.priority === "Low") },
      ].filter((g) => g.items.length > 0);
    }
    return [{ label: "Scheduled Order", items: dailyTasks }];
  }, [dailyTasks, groupMode]);

  const greetingHour = new Date().getHours();
  const greeting =
    greetingHour < 12 ? "Good morning" : greetingHour < 17 ? "Good afternoon" : "Good evening";

  if (loading && !dashboard) {
    return (
      <div className="flex flex-col items-center justify-center p-20 space-y-3">
        <Loader2 className="w-8 h-8 text-[#C47C4A] animate-spin" />
        <p className="text-xs text-[#A8A29E] font-medium">Loading your Smart Study Planner...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6" id="smart-study-planner">
      {/* Notifications */}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><AlertTriangle size={15} /> {errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg("")} className="cursor-pointer">✕</button>
        </div>
      )}
      {toastMsg && (
        <div className="p-3.5 rounded-xl bg-[#6D927A]/15 border border-[#6D927A]/40 text-xs text-[#6D927A] flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><CheckCircle2 size={15} /> {toastMsg}</span>
          <button type="button" onClick={() => setToastMsg("")} className="cursor-pointer">✕</button>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[#D7B87B]/10 border border-[#D7B87B]/35 text-xs text-[#D7B87B] flex items-start justify-between gap-2">
          <div className="space-y-1">
            {warnings.map((w, i) => (
              <div key={i} className="flex items-center gap-2">
                <AlertTriangle size={13} className="shrink-0" />
                <span>{w.message}</span>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setWarnings([])} className="cursor-pointer">✕</button>
        </div>
      )}

      {/* HEADER (matches reference image top bar) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#2C2C2C] pb-5">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F3EEE6] tracking-tight">
            Study Planner
          </h1>
          <p className="text-xs sm:text-sm text-[#A8A29E] mt-1">
            {greeting}, {currentUser.name || "Scholar"} — plan your study sessions and track your progress ({formatShortDate(todayIso)}).
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Reminders bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setRemindersOpen((o) => !o)}
              className="px-3 py-2 rounded-lg bg-[#222222] hover:bg-[#2A2A2A] border border-[#2C2C2C] text-xs text-[#F3EEE6] inline-flex items-center gap-1.5 cursor-pointer min-h-[40px]"
              aria-label="Open study reminders"
            >
              <Bell size={15} className={unreadRemindersCount > 0 ? "text-[#D7B87B]" : "text-[#A8A29E]"} />
              <span className="hidden sm:inline">Reminders</span>
              {unreadRemindersCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#C47C4A] text-white text-[10px] font-bold font-mono leading-none">
                  {unreadRemindersCount}
                </span>
              )}
            </button>

            {remindersOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl shadow-2xl z-40 overflow-hidden">
                <div className="px-4 py-3 border-b border-[#2C2C2C] flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F3EEE6]">
                    Reminders ({reminders.length})
                  </span>
                  <div className="flex items-center gap-2">
                    {unreadRemindersCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-[11px] text-[#C47C4A] hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRemindersOpen(false)}
                      className="text-[#A8A29E] hover:text-[#F3EEE6] cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#2C2C2C]">
                  {reminders.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#A8A29E]">
                      All caught up — no pending reminders.
                    </div>
                  ) : (
                    reminders.map((rem) => (
                      <div key={rem.id} className="p-3.5 flex items-start justify-between gap-2.5 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                rem.severity === "urgent"
                                  ? "bg-[#D96B6B]"
                                  : rem.severity === "warning"
                                    ? "bg-[#D7B87B]"
                                    : "bg-[#6D927A]"
                              }`}
                            />
                            <span className={`font-semibold truncate ${rem.read ? "text-[#A8A29E]" : "text-[#F3EEE6]"}`}>
                              {rem.title}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#A8A29E]">{rem.message}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDismissReminder(rem.id)}
                          className="text-[#78716C] hover:text-[#F3EEE6] p-1 cursor-pointer shrink-0"
                          title="Dismiss reminder"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Month / Week Toggle */}
          <button
            type="button"
            onClick={() => setCalendarMode((m) => (m === "month" ? "week" : "month"))}
            className="btn-copper-primary text-xs min-h-[40px]"
          >
            <CalendarDays size={15} />
            <span>{calendarMode === "month" ? "Week" : "Month"}</span>
          </button>
        </div>
      </div>

      {/* SECTION TABS */}
      <div className="flex border-b border-[#2C2C2C] text-xs font-semibold overflow-x-auto gap-1">
        {(
          [
            { id: "planner", label: "Planner", icon: CalendarIcon },
            { id: "goals", label: `Goals (${goals.length})`, icon: Target },
            { id: "deadlines", label: `Deadlines (${deadlines.filter((d) => !d.completed).length})`, icon: Clock },
            { id: "analytics", label: "Analytics", icon: Flame },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`pb-3 px-3.5 transition-all cursor-pointer border-b-2 whitespace-nowrap flex items-center gap-2 ${
                isActive
                  ? "border-[#C47C4A] text-[#C47C4A] font-bold bg-[#C47C4A]/10 rounded-t"
                  : "border-transparent text-[#A8A29E] hover:text-[#F3EEE6]"
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* COMPACT KPI SUMMARY ROW */}
      {dashboard && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl p-4 space-y-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#A8A29E]">Today's Progress</span>
            <div className="flex items-baseline justify-between">
              <span className="text-xl font-bold font-mono text-[#F3EEE6]">{dashboard.todayCompletionRate}%</span>
              <span className="text-[11px] font-mono text-[#A8A29E]">
                {dashboard.todayCompletedTasks}/{dashboard.todayTotalTasks} done
              </span>
            </div>
            <div className="w-full h-1.5 bg-[#262626] rounded-full overflow-hidden">
              <div className="h-full bg-[#C47C4A] rounded-full transition-all" style={{ width: `${dashboard.todayCompletionRate}%` }} />
            </div>
          </div>

          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl p-4 space-y-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#A8A29E]">Task Breakdown</span>
            <div className="text-xl font-bold font-mono text-[#F3EEE6]">
              {dashboard.completedTasks} <span className="text-xs font-normal text-[#A8A29E]">/ {dashboard.totalTasks}</span>
            </div>
            <p className="text-[11px] text-[#78716C] font-mono">
              {dashboard.pendingTasks} pending · <span className={dashboard.overdueTasks > 0 ? "text-[#D96B6B]" : ""}>{dashboard.overdueTasks} overdue</span>
            </p>
          </div>

          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl p-4 space-y-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#A8A29E]">Weekly Completion</span>
            <div className="text-xl font-bold font-mono text-[#6D927A]">{dashboard.weeklyCompletionRate}%</div>
            <p className="text-[11px] text-[#78716C] font-mono">
              {dashboard.weeklyActualMinutes}m logged / {dashboard.weeklyPlannedMinutes}m planned
            </p>
          </div>

          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl p-4 space-y-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#A8A29E]">Upcoming Deadlines</span>
            <div className="text-xl font-bold font-mono text-[#D7B87B]">{dashboard.upcomingDeadlinesCount}</div>
            <p className="text-[11px] text-[#78716C] font-mono">
              {dashboard.activeGoalsCount} active goal{dashboard.activeGoalsCount === 1 ? "" : "s"}
            </p>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: PLANNER (REFERENCE LAYOUT) ==================== */}
      {activeTab === "planner" && (
        <div className="space-y-6">
          {/* Main 2-column Calendar + 3-card Sidebar */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT (~70%): Monthly or Weekly Calendar */}
            <div className="lg:col-span-8 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#F3EEE6]">
                  {calendarMode === "month"
                    ? formatMonthYear(anchorDate)
                    : `Week of ${formatShortDate(calendarDays[0]?.date || anchorDate)}`}
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleJumpToday}
                    className="px-2.5 py-1.5 rounded-lg bg-[#222222] hover:bg-[#2B2B2B] border border-[#2C2C2C] text-[11px] font-medium text-[#F3EEE6] cursor-pointer"
                  >
                    {calendarMode === "month" ? "Today" : "Current Week"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigateCalendar(-1)}
                    className="p-1.5 rounded-lg bg-[#222222] hover:bg-[#2B2B2B] border border-[#2C2C2C] text-[#F3EEE6] cursor-pointer"
                    aria-label={calendarMode === "month" ? "Previous month" : "Previous week"}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigateCalendar(1)}
                    className="p-1.5 rounded-lg bg-[#222222] hover:bg-[#2B2B2B] border border-[#2C2C2C] text-[#F3EEE6] cursor-pointer"
                    aria-label={calendarMode === "month" ? "Next month" : "Next week"}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                {calendarMode === "month" ? (
                  <div className="min-w-[540px]">
                    <div className="grid grid-cols-7 text-center text-xs font-semibold text-[#A8A29E] pb-2 border-b border-[#2C2C2C]">
                      {WEEKDAYS_SUN.map((wd) => (
                        <div key={wd} className="py-1">
                          {wd}
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1.5 pt-2">
                      {calendarDays.map((day) => {
                        const inCurrentMonth = day.date.slice(0, 7) === anchorDate.slice(0, 7);
                        const isSelected = day.date === selectedDate;
                        const isToday = day.date === todayIso;
                        const isComplete = day.totalTasks > 0 && day.completionRate === 100;
                        const dayNum = Number(day.date.slice(8, 10));

                        return (
                          <button
                            key={day.date}
                            type="button"
                            onClick={() => handleSelectDate(day.date)}
                            className={`min-h-[78px] p-2 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                              isSelected
                                ? "bg-[#C47C4A]/18 border-[#C47C4A] ring-1 ring-[#C47C4A]/50"
                                : isComplete
                                  ? "bg-[#6D927A]/12 border-[#6D927A]/40 hover:border-[#6D927A]"
                                  : isToday
                                    ? "bg-[#222222] border-[#D7B87B]/60 hover:border-[#D7B87B]"
                                    : inCurrentMonth
                                      ? "bg-[#202020] border-[#2C2C2C] hover:border-[#3D3D3D]"
                                      : "bg-[#191919] border-[#242424] opacity-45 hover:opacity-80"
                            }`}
                          >
                            <div className="flex items-center justify-between w-full">
                              <span
                                className={`text-xs font-mono font-semibold ${
                                  isSelected || isToday ? "text-[#F3EEE6]" : "text-[#D6D0C7]"
                                }`}
                              >
                                {dayNum}
                              </span>
                              <div className="flex items-center gap-1">
                                {day.hasDeadline && (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-[#D96B6B]"
                                    title="Deadline on this day"
                                  />
                                )}
                                {day.totalTasks > 0 && (
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold ${
                                      isComplete
                                        ? "bg-[#6D927A]/25 text-[#6D927A]"
                                        : "bg-[#C47C4A]/20 text-[#C47C4A]"
                                    }`}
                                  >
                                    {isComplete ? "✓" : day.totalTasks}
                                  </span>
                                )}
                              </div>
                            </div>

                            {day.totalTasks > 0 ? (
                              <div className="space-y-1 w-full">
                                <div className="w-full h-1 bg-[#2D2D2D] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${isComplete ? "bg-[#6D927A]" : "bg-[#C47C4A]"}`}
                                    style={{ width: `${day.completionRate}%` }}
                                  />
                                </div>
                                <span
                                  className={`text-[10px] font-medium block truncate ${
                                    isComplete ? "text-[#6D927A]" : "text-[#A8A29E]"
                                  }`}
                                >
                                  {isComplete ? "✓ Complete!" : `${day.completionRate}% complete`}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[10px] text-[#57534E]">&nbsp;</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  /* Week View */
                  <div className="grid grid-cols-7 gap-2 min-w-[680px]">
                    {calendarDays.map((day, idx) => {
                      const isSelected = day.date === selectedDate;
                      const isToday = day.date === todayIso;
                      const dayTasksList = calendarTasks.filter((t) => t.scheduledDate === day.date);
                      return (
                        <button
                          key={day.date}
                          type="button"
                          onClick={() => handleSelectDate(day.date)}
                          className={`min-h-[210px] p-2.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer transition-all ${
                            isSelected
                              ? "bg-[#C47C4A]/15 border-[#C47C4A]"
                              : isToday
                                ? "bg-[#222222] border-[#D7B87B]/60"
                                : "bg-[#202020] border-[#2C2C2C] hover:border-[#3D3D3D]"
                          }`}
                        >
                          <div className="flex items-center justify-between w-full border-b border-[#2C2C2C] pb-1.5">
                            <div>
                              <div className="text-[10px] font-mono uppercase text-[#A8A29E]">
                                {WEEKDAYS_SUN[idx]}
                              </div>
                              <div className="text-sm font-bold font-mono text-[#F3EEE6]">
                                {Number(day.date.slice(8, 10))}
                              </div>
                            </div>
                            {day.totalTasks > 0 && (
                              <span className="text-[10px] font-mono text-[#D7B87B]">
                                {day.completionRate}%
                              </span>
                            )}
                          </div>
                          <div className="space-y-1 flex-1 overflow-hidden">
                            {dayTasksList.slice(0, 4).map((t) => (
                              <div
                                key={t.id}
                                className={`p-1.5 rounded text-[10px] truncate border ${
                                  t.status === "Completed"
                                    ? "bg-[#6D927A]/15 border-[#6D927A]/30 text-[#6D927A] line-through"
                                    : "bg-[#282828] border-[#333333] text-[#F3EEE6]"
                                }`}
                              >
                                {t.startTime ? `${t.startTime} ` : ""}
                                {t.title}
                              </div>
                            ))}
                            {dayTasksList.length > 4 && (
                              <div className="text-[10px] text-[#A8A29E] font-mono">
                                +{dayTasksList.length - 4} more
                              </div>
                            )}
                          </div>
                          {day.totalTasks > 0 && (
                            <div className="w-full h-1 bg-[#2D2D2D] rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${day.completionRate === 100 ? "bg-[#6D927A]" : "bg-[#C47C4A]"}`}
                                style={{ width: `${day.completionRate}%` }}
                              />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT (~30%): 3 Stacked Sidebar Cards matching reference image */}
            <div className="lg:col-span-4 space-y-4">
              {/* 1. Study Streak Card */}
              <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#C47C4A]/20 border border-[#C47C4A]/40 flex items-center justify-center shrink-0">
                    <Flame size={18} className="text-[#C47C4A]" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#F3EEE6]">Study Streak</h3>
                </div>

                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-bold font-mono text-[#C47C4A] tabular-nums">
                    {dashboard?.currentStreakDays ?? 0}
                  </span>
                  <span className="text-xs text-[#A8A29E]">
                    {(dashboard?.currentStreakDays ?? 0) === 1 ? "day" : "days"}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {Array.from({ length: 7 }).map((_, i) => (
                    <span
                      key={i}
                      className={`w-2 h-2 rounded-full ${
                        i < Math.min(7, dashboard?.currentStreakDays ?? 0)
                          ? "bg-[#C47C4A]"
                          : "bg-[#2E2E2E]"
                      }`}
                    />
                  ))}
                  <span className="text-[11px] text-[#A8A29E] ml-1.5">
                    {(dashboard?.currentStreakDays ?? 0) >= 7
                      ? "Weekly goal hit!"
                      : (dashboard?.currentStreakDays ?? 0) > 0
                        ? "Keep it up!"
                        : "Start today!"}
                  </span>
                </div>
              </div>

              {/* 2. Smart Study Assistant Card (STRICTLY RULE-BASED, NO AI CLAIM) */}
              <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 space-y-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#D7B87B]/15 border border-[#D7B87B]/35 flex items-center justify-center shrink-0">
                    <Compass size={18} className="text-[#D7B87B]" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#F3EEE6]">Smart Study Assistant</h3>
                    <p className="text-[11px] text-[#A8A29E]">Rule-Based Planner</p>
                  </div>
                </div>

                <p className="text-xs text-[#D6D0C7] leading-relaxed">
                  Build a balanced multi-day plan from your weak skills, overdue tasks, open time slots, and upcoming deadlines.
                </p>

                {dashboard && dashboard.recommendations.length > 0 && (
                  <div className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C] space-y-1">
                    <div className="text-[11px] font-semibold text-[#D7B87B]">
                      {dashboard.recommendations[0].title}
                    </div>
                    <p className="text-[11px] text-[#A8A29E] leading-relaxed">
                      {dashboard.recommendations[0].description}
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setPlanStartDate(selectedDate);
                    setPlanPreview([]);
                    setPlanModalOpen(true);
                  }}
                  className="btn-copper-primary text-xs w-full justify-center"
                >
                  Generate Study Plan
                </button>
              </div>

              {/* 3. Quick Actions Card */}
              <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#6D927A]/15 border border-[#6D927A]/35 flex items-center justify-center shrink-0">
                    <Plus size={18} className="text-[#6D927A]" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#F3EEE6]">Quick Actions</h3>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEditingTask(null);
                    setSlotDefaults({});
                    setTaskModalOpen(true);
                  }}
                  className="w-full p-3 rounded-xl bg-[#222222] hover:bg-[#2A2A2A] border border-[#2C2C2C] flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-full bg-[#C47C4A]/20 text-[#C47C4A] flex items-center justify-center shrink-0">
                    <Plus size={16} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F3EEE6]">Add New Task</div>
                    <div className="text-[11px] text-[#A8A29E]">For {formatShortDate(selectedDate)}</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => openFocusSession()}
                  className="w-full p-3 rounded-xl bg-[#222222] hover:bg-[#2A2A2A] border border-[#2C2C2C] flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-full bg-[#6D927A]/20 text-[#6D927A] flex items-center justify-center shrink-0">
                    <Play size={14} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F3EEE6]">Log Study Session</div>
                    <div className="text-[11px] text-[#A8A29E]">Timer or manual duration</div>
                  </div>
                </button>
              </div>
            </div>
          </div>

          {/* BOTTOM FULL-WIDTH: Tasks for Selected Date (matching reference image) */}
          <section className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#2C2C2C] pb-4">
              <div>
                <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#F3EEE6]">
                  Tasks for {formatSlashDate(selectedDate)}
                </h2>
                {selectedDaySummary?.overloadWarning && (
                  <p className="text-xs text-[#D7B87B] mt-1 flex items-center gap-1.5">
                    <AlertTriangle size={13} /> Heavy schedule on this date — consider shifting a lower-priority task.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGroupMode((g) => (g === "time" ? "priority" : "time"))}
                  className="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2C2C2C] text-[11px] text-[#D6D0C7] hover:text-[#F3EEE6] cursor-pointer"
                >
                  Group: {groupMode === "time" ? "Time" : "Priority"}
                </button>

                <span className="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2C2C2C] text-[11px] font-mono text-[#F3EEE6]">
                  {selectedDayPct}% Complete
                </span>

                {dailyTasks.some((t) => t.sourceType === "personal") && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#D96B6B]/10 hover:bg-[#D96B6B]/20 border border-[#D96B6B]/30 text-[11px] font-semibold text-[#D96B6B] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X size={12} /> Clear All
                  </button>
                )}
              </div>
            </div>

            {dailyDeadlines.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {dailyDeadlines.map((dl) => (
                  <div
                    key={dl.id}
                    className="px-3 py-1.5 rounded-lg bg-[#D96B6B]/12 border border-[#D96B6B]/30 text-[11px] text-[#D96B6B] font-medium flex items-center gap-1.5"
                  >
                    <Clock size={12} />
                    <span>Deadline: {dl.title}</span>
                  </div>
                ))}
              </div>
            )}

            {dailyTasks.length === 0 ? (
              <div className="py-12 border border-dashed border-[#2C2C2C] rounded-xl text-center space-y-2.5">
                <CalendarIcon className="w-8 h-8 text-[#57534E] mx-auto" />
                <p className="text-sm font-semibold text-[#F3EEE6]">No tasks scheduled for {formatShortDate(selectedDate)}</p>
                <p className="text-xs text-[#A8A29E]">Add a focused study task or generate a rule-based multi-day plan.</p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingTask(null);
                    setSlotDefaults({});
                    setTaskModalOpen(true);
                  }}
                  className="btn-copper-primary text-xs mx-auto"
                >
                  <Plus size={14} /> Add Task For {formatShortDate(selectedDate)}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {groupedDailyTasks.map((group) => (
                  <div key={group.label} className="space-y-2.5">
                    {groupMode === "priority" && (
                      <h4 className="text-[11px] font-mono uppercase tracking-wider text-[#A8A29E]">
                        {group.label}
                      </h4>
                    )}
                    {group.items.map((task) => {
                      const done = task.status === "Completed";
                      const overdue = !done && task.scheduledDate < todayIso;
                      const prioColor =
                        task.priority === "High"
                          ? "bg-[#D96B6B]/15 text-[#D96B6B] border-[#D96B6B]/30"
                          : task.priority === "Medium"
                            ? "bg-[#D7B87B]/15 text-[#D7B87B] border-[#D7B87B]/30"
                            : "bg-[#6D927A]/15 text-[#6D927A] border-[#6D927A]/30";

                      return (
                        <div
                          key={task.id}
                          className={`p-4 rounded-xl border flex items-start gap-3.5 transition-colors ${
                            done
                              ? "bg-[#1E221F] border-[#6D927A]/30"
                              : overdue
                                ? "bg-[#241C1C] border-[#D96B6B]/35"
                                : "bg-[#222222] border-[#2C2C2C] hover:border-[#3A3A3A]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleTask(task)}
                            className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 cursor-pointer transition-colors ${
                              done
                                ? "bg-[#6D927A] border-[#6D927A] text-white"
                                : "border-[#57534E] hover:border-[#C47C4A]"
                            }`}
                            aria-label={done ? `Mark ${task.title} incomplete` : `Complete ${task.title}`}
                          >
                            {done && <Check size={13} strokeWidth={3} />}
                          </button>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-sm font-semibold ${
                                  done ? "line-through text-[#78716C]" : "text-[#F3EEE6]"
                                }`}
                              >
                                {task.title}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${prioColor}`}>
                                {task.priority}
                              </span>
                              {task.sourceType === "teacher_recommended" && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#C47C4A]/15 text-[#C47C4A] border border-[#C47C4A]/35">
                                  Teacher Recommended{task.assignedByName ? ` · ${task.assignedByName}` : ""}
                                </span>
                              )}
                              {overdue && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#D96B6B]/15 text-[#D96B6B]">
                                  Overdue
                                </span>
                              )}
                              {task.courseName && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#2C2C2C] text-[#D6D0C7]">
                                  {task.courseName}
                                </span>
                              )}
                            </div>

                            {task.description && (
                              <p className="text-xs text-[#A8A29E] line-clamp-2 leading-relaxed">
                                {task.description}
                              </p>
                            )}

                            {task.startTime && task.endTime && (
                              <p className="text-[11px] font-mono text-[#78716C]">
                                {task.startTime} – {task.endTime}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-1 rounded-md bg-[#1B1B1B] border border-[#2C2C2C] text-[11px] font-mono text-[#D6D0C7]">
                              {task.estimatedDuration}m
                            </span>
                            {!done && (
                              <button
                                type="button"
                                onClick={() => openFocusSession(task)}
                                className="p-1.5 rounded-lg text-[#6D927A] hover:bg-[#6D927A]/15 cursor-pointer"
                                title="Start or log study session"
                                aria-label={`Start session for ${task.title}`}
                              >
                                <Play size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTask(task);
                                setSlotDefaults({});
                                setTaskModalOpen(true);
                              }}
                              className="p-1.5 rounded-lg text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#2C2C2C] cursor-pointer"
                              title="Edit task"
                              aria-label={`Edit ${task.title}`}
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTask(task)}
                              className="p-1.5 rounded-lg text-[#A8A29E] hover:text-[#D96B6B] hover:bg-[#2C2C2C] cursor-pointer"
                              title="Delete task"
                              aria-label={`Delete ${task.title}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* DAY-WISE USAGE HEATMAP CALENDAR (matches second reference image) */}
          {analytics && (
            <LearningSessionsHeatmap
              heatmap={analytics.heatmap}
              totalSessionsLastYear={analytics.totalSessionsLastYear}
              onSelectDate={(d) => handleSelectDate(d)}
              compact
            />
          )}

          {/* Additional Rule-Based Insights Strip */}
          {dashboard && dashboard.recommendations.length > 1 && (
            <section className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#F3EEE6] flex items-center gap-2">
                  <Compass size={15} className="text-[#D7B87B]" /> Rule-Based Study Suggestions
                </h3>
                <span className="text-[11px] font-mono text-[#78716C]">Deterministic logic</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {dashboard.recommendations.slice(1, 7).map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3.5 rounded-xl bg-[#222222] border border-[#2C2C2C] space-y-1.5 flex flex-col justify-between"
                  >
                    <div className="space-y-1">
                      <div className={`text-xs font-semibold ${rec.severity === "warning" ? "text-[#D7B87B]" : rec.severity === "success" ? "text-[#6D927A]" : "text-[#F3EEE6]"}`}>
                        {rec.title}
                      </div>
                      <p className="text-[11px] text-[#A8A29E] leading-relaxed">{rec.description}</p>
                    </div>
                    {rec.suggestedSlot && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTask(null);
                          setSelectedDate(rec.suggestedSlot!.date);
                          setSlotDefaults({
                            start: rec.suggestedSlot!.startTime,
                            end: rec.suggestedSlot!.endTime,
                          });
                          setTaskModalOpen(true);
                        }}
                        className="text-[11px] font-semibold text-[#C47C4A] hover:underline text-left cursor-pointer mt-1"
                      >
                        Schedule {rec.suggestedSlot.startTime}–{rec.suggestedSlot.endTime} →
                      </button>
                    )}
                    {!rec.suggestedSlot && rec.targetDate && (
                      <button
                        type="button"
                        onClick={() => handleSelectDate(rec.targetDate!)}
                        className="text-[11px] font-semibold text-[#C47C4A] hover:underline text-left cursor-pointer mt-1"
                      >
                        View {rec.targetDate} →
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 2: GOALS ==================== */}
      {activeTab === "goals" && (
        <StudyGoalsSection
          goals={goals}
          todayIso={todayIso}
          onCreate={handleCreateGoal}
          onUpdate={handleUpdateGoal}
          onDelete={handleDeleteGoal}
        />
      )}

      {/* ==================== TAB 3: DEADLINES ==================== */}
      {activeTab === "deadlines" && (
        <div className="space-y-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#F3EEE6]">Upcoming Deadlines</h2>
            <p className="text-xs text-[#A8A29E] mt-0.5">
              Aggregated from your enrolled courses, scheduled exams, study goals, and high-priority study tasks.
            </p>
          </div>
          {deadlines.length === 0 ? (
            <div className="bg-[#1B1B1B] border border-dashed border-[#2C2C2C] rounded-2xl p-12 text-center text-xs text-[#A8A29E]">
              No upcoming deadlines found.
            </div>
          ) : (
            <div className="space-y-2.5">
              {deadlines.map((dl) => (
                <div
                  key={dl.id}
                  className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-semibold ${dl.completed ? "line-through text-[#78716C]" : "text-[#F3EEE6]"}`}>
                        {dl.title}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-[#222222] border border-[#2C2C2C] text-[#A8A29E]">
                        {dl.source.replace(/_/g, " ")}
                      </span>
                    </div>
                    {dl.subtitle && <p className="text-xs text-[#A8A29E]">{dl.subtitle}</p>}
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-xs">
                    <span className={dl.overdue ? "text-[#D96B6B]" : dl.daysRemaining <= 3 ? "text-[#D7B87B]" : "text-[#A8A29E]"}>
                      {dl.completed
                        ? "Completed"
                        : dl.overdue
                          ? `${Math.abs(dl.daysRemaining)}d overdue`
                          : dl.daysRemaining === 0
                            ? "Due today"
                            : `In ${dl.daysRemaining}d`}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2C2C2C] text-[#F3EEE6]">
                      {dl.dueDate}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 4: ANALYTICS ==================== */}
      {activeTab === "analytics" && analytics && (
        <StudyAnalyticsSection
          analytics={analytics}
          onSelectDate={(d) => {
            handleSelectDate(d);
            setActiveTab("planner");
          }}
        />
      )}

      {/* Task Create / Edit Modal */}
      <StudyTaskModal
        open={taskModalOpen}
        initialTask={editingTask}
        defaultDate={selectedDate}
        defaultStartTime={slotDefaults.start}
        defaultEndTime={slotDefaults.end}
        existingTasksForDay={calendarTasks}
        courses={domains}
        onClose={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
          setSlotDefaults({});
        }}
        onSave={handleSaveTask}
      />

      {/* Confirm Clear Day Modal */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-serif text-lg font-semibold text-[#F3EEE6]">Clear Tasks for {formatShortDate(selectedDate)}?</h3>
            <p className="text-xs text-[#A8A29E] leading-relaxed">
              This removes your personal tasks scheduled on this day. Teacher-recommended tasks are kept intact.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#222222] border border-[#2C2C2C] text-xs text-[#F3EEE6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearSelectedDay}
                className="px-4 py-2 rounded-lg bg-[#D96B6B] hover:bg-[#c55c5c] text-white text-xs font-semibold cursor-pointer"
              >
                Clear Personal Tasks
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generate Study Plan Modal (Rule-Based) */}
      {planModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-[#2C2C2C] flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#F3EEE6]">
                  Generate Rule-Based Study Plan
                </h3>
                <p className="text-xs text-[#A8A29E]">
                  Uses deterministic rules over your skill gaps, overdue items, open slots, and deadlines.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="p-1.5 text-[#A8A29E] hover:text-[#F3EEE6] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Start Date</label>
                  <input
                    type="date"
                    value={planStartDate}
                    onChange={(e) => setPlanStartDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Days</label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={planDays}
                    onChange={(e) => setPlanDays(Number(e.target.value) || 5)}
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
                    value={planMinutesPerDay}
                    onChange={(e) => setPlanMinutesPerDay(Number(e.target.value) || 90)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={planBusy}
                onClick={handlePreviewPlan}
                className="btn-charcoal-secondary text-xs w-full justify-center"
              >
                {planBusy ? "Building preview..." : "Preview Schedule"}
              </button>

              {planPreview.length > 0 && (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {planPreview.map((item, idx) => (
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
                  onClick={() => setPlanModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[#222222] border border-[#2C2C2C] text-xs text-[#F3EEE6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={planBusy || planPreview.length === 0}
                  onClick={handleApplyPlan}
                  className="btn-copper-primary text-xs disabled:opacity-50"
                >
                  Apply to Calendar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Study Session Timer / Manual Log Modal */}
      {sessionModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#F3EEE6]">Study Session Logger</h3>
                <p className="text-xs text-[#A8A29E]">
                  {activeTimerTask ? activeTimerTask.title : "Record a focused study session"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTimerStartedAt(null);
                  setSessionModalOpen(false);
                }}
                className="p-1.5 text-[#A8A29E] hover:text-[#F3EEE6] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#222222] border border-[#2C2C2C] text-center space-y-3">
              <div className="text-3xl font-mono font-bold text-[#F3EEE6] tabular-nums">
                {String(Math.floor(elapsedSeconds / 60)).padStart(2, "0")}:
                {String(elapsedSeconds % 60).padStart(2, "0")}
              </div>
              <div className="flex items-center justify-center gap-2">
                {!timerStartedAt ? (
                  <button
                    type="button"
                    onClick={() => setTimerStartedAt(Date.now() - elapsedSeconds * 1000)}
                    className="btn-copper-primary text-xs"
                  >
                    <Play size={13} /> Start Timer
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setTimerStartedAt(null)}
                    className="px-4 py-2 rounded-lg bg-[#D96B6B]/20 border border-[#D96B6B]/40 text-xs font-semibold text-[#D96B6B] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Square size={12} /> Pause
                  </button>
                )}
              </div>
            </div>

            {!timerStartedAt && (
              <div>
                <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">
                  Or log manual duration (minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={manualMinutes}
                  onChange={(e) => setManualMinutes(e.target.value)}
                  className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2C2C2C]">
              <button
                type="button"
                onClick={() => handleLogSession(false)}
                className="px-3.5 py-2 rounded-lg bg-[#222222] border border-[#2C2C2C] text-xs text-[#F3EEE6] cursor-pointer"
              >
                Save Partial
              </button>
              <button
                type="button"
                onClick={() => handleLogSession(true)}
                className="btn-copper-primary text-xs"
              >
                {activeTimerTask ? "Save & Complete Task" : "Save Session"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
