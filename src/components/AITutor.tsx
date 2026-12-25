import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  MessageSquare,
  Send,
  Plus,
  Trash2,
  Loader2,
  Sparkles,
  Bot,
  User as UserIcon,
  BookOpen,
  GraduationCap,
  BarChart3,
  Target,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { AITutorConversation, StudentTutorContext } from "../types";
import { apiFetch } from "../lib/api";

/**
 * Clean inline formatter supporting **bold**, *italic*, and `inline code`.
 */
function renderInlineTokens(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      tokens.push(
        <strong key={keyIdx++} className="font-semibold text-[#F3EEE6]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(
        <code
          key={keyIdx++}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-[#151515] border border-[#2C2C2C] font-mono text-[13px] text-[var(--color-brass)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      tokens.push(
        <em key={keyIdx++} className="italic opacity-90">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-[#2C2C2C] bg-[#151515]">
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#1B1B1B] border-b border-[#2C2C2C] text-xs font-mono text-[#A8A29E]">
        <span className="uppercase tracking-wider font-semibold">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-[#A8A29E] hover:text-[#F3EEE6] transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check size={13} className="text-[var(--color-secondary-green)]" />
              <span className="text-[var(--color-secondary-green)]">Copied</span>
            </>
          ) : (
            <>
              <Copy size={13} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-sm font-mono leading-relaxed text-[#F3EEE6]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

/**
 * Clean Markdown renderer for AI Tutor replies:
 * headings, fenced code blocks, tables, bullet/numbered lists, and paragraphs.
 */
const FormattedTutorContent: React.FC<{ content: string; isUser: boolean }> = ({
  content,
  isUser,
}) => {
  if (isUser) {
    return (
      <div className="whitespace-pre-wrap font-sans text-[15px] sm:text-base leading-relaxed text-white">
        {content}
      </div>
    );
  }

  // Split by fenced code blocks first
  const parts = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-3 text-[15px] sm:text-base leading-[1.68] text-[#F3EEE6]">
      {parts.map((part, pIdx) => {
        if (part.startsWith("```") && part.endsWith("```")) {
          const inner = part.slice(3, -3);
          const firstNewline = inner.indexOf("\n");
          const language =
            firstNewline !== -1 ? inner.slice(0, firstNewline).trim() : "";
          const code =
            firstNewline !== -1 ? inner.slice(firstNewline + 1).trimEnd() : inner.trim();
          return <CodeBlock key={pIdx} language={language} code={code} />;
        }

        const lines = part.split("\n");
        const nodes: React.ReactNode[] = [];
        let i = 0;

        while (i < lines.length) {
          const line = lines[i];
          const trimmed = line.trim();

          if (!trimmed) {
            i++;
            continue;
          }

          // Markdown table detection
          if (
            trimmed.startsWith("|") &&
            i + 1 < lines.length &&
            /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())
          ) {
            const parseRow = (rowStr: string) =>
              rowStr
                .replace(/^\|/, "")
                .replace(/\|$/, "")
                .split("|")
                .map((cell) => cell.trim());

            const headers = parseRow(trimmed);
            i += 2; // skip header + separator
            const rows: string[][] = [];
            while (i < lines.length && lines[i].trim().startsWith("|")) {
              rows.push(parseRow(lines[i].trim()));
              i++;
            }

            nodes.push(
              <div
                key={`${pIdx}-tbl-${i}`}
                className="my-3 overflow-x-auto rounded-xl border border-[#2C2C2C] bg-[#1B1B1B]"
              >
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#2C2C2C] bg-[#222222]">
                      {headers.map((h, hIdx) => (
                        <th
                          key={hIdx}
                          className="px-3.5 py-2.5 font-semibold text-[#F3EEE6] whitespace-nowrap"
                        >
                          {renderInlineTokens(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C2C2C]">
                    {rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-[#222222]/60">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-3.5 py-2.5 text-[#D6D0C7] align-top leading-relaxed"
                          >
                            {renderInlineTokens(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
            continue;
          }

          // Headings
          if (/^#{1,3}\s+/.test(trimmed)) {
            const headingText = trimmed.replace(/^#{1,3}\s+/, "");
            nodes.push(
              <h4
                key={`${pIdx}-h-${i}`}
                className="font-serif font-semibold text-base sm:text-lg text-[#F3EEE6] pt-2"
              >
                {renderInlineTokens(headingText)}
              </h4>
            );
            i++;
            continue;
          }

          // Bullet or Numbered List
          if (/^([-*]|\d+\.)\s+/.test(trimmed)) {
            const isOrdered = /^\d+\.\s+/.test(trimmed);
            const listItems: string[] = [];
            while (
              i < lines.length &&
              (isOrdered
                ? /^\d+\.\s+/.test(lines[i].trim())
                : /^[-*]\s+/.test(lines[i].trim()))
            ) {
              listItems.push(
                lines[i].trim().replace(isOrdered ? /^\d+\.\s+/ : /^[-*]\s+/, "")
              );
              i++;
            }

            const ListTag = isOrdered ? "ol" : "ul";
            nodes.push(
              <ListTag
                key={`${pIdx}-list-${i}`}
                className={`space-y-1.5 pl-5 ${
                  isOrdered ? "list-decimal" : "list-disc"
                } marker:text-[var(--color-copper)]`}
              >
                {listItems.map((item, idx) => (
                  <li key={idx} className="text-[#F3EEE6] leading-relaxed">
                    {renderInlineTokens(item)}
                  </li>
                ))}
              </ListTag>
            );
            continue;
          }

          // Regular paragraph
          nodes.push(
            <p key={`${pIdx}-p-${i}`} className="leading-[1.68] text-[#F3EEE6]">
              {renderInlineTokens(trimmed)}
            </p>
          );
          i++;
        }

        return (
          <React.Fragment key={pIdx}>
            {nodes}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export const AITutor: React.FC = () => {
  const [conversations, setConversations] = useState<AITutorConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>(() => {
    return localStorage.getItem("ai_tutor_active_conv_id") || "";
  });
  const [activeConv, setActiveConv] = useState<AITutorConversation | null>(null);
  const [studentContext, setStudentContext] = useState<StudentTutorContext | null>(null);
  const [showContextDetails, setShowContextDetails] = useState<boolean>(true);
  const [message, setMessage] = useState<string>(() => {
    return localStorage.getItem("ai_tutor_draft_message") || "";
  });
  const [sending, setSending] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [chatError, setChatError] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState<boolean>(false);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = useCallback((smooth = true) => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  const handleMessagesScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    setShowScrollBottom(distanceFromBottom > 120);
  };

  const fetchStudentContext = useCallback(async () => {
    try {
      const res = await apiFetch("/api/v1/ai-tutor/context");
      if (res.ok) {
        const ctx: StudentTutorContext = await res.json();
        setStudentContext(ctx);
      }
    } catch (err) {
      console.error("Failed to fetch student tutor context:", err);
    }
  }, []);

  const fetchConversations = useCallback(async (selectFirst = true) => {
    try {
      setLoading(true);
      const res = await apiFetch("/api/v1/ai-tutor/conversations");
      if (res.ok) {
        const data: AITutorConversation[] = await res.json();
        setConversations(data);

        const savedConvId = localStorage.getItem("ai_tutor_active_conv_id");
        if (data.length > 0) {
          const match = savedConvId ? data.find((c) => c.id === savedConvId) : null;
          if (match) {
            setActiveConvId(match.id);
            setActiveConv(match);
          } else if (selectFirst) {
            setActiveConvId(data[0].id);
            setActiveConv(data[0]);
            localStorage.setItem("ai_tutor_active_conv_id", data[0].id);
          }
        } else {
          setActiveConvId("");
          setActiveConv(null);
          localStorage.removeItem("ai_tutor_active_conv_id");
        }
      }
    } catch (err) {
      console.error("Failed to load conversations:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConversations();
    fetchStudentContext();
  }, [fetchConversations, fetchStudentContext]);

  useEffect(() => {
    const timer = setTimeout(() => scrollToBottom(true), 40);
    return () => clearTimeout(timer);
  }, [activeConv?.id, activeConv?.messages?.length, sending, scrollToBottom]);

  const handleSendMessage = async (customPrompt?: string) => {
    const textToSend = (customPrompt ?? message).trim();
    if (!textToSend || sending) return;

    setChatError(null);
    setSending(true);
    if (!customPrompt) {
      setMessage("");
      localStorage.removeItem("ai_tutor_draft_message");
    }

    // Optimistic message preview so user feedback is immediate
    const tempUserMsg = {
      id: `temp-${Date.now()}`,
      conversationId: activeConvId || "pending",
      role: "user" as const,
      content: textToSend,
      timestamp: new Date().toISOString(),
    };
    if (activeConv) {
      setActiveConv({
        ...activeConv,
        messages: [...(activeConv.messages || []), tempUserMsg],
      });
    }

    try {
      const res = await apiFetch("/api/v1/ai-tutor/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: activeConvId || undefined,
          message: textToSend,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to send message");
      }

      const updatedConversation: AITutorConversation = await res.json();
      setConversations((prev) => {
        const exists = prev.some((c) => c.id === updatedConversation.id);
        return exists
          ? prev.map((c) => (c.id === updatedConversation.id ? updatedConversation : c))
          : [updatedConversation, ...prev];
      });
      setActiveConvId(updatedConversation.id);
      setActiveConv(updatedConversation);
      localStorage.setItem("ai_tutor_active_conv_id", updatedConversation.id);
    } catch (err: any) {
      console.error("Failed to send chat message:", err);
      setChatError(err?.message || "Could not get a tutor response. Please try again.");
      // Revert optimistic message on error
      if (activeConv) {
        setActiveConv({
          ...activeConv,
          messages: (activeConv.messages || []).filter((m) => m.id !== tempUserMsg.id),
        });
      }
    } finally {
      setSending(false);
    }
  };

  const handleCreateConversation = async () => {
    setChatError(null);
    try {
      const res = await apiFetch("/api/v1/ai-tutor/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "New Study Chat" }),
      });
      if (res.ok) {
        const newConv: AITutorConversation = await res.json();
        setConversations((prev) => [newConv, ...prev]);
        setActiveConvId(newConv.id);
        setActiveConv(newConv);
        localStorage.setItem("ai_tutor_active_conv_id", newConv.id);
      }
    } catch (err) {
      console.error("Failed to create conversation:", err);
      setChatError("Failed to start a new chat session.");
    }
  };

  const handleDeleteConversation = async (
    convId: string,
    e?: React.MouseEvent
  ) => {
    if (e) e.stopPropagation();
    if (!convId || deletingId) return;

    setDeletingId(convId);
    setChatError(null);
    try {
      const res = await apiFetch(`/api/v1/ai-tutor/conversations/${convId}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to delete chat");
      }

      const remaining = conversations.filter((c) => c.id !== convId);
      setConversations(remaining);

      if (activeConvId === convId) {
        if (remaining.length > 0) {
          setActiveConvId(remaining[0].id);
          setActiveConv(remaining[0]);
          localStorage.setItem("ai_tutor_active_conv_id", remaining[0].id);
        } else {
          setActiveConvId("");
          setActiveConv(null);
          localStorage.removeItem("ai_tutor_active_conv_id");
        }
      }
    } catch (err: any) {
      console.error("Failed to delete conversation:", err);
      setChatError(err?.message || "Failed to delete conversation.");
    } finally {
      setDeletingId(null);
    }
  };

  const prompts = [
    {
      label: "Build My Study Plan",
      text: "Analyze my enrolled courses and assessment history, and create a prioritized study plan to improve my weak areas.",
    },
    {
      label: "Review Missed Questions",
      text: "Review the questions I got wrong in my recent assessments and explain the right answers.",
    },
    {
      label: "Python vs C",
      text: "What is the difference between Python and C?",
    },
    {
      label: "Recursion Walkthrough",
      text: "Explain recursion in Python with a clear step-by-step example and stack trace.",
    },
    {
      label: "SQL Join Types",
      text: "Explain the differences between INNER, LEFT, RIGHT, and FULL OUTER joins in SQL.",
    },
  ];

  if (loading && conversations.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 space-y-3 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl">
        <Loader2 className="w-8 h-8 text-[var(--color-copper)] animate-spin" />
        <p className="text-[#A8A29E] text-sm font-medium">
          Connecting to your personalized AI Study Tutor...
        </p>
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:h-[calc(100dvh-140px)] lg:min-h-[640px] lg:max-h-[860px]"
      id="ai-tutor-container"
    >
      {/* Left Sidebar: Threads + Automatic Enrolled Courses & Assessment Context */}
      <div className="lg:col-span-4 flex flex-col gap-4 min-h-0 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 sm:p-5">
        {/* Thread Header & New Chat */}
        <div className="flex items-center justify-between border-b border-[#2C2C2C] pb-3.5 shrink-0">
          <div>
            <h3 className="font-serif font-semibold text-[#F3EEE6] text-lg leading-tight">
              Study Discussions
            </h3>
            <p className="text-xs text-[#A8A29E] mt-0.5">
              Synced with your courses &amp; exams
            </p>
          </div>
          <button
            type="button"
            onClick={handleCreateConversation}
            id="new-chat-btn"
            className="btn-copper-primary text-xs sm:text-sm px-3 py-2 min-h-[38px]"
            title="Start New Chat"
          >
            <Plus size={15} />
            <span>New Chat</span>
          </button>
        </div>

        {/* Scrollable Thread List */}
        <div
          className="space-y-2 overflow-y-auto max-h-[240px] lg:max-h-none min-h-[120px] flex-1 pr-1 lg:overscroll-contain"
          id="tutor-conversations-list"
        >
          {conversations.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#222222] border border-[#2C2C2C] text-center space-y-2">
              <p className="text-sm text-[#A8A29E]">No saved chats yet.</p>
              <button
                type="button"
                onClick={handleCreateConversation}
                className="text-xs sm:text-sm font-semibold text-[var(--color-copper)] hover:underline cursor-pointer"
              >
                + Start your first chat
              </button>
            </div>
          ) : (
            conversations.map((conv) => {
              const isSelected = activeConvId === conv.id;
              const isDeleting = deletingId === conv.id;
              return (
                <div
                  key={conv.id}
                  onClick={() => {
                    setActiveConvId(conv.id);
                    setActiveConv(conv);
                    setChatError(null);
                    localStorage.setItem("ai_tutor_active_conv_id", conv.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveConvId(conv.id);
                      setActiveConv(conv);
                      setChatError(null);
                      localStorage.setItem("ai_tutor_active_conv_id", conv.id);
                    }
                  }}
                  className={`group w-full text-left p-3 rounded-xl transition-colors cursor-pointer flex items-center justify-between gap-2 border ${
                    isSelected
                      ? "bg-[#222222] text-[#F3EEE6] border-[var(--color-copper)]"
                      : "bg-[#1B1B1B] hover:bg-[#222222] text-[#A8A29E] border-[#2C2C2C]"
                  }`}
                  id={`tutor-thread-${conv.id}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <MessageSquare
                      size={15}
                      className={`shrink-0 ${
                        isSelected ? "text-[var(--color-copper)]" : "text-[#78716C]"
                      }`}
                    />
                    <span className="truncate text-sm font-medium">{conv.title}</span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-mono tabular-nums text-[#78716C] px-1.5">
                      {conv.messages?.length || 0}
                    </span>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={(e) => handleDeleteConversation(conv.id, e)}
                      aria-label={`Delete chat ${conv.title}`}
                      title="Delete chat"
                      id={`delete-chat-btn-${conv.id}`}
                      className="p-1.5 rounded-lg text-[#78716C] hover:text-[#D96B6B] hover:bg-[#D96B6B]/10 transition-colors cursor-pointer"
                    >
                      {isDeleting ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Trash2 size={14} />
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Automatic Student Context Card (Enrolled Courses, Assessment History, Gaps) */}
        <div className="border-t border-[#2C2C2C] pt-3.5 shrink-0 space-y-2.5">
          <button
            type="button"
            onClick={() => setShowContextDetails((v) => !v)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-[var(--color-brass)]">
              <Sparkles size={14} />
              <span>Your Active Study Profile</span>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-[#A8A29E]">
              {studentContext && (
                <span className="tabular-nums">{studentContext.overallMastery}%</span>
              )}
              {showContextDetails ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </div>
          </button>

          {showContextDetails && (
            <div className="space-y-2.5 max-h-[235px] overflow-y-auto pr-1 text-xs">
              {!studentContext ? (
                <p className="text-[#A8A29E] py-1">Loading enrolled courses &amp; scores...</p>
              ) : (
                <>
                  {/* Enrolled Courses */}
                  <div className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C] space-y-1.5">
                    <div className="flex items-center justify-between text-[#A8A29E] font-mono font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <GraduationCap size={13} className="text-[var(--color-copper)]" />
                        Enrolled Courses ({studentContext.enrolledCourses.length})
                      </span>
                      <button
                        type="button"
                        onClick={fetchStudentContext}
                        title="Refresh study profile"
                        className="text-[#78716C] hover:text-[#F3EEE6] cursor-pointer"
                      >
                        <RefreshCw size={12} />
                      </button>
                    </div>
                    {studentContext.enrolledCourses.length === 0 ? (
                      <p className="text-[#78716C]">No enrolled courses yet.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {studentContext.enrolledCourses.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            disabled={sending}
                            onClick={() =>
                              handleSendMessage(
                                `Explain the key concepts in my enrolled course "${c.name}" and tell me what to focus on next.`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#1B1B1B] border border-[#2C2C2C] hover:border-[var(--color-copper)] text-[#F3EEE6] text-xs font-medium transition-colors cursor-pointer text-left truncate max-w-full"
                          >
                            {c.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Assessment History */}
                  <div className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C] space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[#A8A29E] font-mono font-semibold">
                      <BarChart3 size={13} className="text-[var(--color-secondary-green)]" />
                      <span>
                        Recent Assessments ({studentContext.assessmentHistory.length})
                      </span>
                    </div>
                    {studentContext.assessmentHistory.length === 0 ? (
                      <p className="text-[#78716C]">
                        Complete an assessment to unlock score-aware coaching.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {studentContext.assessmentHistory.slice(0, 3).map((att) => (
                          <div
                            key={att.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate text-[#D6D0C7]">{att.title}</span>
                            <span
                              className={`font-mono font-semibold tabular-nums shrink-0 ${
                                att.score >= 80
                                  ? "text-[var(--color-secondary-green)]"
                                  : att.score >= 50
                                    ? "text-[var(--color-brass)]"
                                    : "text-[#D96B6B]"
                              }`}
                            >
                              {att.score}%
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Priority Weak Areas */}
                  {studentContext.weakAreas.filter((w) => w.level !== "Strong").length > 0 && (
                    <div className="p-3 rounded-xl bg-[#222222] border border-[#2C2C2C] space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[#A8A29E] font-mono font-semibold">
                        <Target size={13} className="text-[#D96B6B]" />
                        <span>Focus Areas to Improve</span>
                      </div>
                      <div className="space-y-1">
                        {studentContext.weakAreas
                          .filter((w) => w.level !== "Strong")
                          .slice(0, 3)
                          .map((w) => (
                            <button
                              key={w.competencyId}
                              type="button"
                              disabled={sending}
                              onClick={() =>
                                handleSendMessage(
                                  `Coach me on my focus area "${w.competencyName}" in ${w.domainName} (currently ${w.score}%). Explain the core concept and give me a practice question.`
                                )
                              }
                              className="w-full flex items-center justify-between gap-2 text-left py-1 px-2 rounded-lg hover:bg-[#1B1B1B] transition-colors cursor-pointer"
                            >
                              <span className="truncate text-[#F3EEE6] font-medium">
                                {w.competencyName}
                              </span>
                              <span className="font-mono text-[#D96B6B] tabular-nums shrink-0">
                                {w.score}% →
                              </span>
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Chat Viewport */}
      <div className="lg:col-span-8 flex flex-col min-h-0 bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl p-4 sm:p-5 gap-4 relative">
        {/* Chat Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#2C2C2C] pb-3.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#222222] border border-[#2C2C2C] text-[var(--color-copper)] flex items-center justify-center shrink-0">
              <Bot size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif font-semibold text-[#F3EEE6] text-lg sm:text-xl truncate leading-tight">
                {activeConv ? activeConv.title : "AI Study Tutor"}
              </h2>
              <p className="text-xs sm:text-sm text-[#A8A29E] truncate">
                {studentContext && studentContext.enrolledCourses.length > 0
                  ? `Tailored to ${studentContext.enrolledCourses.length} course(s) · ${studentContext.assessmentHistory.length} assessment(s) · ${studentContext.overallMastery}% mastery`
                  : "Direct explanations, comparisons, code examples, and personalized study coaching"}
              </p>
            </div>
          </div>

          {activeConv && (
            <button
              type="button"
              disabled={deletingId === activeConv.id}
              onClick={() => handleDeleteConversation(activeConv.id)}
              id="header-delete-chat-btn"
              className="btn-charcoal-secondary text-xs px-3 py-2 min-h-[38px] text-[#A8A29E] hover:text-[#D96B6B] shrink-0"
              title="Delete current conversation"
            >
              {deletingId === activeConv.id ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Trash2 size={14} />
              )}
              <span className="hidden sm:inline">Delete Chat</span>
            </button>
          )}
        </div>

        {/* Scrollable Message Stream */}
        <div
          ref={messagesContainerRef}
          onScroll={handleMessagesScroll}
          id="tutor-messages-scroll"
          className="flex-1 min-h-[300px] max-h-[60dvh] lg:min-h-0 lg:max-h-none overflow-y-auto lg:overscroll-contain space-y-4 pr-2 scroll-smooth"
        >
          {activeConv?.messages && activeConv.messages.length > 0 ? (
            activeConv.messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
                >
                  {!isUser && (
                    <div className="w-8 h-8 rounded-xl bg-[#222222] border border-[#2C2C2C] text-[var(--color-copper)] flex items-center justify-center shrink-0 mt-1">
                      <Bot size={16} />
                    </div>
                  )}

                  <div
                    className={`p-4 sm:p-5 rounded-2xl max-w-[90%] sm:max-w-[85%] ${
                      isUser
                        ? "bg-[var(--color-copper)] text-white"
                        : "bg-[#222222] border border-[#2C2C2C] text-[#F3EEE6]"
                    }`}
                  >
                    <FormattedTutorContent content={msg.content} isUser={isUser} />
                    <div
                      className={`text-xs mt-2.5 text-right font-mono tabular-nums ${
                        isUser ? "text-white/80" : "text-[#78716C]"
                      }`}
                    >
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                  </div>

                  {isUser && (
                    <div className="w-8 h-8 rounded-xl bg-[#282828] border border-[#2C2C2C] text-[#F3EEE6] flex items-center justify-center shrink-0 mt-1">
                      <UserIcon size={15} />
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center text-[#A8A29E] space-y-3">
              <BookOpen className="w-10 h-10 text-[#78716C]" />
              <h3 className="text-base sm:text-lg font-serif font-semibold text-[#F3EEE6]">
                Start a conversation with your AI Study Tutor
              </h3>
              <p className="text-sm text-[#A8A29E] max-w-md leading-relaxed">
                Ask any programming or technical question, compare concepts like Python vs C,
                or ask me to review your enrolled courses and past assessment mistakes.
              </p>
              {!activeConv && (
                <button
                  type="button"
                  onClick={handleCreateConversation}
                  className="btn-copper-primary text-sm mt-2"
                >
                  <Plus size={15} />
                  <span>Start New Chat</span>
                </button>
              )}
            </div>
          )}

          {sending && (
            <div className="flex gap-3 justify-start">
              <div className="w-8 h-8 rounded-xl bg-[#222222] border border-[#2C2C2C] text-[var(--color-copper)] flex items-center justify-center shrink-0 mt-1">
                <Bot size={16} />
              </div>
              <div className="px-4 py-3.5 rounded-2xl bg-[#222222] border border-[#2C2C2C] text-[#A8A29E] text-sm sm:text-[15px] inline-flex items-center gap-2.5">
                <Loader2 size={16} className="animate-spin text-[var(--color-copper)]" />
                <span>Analyzing your question &amp; study profile...</span>
              </div>
            </div>
          )}
        </div>

        {/* Scroll-to-latest floating button */}
        {showScrollBottom && (
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            className="absolute right-6 bottom-36 z-10 px-3 py-1.5 rounded-full bg-[#222222] border border-[var(--color-copper-border)] text-[#F3EEE6] text-xs font-semibold shadow-lg inline-flex items-center gap-1.5 hover:bg-[#282828] cursor-pointer"
          >
            <ChevronDown size={14} className="text-[var(--color-copper)]" />
            <span>Latest</span>
          </button>
        )}

        {chatError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#D96B6B]/10 border border-[#D96B6B]/35 text-[#D96B6B] text-xs sm:text-sm flex items-center gap-2 shrink-0">
            <AlertCircle size={15} className="shrink-0" />
            <span>{chatError}</span>
          </div>
        )}

        {/* Quick Coaching & Prompt Chips */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 shrink-0 pt-1 border-t border-[#2C2C2C]">
          {prompts.map((p, idx) => (
            <button
              key={idx}
              type="button"
              disabled={sending}
              onClick={() => handleSendMessage(p.text)}
              className="px-3.5 py-2 bg-[#222222] hover:bg-[#282828] border border-[#2C2C2C] text-[#D6D0C7] hover:text-[#F3EEE6] rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Larger Message Composer (Enter sends, Shift+Enter adds newline) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="flex items-end gap-2.5 shrink-0"
        >
          <textarea
            rows={2}
            placeholder="Ask a question (e.g., Difference between Python and C, or How can I improve my last test score?)..."
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              localStorage.setItem("ai_tutor_draft_message", e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage();
              }
            }}
            id="tutor-message-input"
            className="flex-1 px-4 py-3 bg-[#1E1E1E] border border-[#2C2C2C] rounded-xl text-[15px] sm:text-base text-[#F3EEE6] placeholder-[#78716C] focus:border-[#C47C4A] resize-none leading-relaxed min-h-[56px] max-h-[140px]"
          />
          <button
            type="submit"
            disabled={sending || !message.trim()}
            id="tutor-send-btn"
            className="btn-copper-primary text-sm px-5 py-3 min-h-[56px] shrink-0"
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
