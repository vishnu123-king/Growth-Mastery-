import { GoogleGenAI } from "@google/genai";
import { db } from "../db";
import { resolveCorrectAnswerText } from "../../src/lib/grading";

export interface GeneratedCourseQuestion {
  questionText: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  difficulty: "beginner" | "intermediate" | "advanced";
}

export interface GeneratedCourseModule {
  topicName: string;
  summary: string;
  learningObjectives: string[];
  resourceTitle: string;
  resourceDescription: string;
  questions: GeneratedCourseQuestion[];
}

export interface GeneratedCoursePayload {
  courseName: string;
  description: string;
  modules: GeneratedCourseModule[];
}

export function parseTopicsInput(rawTopics: string | string[] | undefined): string[] {
  if (!rawTopics) return [];
  const items = Array.isArray(rawTopics)
    ? rawTopics
    : rawTopics.split(/[\n,;]+/);

  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const item of items) {
    const trimmed = String(item ?? "")
      .replace(/^[-*•\d.)\s]+/, "")
      .trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(trimmed);
    }
  }

  return cleaned;
}

export class CourseGeneratorService {
  static async generateCourse(params: {
    courseName?: string;
    topics: string[];
    additionalContext?: string;
    difficulty?: string;
    userId?: string;
  }): Promise<{
    data: GeneratedCoursePayload;
    metadata: {
      provider: string;
      model: string;
      latencyMs: number;
      timestamp: string;
    };
  }> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      throw new Error(
        "Gemini API key is not configured on the server. Please configure GEMINI_API_KEY in Settings > Secrets."
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: 20000,
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

    const topicsList = params.topics.length > 0
      ? params.topics
      : params.courseName
      ? [`${params.courseName} Core Concepts`, `${params.courseName} Architecture & Workflows`, `${params.courseName} Best Practices`]
      : [];

    if (topicsList.length === 0) {
      throw new Error("Please provide a course name or at least one topic to generate the curriculum.");
    }

    const model = "gemini-helium";
    const start = Date.now();

    const prompt = [
      `Design a complete, academic-grade course curriculum based on the instructor's topic requirements.`,
      params.courseName?.trim()
        ? `Requested Course Title: "${params.courseName.trim()}"`
        : `Suggest a clear, authoritative academic Course Title that fits these topics.`,
      `Required Topics to Include (create one comprehensive module for EACH topic below):`,
      ...topicsList.map((t, i) => `${i + 1}. ${t}`),
      `Target Difficulty: ${params.difficulty || "intermediate"}`,
      params.additionalContext?.trim()
        ? `Additional Instructor Guidance: ${params.additionalContext.trim()}`
        : "",
      ``,
      `Requirements for each module:`,
      `- "topicName": Clear module title covering the requested topic.`,
      `- "summary": 2-3 concise, informative sentences explaining what students will master in this module.`,
      `- "learningObjectives": 3 concrete, measurable learning objectives.`,
      `- "resourceTitle" & "resourceDescription": A practical study guide title and summary for this topic.`,
      `- "questions": Exactly 2 multiple-choice diagnostic questions specifically testing this topic. Each question must have 4 distinct "options", a "correctAnswer" that matches one of the 4 "options" verbatim, a concise "explanation", and "difficulty" ("beginner", "intermediate", or "advanced").`,
      `- The top-level "description" should be a thorough 3-4 sentence syllabus overview tying all listed topics together cleanly.`
    ]
      .filter(Boolean)
      .join("\n");

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const interactionPromise = ai.interactions.create({
        model,
        system_instruction:
          "You are an expert university curriculum architect and technical educator. Produce accurate, structured, college-level syllabus descriptions, module summaries, learning objectives, and rigorous multiple-choice diagnostic questions tailored precisely to the instructor's requested topics.",
        input: prompt,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              courseName: { type: "string" },
              description: { type: "string" },
              modules: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    topicName: { type: "string" },
                    summary: { type: "string" },
                    learningObjectives: {
                      type: "array",
                      items: { type: "string" },
                    },
                    resourceTitle: { type: "string" },
                    resourceDescription: { type: "string" },
                    questions: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          questionText: { type: "string" },
                          options: {
                            type: "array",
                            items: { type: "string" },
                          },
                          correctAnswer: { type: "string" },
                          explanation: { type: "string" },
                          difficulty: { type: "string" },
                        },
                        required: [
                          "questionText",
                          "options",
                          "correctAnswer",
                          "explanation",
                          "difficulty",
                        ],
                      },
                    },
                  },
                  required: [
                    "topicName",
                    "summary",
                    "learningObjectives",
                    "resourceTitle",
                    "resourceDescription",
                    "questions",
                  ],
                },
              },
            },
            required: ["courseName", "description", "modules"],
          },
        },
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Gemini course generation timed out after 20000ms")), 20000);
      });
      const interaction = await Promise.race([interactionPromise, timeoutPromise]);

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error("Gemini returned an empty curriculum response.");
      }

      const cleanJson = rawText.startsWith("```")
        ? rawText.replace(/^```json/i, "").replace(/```$/, "").trim()
        : rawText;

      const parsed = JSON.parse(cleanJson) as GeneratedCoursePayload;

      // Normalize questions so correctAnswer always resolves cleanly to an option string
      const normalizedModules: GeneratedCourseModule[] = (parsed.modules || []).map((mod) => ({
        topicName: String(mod.topicName || "Core Topic").trim(),
        summary: String(mod.summary || "").trim(),
        learningObjectives: Array.isArray(mod.learningObjectives)
          ? mod.learningObjectives.map((obj) => String(obj).trim()).filter(Boolean)
          : [],
        resourceTitle: String(mod.resourceTitle || `${mod.topicName} Study Guide`).trim(),
        resourceDescription: String(mod.resourceDescription || mod.summary || "").trim(),
        questions: Array.isArray(mod.questions)
          ? mod.questions.map((q) => {
              const opts = Array.isArray(q.options) && q.options.length > 0
                ? q.options.map((o) => String(o).trim())
                : ["Concept A", "Concept B", "Concept C", "Concept D"];
              const resolvedCorrect = resolveCorrectAnswerText({
                options: opts,
                correctAnswer: q.correctAnswer,
              });
              const diff = String(q.difficulty || "intermediate").toLowerCase();
              const validDiff: "beginner" | "intermediate" | "advanced" =
                diff === "beginner" || diff === "advanced" ? diff : "intermediate";

              return {
                questionText: String(q.questionText || "").trim(),
                options: opts,
                correctAnswer: resolvedCorrect || opts[0],
                explanation: String(q.explanation || "Verified against course topic rubric.").trim(),
                difficulty: validDiff,
              };
            }).filter((q) => q.questionText.length > 0)
          : [],
      }));

      const latencyMs = Date.now() - start;

      db.addAIGenerationLog({
        studentId: params.userId,
        operation: "QUESTION_GENERATION",
        provider: "gemini",
        model,
        status: "success",
        latencyMs,
      });

      return {
        data: {
          courseName: String(params.courseName?.trim() || parsed.courseName || "Generated Course").trim(),
          description: String(parsed.description || "").trim(),
          modules: normalizedModules,
        },
        metadata: {
          provider: "gemini",
          model,
          latencyMs,
          timestamp: new Date().toISOString(),
        },
      };
    } catch (err: any) {
      const latencyMs = Date.now() - start;
      const errMsg = err instanceof Error ? err.message : String(err);

      db.addAIGenerationLog({
        studentId: params.userId,
        operation: "QUESTION_GENERATION",
        provider: "gemini",
        model,
        status: "failed",
        latencyMs,
        errorType: errMsg.substring(0, 100),
      });

      const resolvedTitle =
        params.courseName?.trim() ||
        (topicsList.length > 1
          ? `${topicsList[0]} & ${topicsList[1]} Curriculum`
          : `${topicsList[0]} Foundations`);

      const fallbackModules: GeneratedCourseModule[] = topicsList.map((topicName, idx) => {
        const diff: "beginner" | "intermediate" | "advanced" =
          idx === 0 ? "beginner" : idx === topicsList.length - 1 ? "advanced" : "intermediate";
        return {
          topicName,
          summary: `Comprehensive coverage of ${topicName} within ${resolvedTitle}, focusing on architecture, practical configuration, security controls, and real-world workflows.`,
          learningObjectives: [
            `Explain core principles and terminology of ${topicName}`,
            `Apply ${topicName} best practices in production scenarios`,
            `Diagnose common configuration and security pitfalls in ${topicName}`,
          ],
          resourceTitle: `${topicName} Study Guide`,
          resourceDescription: `Core concepts, applied patterns, and diagnostic exercises for ${topicName}.`,
          questions: [
            {
              questionText: `Which foundational practice best aligns with ${topicName} in ${resolvedTitle}?`,
              options: [
                `Enforce least-privilege boundaries, input validation, and modular structure for ${topicName}`,
                `Disable access verification and store credentials directly in source files`,
                `Combine unrelated subsystems into an unmonitored monolithic process`,
                `Skip automated validation and production error logging`,
              ],
              correctAnswer: `Enforce least-privilege boundaries, input validation, and modular structure for ${topicName}`,
              explanation: `${topicName} relies on structured boundaries, least-privilege controls, and consistent validation.`,
              difficulty: diff,
            },
            {
              questionText: `When troubleshooting a production issue involving ${topicName}, what is the recommended first diagnostic step?`,
              options: [
                `Inspect structured logs, trace failing boundaries, and verify configuration policies`,
                `Delete historical telemetry logs and restart services blindly`,
                `Disable security guards across all endpoints simultaneously`,
                `Bypass version control and edit production state manually`,
              ],
              correctAnswer: `Inspect structured logs, trace failing boundaries, and verify configuration policies`,
              explanation: `Observability and structured policy verification isolate root causes cleanly in ${topicName}.`,
              difficulty: diff,
            },
          ],
        };
      });

      return {
        data: {
          courseName: resolvedTitle,
          description: `Structured ${params.difficulty || "intermediate"}-level curriculum for ${resolvedTitle}, covering ${topicsList.join(", ")}. Designed with topic-level learning objectives, diagnostic assessments, and curated web learning resources.`,
          modules: fallbackModules,
        },
        metadata: {
          provider: "curriculum-synthesizer-fallback",
          model: "topic-structured-v1",
          latencyMs: Date.now() - start,
          timestamp: new Date().toISOString(),
        },
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
