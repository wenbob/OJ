import { pickKey, type Pick } from "./archiveShared";

export type TrainingSheet = {
  selection: Pick[];
  locks: string[];
};
export const emptySheet = (): TrainingSheet => ({ selection: [], locks: [] });

export function trainingDraftKey(staffId: number | undefined, basePath: string, studentId: number) {
  if (!staffId || !studentId || !["/teacher", "/admin"].includes(basePath)) return "";
  return ["oj", "training", "v1", basePath.slice(1), staffId, studentId].join(":");
}

// Archive rows contain much more than a reference. Never persist stems, attempts,
// answers, student lists or a previously authorized publication preview.
function reference(p: Pick): Pick {
  const { problemId, caseIndex, submissionId, practiceId, position, title, category, difficulty, kind, level } = p;
  const fromPractice = practiceId !== undefined || position !== undefined;
  const validPractice = practiceId !== undefined && position !== undefined &&
    Number.isSafeInteger(practiceId) && practiceId > 0 && Number.isSafeInteger(position) &&
    position > 0 && submissionId === 0 && caseIndex > 0;
  if (!Number.isSafeInteger(problemId) || problemId < 1 || !Number.isSafeInteger(caseIndex) || caseIndex < 0 ||
      !Number.isSafeInteger(submissionId) || submissionId < 0 || (fromPractice && !validPractice) ||
      typeof title !== "string" || typeof category !== "string" || typeof difficulty !== "string" ||
      !(caseIndex ? ["choice", "judge", "unknown"].includes(kind) : kind === "programming") ||
      (level !== null && !Number.isSafeInteger(level))) throw new Error("无效的题目引用");
  return {
    problemId, caseIndex, submissionId, practiceId, position, title, category, difficulty, kind,
    level, topics: [], reason: "草稿选题，发布前请核对",
  };
}

export function cleanSheet(selection: Pick[], locks: string[]): TrainingSheet {
  const keys = new Set(selection.map(pickKey));
  return { selection, locks: [...new Set(locks.filter(k => keys.has(k)))] };
}

export function encodeSheet({ selection, locks }: TrainingSheet) {
  return JSON.stringify(cleanSheet(selection.map(reference), locks));
}

export function readSheet(raw: string | null): TrainingSheet {
  if (!raw) return emptySheet();
  const { selection, locks } = JSON.parse(raw);
  if (!Array.isArray(selection) || !Array.isArray(locks) || new Set(selection.map(pickKey)).size !== selection.length)
    throw new Error("无效的题单");
  return cleanSheet(selection.map(reference), locks);
}

export function matchesType(p: Pick, type: string) {
  return type === "objective" ? !!p.caseIndex : p.kind === type;
}

// Replace only eligible positions. A short result must not drop the teacher's
// remaining picks, move locked questions, or modify other question types.
export function swapPicks(sheet: TrainingSheet, type: string, candidates: Pick[]) {
  const used = new Set(sheet.selection.map(pickKey));
  const locked = new Set(sheet.locks);
  let offset = 0;
  let count = 0;
  const selection = sheet.selection.map(p => {
    if (locked.has(pickKey(p)) || !matchesType(p, type)) return p;
    while (offset < candidates.length) {
      const next = candidates[offset++];
      if (!matchesType(next, type) || used.has(pickKey(next))) continue;
      used.add(pickKey(next));
      count++;
      return next;
    }
    return p;
  });
  return { selection, count };
}
