import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Clock, X } from "lucide-react";
import type {
  LearningDomain,
  StudyTask,
  StudyTaskPriority,
  StudyTaskStatus,
} from "../../types";
import type { SaveTaskPayload } from "../../lib/plannerService";

interface StudyTaskModalProps {
  open: boolean;
  initialTask?: StudyTask | null;
  defaultDate: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  existingTasksForDay: StudyTask[];
  courses: LearningDomain[];
  titleOverride?: string;
  submitLabel?: string;
  hidePrivateNotes?: boolean;
  onClose: () => void;
  onSave: (payload: SaveTaskPayload) => Promise<void>;
}

function toMins(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export const StudyTaskModal: React.FC<StudyTaskModalProps> = ({
  open,
  initialTask,
  defaultDate,
  defaultStartTime = "",
  defaultEndTime = "",
  existingTasksForDay,
  courses,
  titleOverride,
  submitLabel,
  hidePrivateNotes = false,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [courseId, setCourseId] = useState("");
  const [competencyId, setCompetencyId] = useState("");
  const [scheduledDate, setScheduledDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState(defaultStartTime);
  const [endTime, setEndTime] = useState(defaultEndTime);
  const [estimatedDuration, setEstimatedDuration] = useState<string>("45");
  const [priority, setPriority] = useState<StudyTaskPriority>("Medium");
  const [status, setStatus] = useState<StudyTaskStatus>("Not Started");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialTask) {
      setTitle(initialTask.title || "");
      setDescription(initialTask.description || "");
      setCourseId(initialTask.courseId || "");
      setCompetencyId(initialTask.competencyId || "");
      setScheduledDate(initialTask.scheduledDate || defaultDate);
      setStartTime(initialTask.startTime || "");
      setEndTime(initialTask.endTime || "");
      setEstimatedDuration(String(initialTask.estimatedDuration || 45));
      setPriority(initialTask.priority || "Medium");
      setStatus(initialTask.status || "Not Started");
      setNotes(initialTask.notes || "");
    } else {
      setTitle("");
      setDescription("");
      setCourseId("");
      setCompetencyId("");
      setScheduledDate(defaultDate);
      setStartTime(defaultStartTime || "");
      setEndTime(defaultEndTime || "");
      if (defaultStartTime && defaultEndTime) {
        const diff = toMins(defaultEndTime) - toMins(defaultStartTime);
        setEstimatedDuration(diff > 0 ? String(diff) : "45");
      } else {
        setEstimatedDuration("45");
      }
      setPriority("Medium");
      setStatus("Not Started");
      setNotes("");
    }
    setError("");
    setSaving(false);
  }, [open, initialTask, defaultDate, defaultStartTime, defaultEndTime]);

  // Auto-sync duration when start & end times both change validly
  const handleTimeChange = (nextStart: string, nextEnd: string) => {
    setStartTime(nextStart);
    setEndTime(nextEnd);
    if (nextStart && nextEnd) {
      const diff = toMins(nextEnd) - toMins(nextStart);
      if (diff >= 5 && diff <= 600) {
        setEstimatedDuration(String(diff));
      }
    }
  };

  const liveWarnings = useMemo(() => {
    const warnings: string[] = [];
    if (!open || status === "Completed") return warnings;
    const sameDay = existingTasksForDay.filter(
      (t) =>
        t.scheduledDate === scheduledDate &&
        t.id !== initialTask?.id &&
        t.status !== "Completed"
    );

    if (startTime && endTime && toMins(endTime) > toMins(startTime)) {
      const cs = toMins(startTime);
      const ce = toMins(endTime);
      const overlap = sameDay.filter(
        (t) => t.startTime && t.endTime && cs < toMins(t.endTime) && ce > toMins(t.startTime)
      );
      if (overlap.length > 0) {
        warnings.push(`Overlaps with "${overlap[0].title}" (${overlap[0].startTime}–${overlap[0].endTime}).`);
      }
    }

    const durNum = Number(estimatedDuration) || 0;
    const totalMins = sameDay.reduce((s, t) => s + t.estimatedDuration, 0) + durNum;
    if (sameDay.length + 1 > 5 || totalMins > 240) {
      warnings.push(
        `Heavy schedule on ${scheduledDate}: ${sameDay.length + 1} tasks (${totalMins} min).`
      );
    }
    if (durNum >= 90) {
      warnings.push("Long block (90+ min): consider splitting into shorter 45-minute sessions.");
    }
    return warnings;
  }, [open, status, existingTasksForDay, scheduledDate, initialTask?.id, startTime, endTime, estimatedDuration]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Please enter a task title.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) {
      setError("Please select a valid date.");
      return;
    }
    if ((startTime && !endTime) || (!startTime && endTime)) {
      setError("Enter both a start time and end time, or leave both blank.");
      return;
    }
    if (startTime && endTime && toMins(endTime) <= toMins(startTime)) {
      setError("End time must be later than start time.");
      return;
    }
    const dur = Math.round(Number(estimatedDuration));
    if (!Number.isFinite(dur) || dur < 5 || dur > 600) {
      setError("Estimated duration must be between 5 and 600 minutes.");
      return;
    }

    setSaving(true);
    try {
      await onSave({
        title: trimmedTitle,
        description: description.trim(),
        courseId: courseId || null,
        competencyId: competencyId || null,
        scheduledDate,
        startTime: startTime || null,
        endTime: endTime || null,
        estimatedDuration: dur,
        priority,
        status,
        notes: hidePrivateNotes ? undefined : notes,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to save study task.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs overflow-y-auto overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label={titleOverride || (initialTask ? "Edit Study Task" : "Add New Study Task")}
    >
      <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2C2C2C]">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#F3EEE6]">
              {titleOverride || (initialTask ? "Edit Study Task" : "Add New Study Task")}
            </h2>
            <p className="text-xs text-[#A8A29E]">
              Schedule a focused session with duration, priority, and course link.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#A8A29E] hover:text-[#F3EEE6] rounded-lg hover:bg-[#242424] cursor-pointer"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400 flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {liveWarnings.length > 0 && (
            <div className="p-3 rounded-xl bg-[#D7B87B]/10 border border-[#D7B87B]/35 text-xs text-[#D7B87B] space-y-1">
              {liveWarnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">
              Task Title *
            </label>
            <input
              type="text"
              required
              maxLength={160}
              placeholder="e.g., Review Python Decorators & Write 5 Practice Snippets"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-sm text-[#F3EEE6] placeholder-[#78716C] focus:outline-none focus:border-[#C47C4A]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">
              Description
            </label>
            <textarea
              rows={2}
              maxLength={1000}
              placeholder="What you plan to cover or accomplish..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-sm text-[#F3EEE6] placeholder-[#78716C] focus:outline-none focus:border-[#C47C4A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">
                Linked Course
              </label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
              >
                <option value="">None (General study)</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">
                Scheduled Date *
              </label>
              <input
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5 flex items-center gap-1">
                <Clock size={12} className="text-[#C47C4A]" /> Start Time
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => handleTimeChange(e.target.value, endTime)}
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">
                End Time
              </label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => handleTimeChange(startTime, e.target.value)}
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">
                Duration (min) *
              </label>
              <input
                type="number"
                required
                min={5}
                max={600}
                value={estimatedDuration}
                onChange={(e) => setEstimatedDuration(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as StudyTaskPriority)}
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as StudyTaskStatus)}
                className="w-full px-3 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
              >
                <option value="Not Started">Not Started</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
          </div>

          {!hidePrivateNotes && (
            <div>
              <label className="block text-xs font-semibold text-[#F3EEE6] mb-1.5">
                Private Notes <span className="font-normal text-[#78716C]">(visible only to you)</span>
              </label>
              <textarea
                rows={2}
                maxLength={2000}
                placeholder="Personal reminders, page numbers, or questions..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder-[#78716C] focus:outline-none focus:border-[#C47C4A]"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#2C2C2C]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#2C2C2C] bg-[#222222] hover:bg-[#2A2A2A] text-xs font-medium text-[#F3EEE6] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-copper-primary text-xs disabled:opacity-60"
            >
              {saving ? "Saving..." : submitLabel || (initialTask ? "Save Changes" : "Add Task")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
