import React, { useState } from "react";
import { CheckCircle2, Edit3, Plus, Target, Trash2, X } from "lucide-react";
import type { StudyGoal } from "../../types";
import type { SaveGoalPayload } from "../../lib/plannerService";

interface StudyGoalsSectionProps {
  goals: StudyGoal[];
  todayIso: string;
  onCreate: (payload: SaveGoalPayload) => Promise<void>;
  onUpdate: (goalId: string, payload: Partial<SaveGoalPayload>) => Promise<void>;
  onDelete: (goalId: string) => Promise<void>;
}

export const StudyGoalsSection: React.FC<StudyGoalsSectionProps> = ({
  goals,
  todayIso,
  onCreate,
  onUpdate,
  onDelete,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StudyGoal | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetValue, setTargetValue] = useState("10");
  const [currentValue, setCurrentValue] = useState("0");
  const [unit, setUnit] = useState("sessions");
  const [startDate, setStartDate] = useState(todayIso);
  const [targetDate, setTargetDate] = useState(todayIso);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const openNew = () => {
    setEditing(null);
    setTitle("");
    setDescription("");
    setTargetValue("10");
    setCurrentValue("0");
    setUnit("sessions");
    setStartDate(todayIso);
    const future = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    setTargetDate(future);
    setError("");
    setModalOpen(true);
  };

  const openEdit = (g: StudyGoal) => {
    setEditing(g);
    setTitle(g.title);
    setDescription(g.description || "");
    setTargetValue(String(g.targetValue));
    setCurrentValue(String(g.currentValue));
    setUnit(g.unit);
    setStartDate(g.startDate);
    setTargetDate(g.targetDate);
    setError("");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const targetNum = Number(targetValue);
    const currentNum = Number(currentValue);
    if (!title.trim()) return setError("Goal title is required.");
    if (!Number.isFinite(targetNum) || targetNum <= 0) return setError("Target must be greater than 0.");
    if (!Number.isFinite(currentNum) || currentNum < 0) return setError("Current progress cannot be negative.");
    if (targetDate < startDate) return setError("Target date cannot be earlier than start date.");

    setSaving(true);
    try {
      const payload: SaveGoalPayload = {
        title: title.trim(),
        description: description.trim(),
        targetValue: targetNum,
        currentValue: currentNum,
        unit: unit.trim() || "sessions",
        startDate,
        targetDate,
      };
      if (editing) {
        await onUpdate(editing.id, payload);
      } else {
        await onCreate(payload);
      }
      setModalOpen(false);
    } catch (err: any) {
      setError(err?.message || "Failed to save study goal.");
    } finally {
      setSaving(false);
    }
  };

  const activeCount = goals.filter((g) => g.status === "active").length;
  const completedCount = goals.filter((g) => g.status === "completed").length;
  const overdueCount = goals.filter((g) => g.status === "overdue").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#F3EEE6]">Study Goals</h2>
          <p className="text-xs text-[#A8A29E] mt-0.5">
            {activeCount} active · {completedCount} completed · {overdueCount} overdue
          </p>
        </div>
        <button type="button" onClick={openNew} className="btn-copper-primary text-xs self-start sm:self-auto">
          <Plus size={14} />
          <span>New Study Goal</span>
        </button>
      </div>

      {goals.length === 0 ? (
        <div className="bg-[#1B1B1B] border border-dashed border-[#2C2C2C] rounded-2xl p-12 text-center space-y-2.5">
          <Target className="w-9 h-9 text-[#78716C] mx-auto" />
          <h3 className="text-sm font-semibold text-[#F3EEE6]">No study goals yet</h3>
          <p className="text-xs text-[#A8A29E] max-w-md mx-auto">
            Set measurable targets such as completing practice sessions, study hours, or course modules by a target date.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {goals.map((g) => {
            const pct = g.targetValue > 0 ? Math.min(100, Math.round((g.currentValue / g.targetValue) * 100)) : 0;
            const statusClass =
              g.status === "completed"
                ? "text-[#6D927A] bg-[#6D927A]/15 border-[#6D927A]/35"
                : g.status === "overdue"
                  ? "text-[#D96B6B] bg-[#D96B6B]/15 border-[#D96B6B]/35"
                  : "text-[#D7B87B] bg-[#D7B87B]/15 border-[#D7B87B]/35";
            return (
              <div key={g.id} className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${statusClass}`}>
                      {g.status === "completed" && <CheckCircle2 size={11} />}
                      {g.status}
                    </span>
                    <h3 className="text-sm font-semibold text-[#F3EEE6] mt-1.5">{g.title}</h3>
                    {g.description && (
                      <p className="text-xs text-[#A8A29E] mt-0.5 line-clamp-2">{g.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(g)}
                      className="p-1.5 rounded-lg text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#242424] cursor-pointer"
                      aria-label={`Edit ${g.title}`}
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(g.id)}
                      className="p-1.5 rounded-lg text-[#A8A29E] hover:text-[#D96B6B] hover:bg-[#242424] cursor-pointer"
                      aria-label={`Delete ${g.title}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-[#F3EEE6] font-semibold">
                      {g.currentValue} / {g.targetValue} {g.unit}
                    </span>
                    <span className="text-[#D7B87B]">{pct}%</span>
                  </div>
                  <div className="w-full h-2 bg-[#262626] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        g.status === "completed"
                          ? "bg-[#6D927A]"
                          : g.status === "overdue"
                            ? "bg-[#D96B6B]"
                            : "bg-[#C47C4A]"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 text-[11px] text-[#78716C] font-mono">
                  <span>
                    {g.startDate} → {g.targetDate}
                  </span>
                  {g.status !== "completed" && (
                    <button
                      type="button"
                      onClick={() => onUpdate(g.id, { currentValue: Math.min(g.targetValue, g.currentValue + 1) })}
                      className="px-2.5 py-1 rounded-md bg-[#222222] hover:bg-[#2B2B2B] border border-[#2C2C2C] text-[#F3EEE6] font-sans font-medium cursor-pointer"
                    >
                      +1 {g.unit.split(" ")[0]}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden my-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#2C2C2C]">
              <h3 className="font-serif text-lg font-semibold text-[#F3EEE6]">
                {editing ? "Edit Study Goal" : "Create Study Goal"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#A8A29E] hover:text-[#F3EEE6] rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5">
              {error && (
                <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-400">
                  {error}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Goal Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Complete 12 Python practice sessions"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Current</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={currentValue}
                    onChange={(e) => setCurrentValue(e.target.value)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Target *</label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    required
                    value={targetValue}
                    onChange={(e) => setTargetValue(e.target.value)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Unit *</label>
                  <input
                    type="text"
                    required
                    placeholder="hours"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#F3EEE6] mb-1">Target Date *</label>
                  <input
                    type="date"
                    required
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#2C2C2C]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#2C2C2C] bg-[#222222] text-xs text-[#F3EEE6] cursor-pointer"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn-copper-primary text-xs">
                  {saving ? "Saving..." : editing ? "Save Goal" : "Create Goal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
