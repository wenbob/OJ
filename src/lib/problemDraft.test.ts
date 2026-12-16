import { describe, expect, it } from "vitest";
import {
  getObjectiveResultKey, getProblemDraftKey, parseHistoricalDraft, parseProblemDraft,
  resolveHistoricalDraft, serializeProblemDraft, type ProblemDraftContext,
} from "./problemDraft";

describe("account and scene isolated drafts", () => {
  const practice: ProblemDraftContext = { userId: 1, role: "student", scope: "practice" };
  const historical = {
    id: 100, userId: 1, problemId: 10, examId: null, language: "C++17",
    submissionType: "practice", code: "// earlier",
  };
  it("only automatically loads history into an untouched editor with no local draft", () => {
    expect(resolveHistoricalDraft(null, "A")).toEqual({ action: "load", code: "A" });
    expect(resolveHistoricalDraft("A", "A")).toEqual({ action: "same", code: "A" });
    for (const value of ["", " ", "B", "A\n\nB"]) {
      expect(resolveHistoricalDraft(value, "A")).toEqual({ action: "offer", code: value });
    }
    expect(resolveHistoricalDraft("B", "")).toEqual({ action: "offer", code: "B" });
  });
  it("only offers historical content for the requested submission, owner, type and scene", () => {
    expect(parseHistoricalDraft(historical, practice, "programming", 10, 100)).toBe(historical.code);
    expect(parseHistoricalDraft({ ...historical, language: "Objective", code: "" }, practice, "objective", 10, 100)).toBe("");
    for (const invalid of [
      { userId: 2 }, { id: 101 }, { problemId: 11 }, { examId: 5 }, { code: null },
      { submissionType: "exam" }, { language: "Objective" }, { language: undefined },
    ]) {
      expect(parseHistoricalDraft({ ...historical, ...invalid }, practice, "programming", 10, 100)).toBeNull();
    }
    expect(parseHistoricalDraft(historical, { ...practice, role: "admin" }, "programming", 10, 100)).toBeNull();
    const exam: ProblemDraftContext = { ...practice, scope: "exam", examId: 5 };
    const attempt = { ...historical, submissionType: "exam", examId: 5 };
    expect(parseHistoricalDraft(attempt, exam, "programming", 10, 100)).toBe(historical.code);
    expect(parseHistoricalDraft(attempt, { ...exam, examId: 6 }, "programming", 10, 100)).toBeNull();
    expect(parseHistoricalDraft(historical, exam, "programming", 10, 100)).toBeNull();
    expect(parseHistoricalDraft(attempt, { ...exam, scope: "exam-practice" }, "programming", 10, 100)).toBeNull();
  });
  it("isolates owners, roles, problem types, problems and exam scenes", () => {
    const keys = [
      getProblemDraftKey(practice, "programming", 10),
      getProblemDraftKey({ ...practice, userId: 2 }, "programming", 10),
      getProblemDraftKey({ ...practice, role: "teacher" }, "programming", 10),
      getProblemDraftKey(practice, "objective", 10),
      getProblemDraftKey(practice, "programming", 11),
      getProblemDraftKey({ ...practice, scope: "exam", examId: 20 }, "programming", 10),
      getProblemDraftKey({ ...practice, scope: "exam", examId: 21 }, "programming", 10),
      getProblemDraftKey({ ...practice, scope: "exam-practice", examId: 20 }, "programming", 10),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(keys.map(getObjectiveResultKey)).size).toBe(keys.length);
  });
  it("round trips empty answers and rejects legacy, corrupt and foreign-owner payloads", () => {
    const key = getProblemDraftKey(practice, "objective", 10);
    for (const content of ["", "A\nB", "int main() {}\n"]) {
      const value = serializeProblemDraft(key, content);
      expect(parseProblemDraft(value, key)).toBe(content);
      expect(parseProblemDraft(value, `${key}-other`)).toBeNull();
    }
    for (const value of [null, "old code", "null", "[]", "{}", '{"version":1}', "{broken"]) {
      expect(parseProblemDraft(value, key)).toBeNull();
    }
  });
});
