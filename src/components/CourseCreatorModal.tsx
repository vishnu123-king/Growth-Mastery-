import React, { useState, useEffect } from "react";
import { CourseSyllabusModule, LearningDomain } from "../types";
import { apiFetch } from "../lib/api";
import { toSafeExternalUrl } from "../lib/safeUrl";
import {
  Sparkles,
  Loader2,
  X,
  ArrowLeft,
  CheckCircle2,
  BookOpen,
  Users,
  AlertCircle,
  Trash2,
  Globe,
  ExternalLink,
  RefreshCw
} from "lucide-react";

interface PreviewResource {
  title: string;
  url: string;
  description: string;
  source: string;
  resourceType: string;
  topicName: string;
}

interface CourseCreatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultInstructor: string;
  onCourseCreated: (course: LearningDomain) => void;
  onNotify?: (message: string, isError?: boolean) => void;
}

export const CourseCreatorModal: React.FC<CourseCreatorModalProps> = ({
  isOpen,
  onClose,
  defaultInstructor,
  onCourseCreated,
  onNotify
}) => {
  const [step, setStep] = useState<"prompt" | "preview">("prompt");
  const [courseName, setCourseName] = useState<string>("");
  const [topicsInput, setTopicsInput] = useState<string>("");
  const [additionalContext, setAdditionalContext] = useState<string>("");
  const [difficulty, setDifficulty] = useState<string>("intermediate");
  const [instructor, setInstructor] = useState<string>(defaultInstructor);
  const [deadline, setDeadline] = useState<string>("");
  const [applyToAll, setApplyToAll] = useState<boolean>(true);

  const [manualDescription, setManualDescription] = useState<string>("");
  const [showManualMode, setShowManualMode] = useState<boolean>(false);

  const [generatedDescription, setGeneratedDescription] = useState<string>("");
  const [generatedModules, setGeneratedModules] = useState<CourseSyllabusModule[]>([]);
  const [discoveredResources, setDiscoveredResources] = useState<PreviewResource[]>([]);
  const [searchingResources, setSearchingResources] = useState<boolean>(false);
  const [resourceWarning, setResourceWarning] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");

  useEffect(() => {
    if (isOpen) {
      setInstructor(defaultInstructor);
      setErrorMsg("");
    }
  }, [isOpen, defaultInstructor]);

  if (!isOpen) return null;

  const parseTopics = (raw: string): string[] => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const part of raw.split(/[\n,;]+/)) {
      const cleaned = part.replace(/^[-*•\d.)\s]+/, "").trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(cleaned);
      }
    }
    return list;
  };

  const parsedTopics = parseTopics(topicsInput);

  const resetForm = () => {
    setStep("prompt");
    setCourseName("");
    setTopicsInput("");
    setAdditionalContext("");
    setDifficulty("intermediate");
    setInstructor(defaultInstructor);
    setDeadline("");
    setApplyToAll(true);
    setManualDescription("");
    setShowManualMode(false);
    setGeneratedDescription("");
    setGeneratedModules([]);
    setDiscoveredResources([]);
    setResourceWarning("");
    setErrorMsg("");
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleGenerateWithAI = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (parsedTopics.length === 0 && !courseName.trim()) {
      setErrorMsg("Please enter the topics to include (for example: Basics of Cloud Computing, IAM, Virtualization).");
      return;
    }

    setIsGenerating(true);
    setResourceWarning("");
    try {
      const res = await apiFetch("/api/v1/ai/generate-course", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseName: courseName.trim() || undefined,
          topics: parsedTopics,
          additionalContext: additionalContext.trim() || undefined,
          difficulty
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate course curriculum.");
      }

      const generated = data.generatedCourse;
      setCourseName(generated.courseName || courseName);
      setGeneratedDescription(generated.description || "");
      setGeneratedModules(Array.isArray(generated.modules) ? generated.modules : []);
      setDiscoveredResources(Array.isArray(data.discoveredResources) ? data.discoveredResources : []);
      setResourceWarning(data.resourceSearchWarning || "");
      setStep("preview");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to synthesize course with AI.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRefreshWebResources = async () => {
    setSearchingResources(true);
    setResourceWarning("");
    try {
      const res = await apiFetch("/api/v1/ai/find-resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseName: courseName.trim() || "Course Topics",
          description: generatedDescription.trim() || undefined,
          topics: generatedModules.map(m => m.topicName)
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to search the internet for free resources.");
      }
      setDiscoveredResources(Array.isArray(data.resources) ? data.resources : []);
    } catch (err: any) {
      setResourceWarning(err?.message || "Web search failed. Try again.");
    } finally {
      setSearchingResources(false);
    }
  };

  const handlePublishCourse = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg("");

    const finalName = courseName.trim();
    const finalDescription = step === "preview" ? generatedDescription.trim() : manualDescription.trim();

    if (!finalName) {
      setErrorMsg("Please enter a course title.");
      return;
    }
    if (!finalDescription) {
      setErrorMsg("Please provide or generate a course description.");
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        name: finalName,
        description: finalDescription,
        instructor: instructor.trim() || defaultInstructor,
        deadline: deadline || undefined,
        topics: step === "preview"
          ? generatedModules.map(m => m.topicName)
          : parsedTopics,
        syllabusModules: step === "preview" ? generatedModules : undefined,
        learningResources: step === "preview" && discoveredResources.length > 0 ? discoveredResources : undefined,
        applyToAll,
        aiGenerated: step === "preview"
      };

      const res = await apiFetch("/api/v1/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to publish course.");
      }

      if (onNotify) {
        onNotify(
          applyToAll
            ? `Course "${data.name}" generated and applied to all students (${data.enrolledStudentsCount || 0} enrolled).`
            : `Course "${data.name}" created successfully.`
        );
      }
      onCourseCreated(data);
      handleClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to publish course.");
    } finally {
      setIsSaving(false);
    }
  };

  const totalGeneratedQuestions = generatedModules.reduce(
    (sum, mod) => sum + (mod.questions?.length || 0),
    0
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs fade-in overflow-y-auto overscroll-contain">
      <div className="bg-white dark:bg-[#1B1B1B] border border-stone-200 dark:border-[#2C2C2C] rounded-2xl p-6 sm:p-7 max-w-2xl w-full shadow-2xl space-y-5 max-h-[90dvh] overflow-y-auto overscroll-contain my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 dark:border-[#2C2C2C] pb-3.5">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#C47C4A]">
              <Sparkles size={13} />
              <span>AI Curriculum Builder</span>
            </div>
            <h3 className="font-serif font-semibold text-stone-900 dark:text-[#F3EEE6] text-xl mt-0.5">
              {step === "prompt" ? "Create New Course from Topics" : "Review Generated Course Curriculum"}
            </h3>
            <p className="text-xs text-stone-600 dark:text-[#A8A29E] mt-0.5">
              {step === "prompt"
                ? "Specify the topics to cover and AI will build the syllabus, modules, diagnostic questions, and apply it across students."
                : "Inspect or refine the generated syllabus description and modules before publishing across the portal."}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-[#F3EEE6] rounded-lg cursor-pointer"
            aria-label="Close course creator"
          >
            <X size={18} />
          </button>
        </div>

        {/* Inline Error */}
        {errorMsg && (
          <div className="p-3.5 bg-red-50 dark:bg-[#D96B6B]/10 border border-red-200 dark:border-[#D96B6B]/30 rounded-xl text-xs text-red-700 dark:text-[#D96B6B] flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {step === "prompt" ? (
          <form onSubmit={showManualMode ? handlePublishCourse : handleGenerateWithAI} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] mb-1">
                Course Title {showManualMode ? "*" : "(Optional — AI can suggest from your topics)"}
              </label>
              <input
                type="text"
                required={showManualMode}
                placeholder="e.g., Cloud Computing Foundations & Security"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] placeholder-stone-400 dark:placeholder-[#78716C] focus:outline-none focus:border-[#C47C4A]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6]">
                  Topics to Include in Course *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (!courseName.trim()) setCourseName("Cloud Computing & IAM Essentials");
                    setTopicsInput("Basics of Cloud Computing, IAM (Identity & Access Management), Virtualization & Compute, VPC Networking, Cloud Object Storage");
                  }}
                  className="text-[11px] font-medium text-[#C47C4A] hover:underline cursor-pointer"
                >
                  Insert Cloud & IAM example
                </button>
              </div>
              <textarea
                rows={3}
                required={!showManualMode}
                placeholder="List each topic separated by commas or new lines (e.g., Basics of Cloud Computing, IAM, Virtual Machines, Cloud Storage, Security Best Practices)"
                value={topicsInput}
                onChange={(e) => setTopicsInput(e.target.value)}
                className="w-full p-3 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] placeholder-stone-400 dark:placeholder-[#78716C] focus:outline-none focus:border-[#C47C4A]"
              />
              {parsedTopics.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-mono text-stone-500 dark:text-[#A8A29E] mr-1">
                    {parsedTopics.length} {parsedTopics.length === 1 ? "topic" : "topics"}:
                  </span>
                  {parsedTopics.map((topic, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-[#262626] border border-stone-200 dark:border-[#343434] text-[11px] font-medium text-stone-800 dark:text-[#D6D0C7]"
                    >
                      {topic}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {showManualMode ? (
              <div>
                <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] mb-1">
                  Course Description *
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Write full course overview and learning goals..."
                  value={manualDescription}
                  onChange={(e) => setManualDescription(e.target.value)}
                  className="w-full p-3 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] placeholder-stone-400 dark:placeholder-[#78716C] focus:outline-none focus:border-[#C47C4A]"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] mb-1">
                    Target Difficulty
                  </label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A] cursor-pointer"
                  >
                    <option value="beginner">Beginner / Introductory</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                    <option value="mixed">Comprehensive (Mixed Levels)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] mb-1">
                    Additional Notes for AI (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Include hands-on IAM policy scenarios"
                    value={additionalContext}
                    onChange={(e) => setAdditionalContext(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] placeholder-stone-400 dark:placeholder-[#78716C] focus:outline-none focus:border-[#C47C4A]"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] mb-1">
                  Faculty Instructor
                </label>
                <input
                  type="text"
                  placeholder="Instructor name"
                  value={instructor}
                  onChange={(e) => setInstructor(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] mb-1">
                  Target Completion Date
                </label>
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50/70 dark:bg-[#222222] border border-[#C47C4A]/30 cursor-pointer">
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded text-[#C47C4A] border-stone-300 dark:border-[#383838]"
              />
              <div className="space-y-0.5 text-xs">
                <span className="font-semibold text-stone-900 dark:text-[#F3EEE6] flex items-center gap-1.5">
                  <Users size={13} className="text-[#C47C4A]" />
                  Apply & enroll all students immediately
                </span>
                <p className="text-stone-600 dark:text-[#A8A29E]">
                  Makes this course active across the student directory and automatically enrolls all current and newly registered students.
                </p>
              </div>
            </label>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-stone-200 dark:border-[#2C2C2C]">
              <button
                type="button"
                onClick={() => setShowManualMode(!showManualMode)}
                className="text-xs font-medium text-stone-600 dark:text-[#A8A29E] hover:text-stone-900 dark:hover:text-[#F3EEE6] underline cursor-pointer text-left"
              >
                {showManualMode ? "Switch to AI Topic Generator" : "Enter full description manually instead"}
              </button>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 bg-stone-100 dark:bg-[#222222] hover:bg-stone-200 dark:hover:bg-[#2A2A2A] border border-stone-200 dark:border-[#2C2C2C] text-stone-700 dark:text-[#D6D0C7] rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isGenerating || isSaving}
                  className="btn-copper-primary text-xs disabled:opacity-50"
                >
                  {isGenerating || isSaving ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>{isGenerating ? "Generating Curriculum..." : "Publishing..."}</span>
                    </>
                  ) : showManualMode ? (
                    <span>Publish Course</span>
                  ) : (
                    <>
                      <Sparkles size={14} />
                      <span>Generate Course with AI</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 bg-emerald-50 dark:bg-[#6D927A]/15 border border-emerald-200 dark:border-[#6D927A]/30 rounded-xl flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-[#6D927A] font-semibold">
                <CheckCircle2 size={16} />
                <span>
                  Synthesized {generatedModules.length} topic modules and {totalGeneratedQuestions} diagnostic questions
                </span>
              </div>
              <span className="font-mono text-[11px] text-emerald-700 dark:text-[#A8A29E]">Ready to apply</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] mb-1">
                Course Title *
              </label>
              <input
                type="text"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] focus:outline-none focus:border-[#C47C4A]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] mb-1">
                AI-Generated Full Course Description *
              </label>
              <textarea
                rows={3}
                value={generatedDescription}
                onChange={(e) => setGeneratedDescription(e.target.value)}
                className="w-full p-3 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-900 dark:text-[#F3EEE6] leading-relaxed focus:outline-none focus:border-[#C47C4A]"
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-stone-800 dark:text-[#F3EEE6]">
                  Generated Syllabus Modules ({generatedModules.length})
                </label>
                <span className="text-[11px] font-mono text-stone-500 dark:text-[#A8A29E]">
                  Topics, objectives & diagnostics included
                </span>
              </div>

              <div className="space-y-2.5 max-h-60 overflow-y-auto overscroll-contain pr-1">
                {generatedModules.map((mod, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl space-y-1.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <BookOpen size={14} className="text-[#C47C4A] shrink-0" />
                        <span className="font-semibold text-stone-900 dark:text-[#F3EEE6]">
                          Module {idx + 1}: {mod.topicName}
                        </span>
                      </div>
                      {generatedModules.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setGeneratedModules(prev => prev.filter((_, i) => i !== idx))}
                          className="text-stone-400 hover:text-red-600 dark:hover:text-[#D96B6B] p-0.5 cursor-pointer"
                          title="Remove module"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                    <p className="text-stone-600 dark:text-[#A8A29E] leading-relaxed">{mod.summary}</p>
                    {mod.learningObjectives && mod.learningObjectives.length > 0 && (
                      <ul className="list-disc list-inside text-[11px] text-stone-500 dark:text-[#8E877E] space-y-0.5">
                        {mod.learningObjectives.map((obj, oIdx) => (
                          <li key={oIdx}>{obj}</li>
                        ))}
                      </ul>
                    )}
                    <div className="text-[11px] font-mono text-[#2E6B4A] dark:text-[#6D927A] pt-1">
                      Includes {mod.questions?.length || 0} diagnostic questions · Study guide: {mod.resourceTitle}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Internet-Searched Free Learning Resources */}
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-stone-800 dark:text-[#F3EEE6] flex items-center gap-1.5">
                  <Globe size={13} className="text-[#C47C4A]" />
                  <span>Free Web Learning Resources ({discoveredResources.length})</span>
                </label>
                <button
                  type="button"
                  disabled={searchingResources}
                  onClick={handleRefreshWebResources}
                  className="text-[11px] font-semibold text-[#C47C4A] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={11} className={searchingResources ? "animate-spin" : ""} />
                  <span>{searchingResources ? "Searching Internet..." : "Refresh Web Search"}</span>
                </button>
              </div>

              {resourceWarning && (
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 text-[11px] text-amber-800 dark:text-amber-300">
                  {resourceWarning}
                </div>
              )}

              {discoveredResources.length === 0 ? (
                <div className="p-3.5 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs text-stone-500 dark:text-[#A8A29E] flex items-center justify-between gap-3">
                  <span>No web resources attached yet. Click Refresh Web Search to find free resources online.</span>
                </div>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto overscroll-contain pr-1">
                  {discoveredResources.map((resItem, rIdx) => (
                    <div
                      key={rIdx}
                      className="p-3 bg-stone-50 dark:bg-[#222222] border border-stone-200 dark:border-[#2C2C2C] rounded-xl text-xs flex items-start justify-between gap-2"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {toSafeExternalUrl(resItem.url) ? (
                            <a
                              href={toSafeExternalUrl(resItem.url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-[#C47C4A] hover:underline inline-flex items-center gap-1 break-words"
                            >
                              <span>{resItem.title}</span>
                              <ExternalLink size={11} className="shrink-0" />
                            </a>
                          ) : (
                            <span className="font-semibold text-[#C47C4A] break-words">{resItem.title}</span>
                          )}
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-stone-200/70 dark:bg-[#2C2C2C] text-stone-700 dark:text-[#D6D0C7]">
                            {resItem.source}
                          </span>
                          <span className="text-[10px] font-mono text-[#2E6B4A] dark:text-[#6D927A]">
                            {resItem.topicName}
                          </span>
                        </div>
                        <p className="text-[11px] text-stone-600 dark:text-[#A8A29E] line-clamp-2">
                          {resItem.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDiscoveredResources(prev => prev.filter((_, i) => i !== rIdx))}
                        className="text-stone-400 hover:text-red-600 dark:hover:text-[#D96B6B] p-0.5 cursor-pointer shrink-0"
                        title="Remove resource"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50/70 dark:bg-[#222222] border border-[#C47C4A]/30 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
                className="w-4 h-4 rounded text-[#C47C4A] border-stone-300 dark:border-[#383838]"
              />
              <span className="font-semibold text-stone-900 dark:text-[#F3EEE6]">
                Apply & enroll all students immediately
              </span>
            </label>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-stone-200 dark:border-[#2C2C2C]">
              <button
                type="button"
                onClick={() => setStep("prompt")}
                className="px-4 py-2 bg-stone-100 dark:bg-[#222222] hover:bg-stone-200 dark:hover:bg-[#2A2A2A] border border-stone-200 dark:border-[#2C2C2C] text-stone-700 dark:text-[#D6D0C7] rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <ArrowLeft size={13} />
                <span>Edit Topics</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => handlePublishCourse()}
                className="btn-copper-primary text-xs disabled:opacity-50"
              >
                {isSaving ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Publishing Course...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={14} />
                    <span>{applyToAll ? "Publish & Apply to All" : "Publish Course"}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
