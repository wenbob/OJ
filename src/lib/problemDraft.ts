import type { Role } from "./auth";
import type { ProblemType } from "./objectiveProblem";

export type ProblemDraftContext = {
  userId: number;
  role: Role;
} & (
  | { scope: "practice"; examId?: never }
  | { scope: "exam" | "exam-practice"; examId: number }
);

export function getProblemDraftKey(
  context: ProblemDraftContext,
  problemType: ProblemType,
  problemId: number,
) {
  return `oj:problem-draft:v2:${context.userId}:${context.role}:${context.scope}:${context.examId ?? "daily"}:${problemType}:${problemId}`;
}

export function getObjectiveResultKey(draftKey: string) {
  return `${draftKey}:submission-result`;
}

export function serializeProblemDraft(
  contextKey: string,
  content: string,
  savedAt = Date.now(),
) {
  return JSON.stringify({ version: 2, contextKey, content, savedAt });
}

export function parseProblemDraft(value: string | null, contextKey: string): string | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return null;
    const draft = parsed as Record<string, unknown>;
    return draft.version === 2 &&
      draft.contextKey === contextKey &&
      typeof draft.content === "string" &&
      typeof draft.savedAt === "number" && Number.isFinite(draft.savedAt)
      ? draft.content
      : null;
  } catch {
    return null;
  }
}

// A late response may belong to a previous account, problem or exam.
export function parseHistoricalDraft(
  submission: unknown,
  context: ProblemDraftContext,
  problemType: ProblemType,
  problemId: number,
  submissionId: number,
): string | null {
  if (context.role !== "student" || context.scope === "exam-practice" ||
      !submission || typeof submission !== "object") return null;
  const item = submission as Record<string, unknown>;
  if (item.id !== submissionId || item.userId !== context.userId ||
      item.problemId !== problemId || typeof item.code !== "string" || typeof item.language !== "string" ||
      (item.language === "Objective") !== (problemType === "objective")) return null;
  if (context.scope === "exam") {
    if (item.submissionType !== "exam" || item.examId !== context.examId) return null;
  } else if (item.submissionType !== "practice" || item.examId !== null) {
    return null;
  }
  return item.code;
}

// An empty editor can be a deliberately cleared draft. Only null means no draft.
export function resolveHistoricalDraft(current: string | null, history: string) {
  if (current === null) return { code: history, action: "load" } as const;
  if (current === history) return { code: current, action: "same" } as const;
  return { code: current, action: "offer" } as const;
}
