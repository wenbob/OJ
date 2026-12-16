import { expect, it } from "vitest";
import type { Pick } from "./archiveShared";
import { cleanSheet, encodeSheet, readSheet, swapPicks, trainingDraftKey } from "./trainingDraft";

function pick(id: number, item = 0): Pick {
  return {
    problemId: id, caseIndex: item, title: "测试题", category: "", level: null, difficulty: "入门",
    kind: item ? "judge" : "programming", topics: [], submissionId: 0, reason: "原错题",
  };
}

it("isolates staff and students and persists only references with their order and locks", () => {
  const key = trainingDraftKey(4, "/teacher", 1);
  expect(trainingDraftKey(4, "/student", 1)).toBe("");
  expect(trainingDraftKey(undefined, "/teacher", 1)).toBe("");
  for (const other of [trainingDraftKey(4, "/admin", 1), trainingDraftKey(5, "/teacher", 1), trainingDraftKey(4, "/teacher", 2)])
    expect(other).not.toBe(key);
  const row = { ...pick(3, 8), practiceId: 3, position: 4, code: "secret", stem: "private", answer: "AAA" };
  const data = encodeSheet({ selection: [row, pick(9)], locks: ["3-8", "8-1", "3-8"] });
  expect(data).not.toMatch(/secret|private|AAA/);
  const { selection, locks } = readSheet(data);
  expect(selection.map(p => p.problemId)).toEqual([3, 9]);
  expect(selection[0]).toMatchObject({ practiceId: 3, position: 4, caseIndex: 8 });
  expect(locks).toEqual(["3-8"]);
  expect(cleanSheet(selection.slice(1), locks).locks).toEqual([]);
  expect(() => readSheet("bad")).toThrow();
  expect(() => readSheet(JSON.stringify({ selection: [row, row], locks }))).toThrow();
});
it("keeps locks and other question types in place and never shrinks a short replacement", () => {
  const sheet = { selection: [pick(1), pick(2), pick(3, 1), pick(4), pick(5)], locks: ["2-0"] };
  const swapped = swapPicks(sheet, "programming", [pick(4), pick(6), pick(6), pick(9, 1)]);
  expect(swapped.selection.map(p => p.problemId)).toEqual([6, 2, 3, 4, 5]);
  expect(swapped.count).toBe(1);
  expect(swapPicks(sheet, "choice", [pick(1, 1)]).count).toBe(0);
  expect(swapPicks(sheet, "objective", [pick(2, 3)]).selection[2].caseIndex).toBe(3);
});
