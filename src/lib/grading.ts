export interface GradableQuestion {
  questionType?: 'mcq' | 'fill_blank';
  options?: string[];
  correctAnswer?: string;
  acceptedAnswers?: string[];
}

export function normalizeAnswerText(val: string | undefined | null): string {
  return String(val ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function normalizeFillBlankAnswer(val: string | undefined | null): string {
  return normalizeAnswerText(val)
    .replace(/^[`"']+|[`"'.!?,;:]+$/g, "")
    .trim();
}

export function resolveCorrectAnswerText(question: GradableQuestion): string {
  const rawCorrect = String(question?.correctAnswer ?? "").trim();
  if (!rawCorrect) return "";

  const options = Array.isArray(question?.options) ? question.options : [];
  if (question?.questionType === "fill_blank" || options.length === 0) {
    return rawCorrect;
  }

  const normalizedCorrect = normalizeAnswerText(rawCorrect);

  // 1. Direct normalized match against available options
  const exactMatch = options.find((opt) => normalizeAnswerText(opt) === normalizedCorrect);
  if (exactMatch !== undefined) {
    return exactMatch;
  }

  // 2. Fallback: support option letters like "A", "B", "C", "D" or "Option A"
  const letterMatch = rawCorrect.match(/^(?:option\s*)?([a-d])(?:\)|\.|:)?$/i);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) {
      return options[idx];
    }
  }

  return rawCorrect;
}

export function isAnswerCorrect(
  question: GradableQuestion,
  studentAnswer: string | undefined | null
): boolean {
  const normStudent = normalizeAnswerText(studentAnswer);
  if (!normStudent) return false;

  const isFillBlank =
    question?.questionType === "fill_blank" ||
    !Array.isArray(question?.options) ||
    question.options.length === 0;

  if (isFillBlank) {
    const cleanStudent = normalizeFillBlankAnswer(studentAnswer);
    if (!cleanStudent) return false;

    const candidates = [
      question?.correctAnswer,
      ...(Array.isArray(question?.acceptedAnswers) ? question.acceptedAnswers : []),
    ]
      .map((c) => normalizeFillBlankAnswer(c))
      .filter(Boolean);

    return candidates.some((c) => c === cleanStudent);
  }

  const resolvedCorrect = resolveCorrectAnswerText(question);
  const normCorrect = normalizeAnswerText(resolvedCorrect);
  return normCorrect.length > 0 && normStudent === normCorrect;
}
