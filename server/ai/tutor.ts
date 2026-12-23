import { GoogleGenAI } from "@google/genai";
import { AIProviderFactory } from "./factory";
import { aiConfigManager } from "./config";
import { generateDirectTutorAnswer } from "./tutor_answer_engine";
import { StudentTutorContext } from "../../src/types";

function buildStudentContextSummary(ctx?: StudentTutorContext): string {
  if (!ctx) return "No enrolled course or assessment history loaded.";

  const coursesStr = ctx.enrolledCourses.length > 0
    ? ctx.enrolledCourses
        .map(c => `- ${c.name} (Topics: ${c.topics.slice(0, 6).join(", ") || "Core"})`)
        .join("\n")
    : "- None yet";

  const assessmentsStr = ctx.assessmentHistory.length > 0
    ? ctx.assessmentHistory
        .slice(0, 5)
        .map(a => `- ${a.title} [${a.domainName}]: ${a.score}% (${a.totalQuestions} Qs)${a.weakTopics.length ? ` | Weak topics: ${a.weakTopics.join(", ")}` : ""}`)
        .join("\n")
    : "- No completed assessments yet";

  const weakStr = ctx.weakAreas.length > 0
    ? ctx.weakAreas
        .filter(w => w.level !== "Strong")
        .slice(0, 6)
        .map(w => `- ${w.competencyName} (${w.domainName}): ${w.score}% [${w.level}]`)
        .join("\n") || "- None"
    : "- None identified yet";

  const mistakesStr = ctx.recentMistakes.length > 0
    ? ctx.recentMistakes
        .slice(0, 4)
        .map((m, i) => `${i + 1}. "${m.questionText}" | Student answered: "${m.studentAnswer}" | Correct: "${m.correctAnswer}"`)
        .join("\n")
    : "- None recorded";

  return `Student Name: ${ctx.studentName}
Overall Mastery: ${ctx.overallMastery}%

Enrolled Courses:
${coursesStr}

Recent Assessment History:
${assessmentsStr}

Priority Weak Areas:
${weakStr}

Recent Missed Questions:
${mistakesStr}`;
}

export class AITutorService {
  static async getChatResponseWithMeta(params: {
    history: Array<{ role: "user" | "model"; content: string }>;
    message: string;
    learningPreferences?: string;
    domainName?: string;
    weakCompetencies?: string[];
    studentContext?: StudentTutorContext;
  }): Promise<{ reply: string; provider: string; model: string }> {
    const config = aiConfigManager.getConfig();
    const providerType = config.provider.toLowerCase();
    const apiKey = config.apiKey?.trim() || "";

    const studentContextText = buildStudentContextSummary(params.studentContext);
    const systemInstruction = `You are an expert, friendly Computer Science & Personalized Learning AI Tutor inside the Growth Mastery platform.

CRITICAL RULES:
1. Directly, accurately, and thoroughly answer the student's exact question in your opening lines. Never output generic filler.
2. If the student asks for a comparison (for example "Python vs C"), provide a clear side-by-side comparison table plus concise, accurate code examples in each language.
3. You have live access to the student's enrolled courses, assessment history, missed questions, and skill gaps below. Whenever they ask about their courses, scores, mistakes, weaknesses, or how to improve, cite their real data directly and give a concrete, prioritized action plan.
4. Keep formatting clean with Markdown headings, concise bullet points, tables, and fenced code blocks.
5. End with a helpful, focused follow-up offer or quick check-in question.

STUDENT LEARNING CONTEXT:
${studentContextText}
Learning Preferences: ${params.learningPreferences || params.studentContext?.studentName ? (params.learningPreferences || "Clear, practical step-by-step explanations") : "Clear, practical"}`;

    const historyTurns = params.history
      .slice(-8)
      .map(m => `${m.role === "user" ? "Student" : "Tutor"}: ${m.content}`)
      .join("\n\n");

    // 1. Primary Gemini Interactions API path (gemini-api/SKILL.md)
    const geminiKey =
      providerType === "gemini" && apiKey
        ? apiKey
        : process.env.GEMINI_API_KEY?.trim() || "";

    if (
      (providerType === "gemini" || !providerType) &&
      geminiKey &&
      geminiKey !== "MY_GEMINI_API_KEY"
    ) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const ai = new GoogleGenAI({
          apiKey: geminiKey,
          httpOptions: {
            timeout: 18000,
            headers: {
              "User-Agent": "aistudio-build",
            },
          },
        });
        const model = "gemini-helium";
        const conversationInput = historyTurns
          ? `Recent Conversation:\n${historyTurns}\n\nStudent's Latest Question:\n${params.message}`
          : params.message;

        const interactionPromise = ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: conversationInput,
          store: false,
        });
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Gemini AI Tutor timed out after 18000ms")), 18000);
        });
        const interaction = await Promise.race([interactionPromise, timeoutPromise]);

        const text = interaction.output_text?.trim();
        if (text) {
          return { reply: text, provider: "gemini", model };
        }
      } catch (geminiErr: any) {
        console.warn(
          "Gemini Interactions AI Tutor fallback triggered:",
          geminiErr?.message || geminiErr
        );
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    // 2. Non-mock configured external provider (OpenAI / Groq / DeepSeek / Anthropic / OpenRouter / Custom)
    if (
      providerType !== "gemini" &&
      providerType !== "mock" &&
      (providerType === "custom" || (apiKey && apiKey !== "MY_API_KEY" && apiKey !== "YOUR_API_KEY"))
    ) {
      try {
        const provider = AIProviderFactory.create();
        const prompt = `${systemInstruction}

Recent Conversation:
${historyTurns}

Student: ${params.message}
Tutor:`;
        const reply = await provider.generate(prompt, { temperature: 0.3 });
        if (reply && reply.trim()) {
          return {
            reply: reply.trim(),
            provider: provider.name,
            model: provider.model,
          };
        }
      } catch (extErr: any) {
        console.warn(
          `External AI Tutor provider (${providerType}) failed, using grounded fallback:`,
          extErr?.message || extErr
        );
      }
    }

    // 3. Grounded Intelligent Tutor Engine (student context + CS knowledge + live web facts)
    const groundedReply = await generateDirectTutorAnswer(params.message, {
      domainName:
        params.domainName ||
        params.studentContext?.enrolledCourses?.[0]?.name ||
        "Computer Science",
      weakCompetencies:
        params.weakCompetencies ||
        params.studentContext?.weakAreas
          .filter(w => w.level !== "Strong")
          .map(w => w.competencyName),
      learningPreferences: params.learningPreferences,
      studentContext: params.studentContext,
      history: params.history,
    });

    return {
      reply: groundedReply,
      provider: "grounded-tutor-engine",
      model: "context-web-knowledge-v2",
    };
  }

  static async getChatResponse(params: {
    history: Array<{ role: "user" | "model"; content: string }>;
    message: string;
    learningPreferences?: string;
    domainName?: string;
    weakCompetencies?: string[];
    studentContext?: StudentTutorContext;
  }): Promise<string> {
    const res = await this.getChatResponseWithMeta(params);
    return res.reply;
  }
}
