import { AIProviderFactory } from "./factory";
import { db } from "../db";
import { resolveCorrectAnswerText } from "../../src/lib/grading";

export interface GeneratedQuestionItem {
  question_text: string;
  question_type: "mcq" | "fill_blank";
  options: string[];
  correct_option: string;
  accepted_answers?: string[];
  explanation: string;
  competency_id: string;
  difficulty: "beginner" | "intermediate" | "advanced";
}

export class QuestionGeneratorService {
  private static async generateBatch(params: {
    domainId: string;
    domainName: string;
    competencies: Array<{ id: string; name: string }>;
    batchCount: number;
    fillBlankCount: number;
    batchIndex: number;
    totalBatches: number;
    difficulty: string;
  }): Promise<{ questions: GeneratedQuestionItem[]; provider: string; model: string }> {
    const provider = AIProviderFactory.create();
    const compsStr = params.competencies
      .map((c) => `ID: "${c.id}" for competency "${c.name}"`)
      .join("\n");

    const mcqCount = Math.max(params.batchCount - params.fillBlankCount, 0);
    const focusNote =
      params.totalBatches > 1
        ? `This is batch ${params.batchIndex + 1} of ${params.totalBatches}. Focus on unique concepts and varied scenarios not covered in basic definitions.`
        : "";

    const prompt = `
Generate a structured diagnostic assessment question set specifically about the exact technical concepts, syntax, rules, architecture, and practical mechanics of "${params.domainName}".
Generate exactly ${params.batchCount} unique questions:
- ${mcqCount} Multiple Choice questions ("question_type": "mcq")
- ${params.fillBlankCount} Fill-in-the-Blank questions ("question_type": "fill_blank")
${focusNote}
Target difficulty level: ${params.difficulty}.

The competencies being assessed are:
${compsStr}

CRITICAL RULES:
1. Every single question MUST be strictly and specifically about "${params.domainName}" and one of the listed competencies.
2. Ensure each question assigns "competency_id" to one of the exact IDs listed above.
3. For "mcq" questions:
   - Provide exactly 4 distinct, clear strings in "options".
   - "correct_option" MUST match one of the values in "options" verbatim.
   - "accepted_answers" can be an empty array [].
4. For "fill_blank" questions:
   - "question_text" MUST include "_____" (five underscores) representing the missing term, keyword, command, flag, or concept.
   - "options" MUST be an empty array [].
   - "correct_option" MUST be a concise, unambiguous answer (1 to 3 words or exact keyword/identifier).
   - "accepted_answers" MUST list 1 to 3 valid answer variations (including the canonical answer and common short aliases/spelling equivalents).
5. Provide a clear "explanation" for every question.

You MUST return raw JSON with this exact schema:
{
  "domain": "${params.domainId}",
  "assessment_type": "diagnostic",
  "questions": [
    {
      "question_text": "Question prompt (use _____ for fill_blank)",
      "question_type": "mcq or fill_blank",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_option": "Verbatim option text for mcq, or short target word/phrase for fill_blank",
      "accepted_answers": ["Primary answer", "Optional alias"],
      "explanation": "In-depth explanation of the solution and concept",
      "competency_id": "Exact competency ID",
      "difficulty": "beginner, intermediate, or advanced"
    }
  ]
}

Return ONLY raw JSON. Do not wrap in markdown code fences. Start with { and end with }.
`;

    const response = await provider.generate(prompt, {
      temperature: 0.25,
      maxTokens: 8192,
      responseSchema: {
        type: "OBJECT",
        properties: {
          domain: { type: "STRING" },
          assessment_type: { type: "STRING" },
          questions: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                question_text: { type: "STRING" },
                question_type: { type: "STRING" },
                options: {
                  type: "ARRAY",
                  items: { type: "STRING" },
                },
                correct_option: { type: "STRING" },
                accepted_answers: {
                  type: "ARRAY",
                  items: { type: "STRING" },
                },
                explanation: { type: "STRING" },
                competency_id: { type: "STRING" },
                difficulty: { type: "STRING" },
              },
              required: [
                "question_text",
                "question_type",
                "options",
                "correct_option",
                "explanation",
                "competency_id",
                "difficulty",
              ],
            },
          },
        },
        required: ["domain", "assessment_type", "questions"],
      },
    });

    let cleanText = response.trim();
    if (cleanText.startsWith("```")) {
      cleanText = cleanText.replace(/^```json/i, "").replace(/```$/, "").trim();
    }

    const parsed = JSON.parse(cleanText);
    const validCompIds = new Set(params.competencies.map((c) => c.id));
    const fallbackCompId = params.competencies[0]?.id || "comp-core";

    const normalized: GeneratedQuestionItem[] = (Array.isArray(parsed?.questions) ? parsed.questions : [])
      .map((q: any, idx: number): GeneratedQuestionItem | null => {
        const text = String(q?.question_text || "").trim();
        if (!text) return null;

        const rawType = String(q?.question_type || "mcq").toLowerCase().trim();
        const isFillBlank = rawType === "fill_blank" || rawType === "fill-in-the-blank" || rawType === "fill_in_the_blank";

        const rawCompId = String(q?.competency_id || "").trim();
        const compId = validCompIds.has(rawCompId)
          ? rawCompId
          : params.competencies[idx % Math.max(params.competencies.length, 1)]?.id || fallbackCompId;

        const rawDiff = String(q?.difficulty || "intermediate").toLowerCase();
        const diff: "beginner" | "intermediate" | "advanced" =
          rawDiff === "beginner" || rawDiff === "advanced" ? rawDiff : "intermediate";

        if (isFillBlank) {
          const blankPrompt = text.includes("_____") ? text : `${text} (Answer: _____)`;
          const canonical = String(q?.correct_option || "").trim();
          if (!canonical) return null;
          const aliases = Array.isArray(q?.accepted_answers)
            ? q.accepted_answers.map((a: any) => String(a || "").trim()).filter(Boolean)
            : [];
          if (!aliases.some((a) => a.toLowerCase() === canonical.toLowerCase())) {
            aliases.unshift(canonical);
          }

          return {
            question_text: blankPrompt,
            question_type: "fill_blank",
            options: [],
            correct_option: canonical,
            accepted_answers: aliases,
            explanation: String(q?.explanation || "Detailed concept rationale.").trim(),
            competency_id: compId,
            difficulty: diff,
          };
        }

        const opts = Array.isArray(q?.options)
          ? q.options.map((o: any) => String(o || "").trim()).filter(Boolean)
          : [];
        if (opts.length < 2) return null;

        const resolvedCorrect =
          resolveCorrectAnswerText({
            questionType: "mcq",
            options: opts,
            correctAnswer: q?.correct_option,
          }) || opts[0];

        return {
          question_text: text,
          question_type: "mcq",
          options: opts,
          correct_option: resolvedCorrect,
          accepted_answers: [],
          explanation: String(q?.explanation || "Detailed concept rationale.").trim(),
          competency_id: compId,
          difficulty: diff,
        };
      })
      .filter((item): item is GeneratedQuestionItem => Boolean(item));

    return {
      questions: normalized,
      provider: provider.name,
      model: provider.model,
    };
  }

  static async generateQuestions(params: {
    domainId: string;
    domainName: string;
    competencies: Array<{ id: string; name: string }>;
    count: number;
    difficulty: string;
    studentId?: string;
  }): Promise<any> {
    const targetCount = Math.min(Math.max(Number(params.count) || 30, 1), 50);
    const totalFillBlankTarget =
      targetCount >= 5 ? Math.max(1, Math.round(targetCount * 0.2)) : 0;

    // Split into parallel batches of max 18 questions so models stay fast and never hit output limits
    const maxBatchSize = 17;
    const numBatches = Math.ceil(targetCount / maxBatchSize);
    const batchPlans: Array<{ batchCount: number; fillBlankCount: number }> = [];

    let remainingTotal = targetCount;
    let remainingFillBlank = totalFillBlankTarget;
    for (let i = 0; i < numBatches; i++) {
      const batchesLeft = numBatches - i;
      const batchCount = Math.ceil(remainingTotal / batchesLeft);
      const fillBlankCount = Math.min(
        batchCount,
        Math.ceil(remainingFillBlank / batchesLeft)
      );
      batchPlans.push({ batchCount, fillBlankCount });
      remainingTotal -= batchCount;
      remainingFillBlank -= fillBlankCount;
    }

    const start = Date.now();
    try {
      const comps =
        params.competencies.length > 0
          ? params.competencies
          : [{ id: "comp-core", name: params.domainName }];

      const batchResults = await Promise.all(
        batchPlans.map((plan, idx) =>
          this.generateBatch({
            domainId: params.domainId,
            domainName: params.domainName,
            competencies: comps,
            batchCount: plan.batchCount,
            fillBlankCount: plan.fillBlankCount,
            batchIndex: idx,
            totalBatches: batchPlans.length,
            difficulty: params.difficulty,
          })
        )
      );

      const seenTexts = new Set<string>();
      const combined: GeneratedQuestionItem[] = [];
      for (const br of batchResults) {
        for (const q of br.questions) {
          const key = q.question_text.toLowerCase().trim();
          if (seenTexts.has(key)) continue;
          seenTexts.add(key);
          combined.push(q);
        }
      }

      const latency = Date.now() - start;
      const primaryMeta = batchResults[0] || { provider: "gemini", model: "gemini-3.8-flash" };

      db.addAIGenerationLog({
        studentId: params.studentId,
        operation: "QUESTION_GENERATION",
        provider: primaryMeta.provider,
        model: primaryMeta.model,
        status: "success",
        latencyMs: latency,
      });

      return {
        data: {
          domain: params.domainId,
          assessment_type: "diagnostic",
          questions: combined.slice(0, targetCount),
        },
        metadata: {
          provider: primaryMeta.provider,
          model: primaryMeta.model,
          latencyMs: latency,
          timestamp: new Date().toISOString(),
          promptVersion: "QUESTION_GENERATOR_V2_MIXED",
        },
      };
    } catch (err: any) {
      const latency = Date.now() - start;
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error("Failed to generate questions through AI:", err);

      db.addAIGenerationLog({
        studentId: params.studentId,
        operation: "QUESTION_GENERATION",
        provider: "ai-engine",
        model: "default",
        status: "failed",
        latencyMs: latency,
        errorType: errorMsg.substring(0, 100),
      });

      throw err;
    }
  }
}
