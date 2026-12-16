import { describe, expect, it } from "vitest";
import { analyzeObjectiveAnswers, replaceObjectiveAnswer } from "./objectiveAnswerCard";
import { judgeObjectiveSubmission, type ObjectiveItem } from "./objectiveProblem";

function item(labels: string, answer: string): ObjectiveItem {
  return {
    answer, kind: labels.length === 2 ? "judge" : "choice", score: 2,
    stem: "示例", options: [...labels].map(label => ({ label, text: "选项 " + label })),
  };
}

const items = [item("ABCD", "C"), item("AB", "A"), item("ABC", "B")];

describe("客观题答题卡的逐行协议", () => {
  it("接受与评测器相同的大小写、编号前缀和换行符，并保留结尾空白", () => {
    const value = "1、 c\r\n2： A\r03.b\n  \n";
    expect(analyzeObjectiveAnswers(value, items)).toEqual({
      answers: ["C", "A", "B"], answered: 3, missing: [], invalid: [], errors: [],
    });
    expect(judgeObjectiveSubmission({ items, answerText: value }).status).toBe("Accepted");
    expect(replaceObjectiveAnswer("1: C\n2. b\n03.b\n  \n", 2, "A")).toBe("1: C\nA\n03.b\n  \n");
  });

  it("在空草稿上直接点选末题、补答前题和清空中间题时题号不变", () => {
    const initial = replaceObjectiveAnswer("", 3, "B");
    expect(initial).toBe("\n\nB");
    expect(analyzeObjectiveAnswers(initial, items).missing).toEqual([1, 2]);
    const first = replaceObjectiveAnswer(initial, 1, "C");
    const middle = replaceObjectiveAnswer(first, 2, "A");
    expect(middle).toBe("C\nA\nB");
    expect(replaceObjectiveAnswer(middle, 2, "")).toBe(first);
    expect(analyzeObjectiveAnswers(first, items)).toMatchObject({
      missing: [2], answers: ["C", "", "B"], answered: 2, errors: [],
    });
    expect(judgeObjectiveSubmission({ items, answerText: first }).caseResults.map(c => c.status))
      .toEqual(["Accepted", "Wrong Answer", "Accepted"]);
  });

  it("同时标出无效选项、编号错位、多选和超出题数的非空行", () => {
    const raw = "AB\nC\n2.B\n \nA\n";
    const result = analyzeObjectiveAnswers(raw, items);
    expect(result).toMatchObject({ missing: [], invalid: [1, 2, 3, 5], answered: 0 });
    expect(result.errors).toEqual([
      expect.stringContaining("第 1 行"), expect.stringContaining("第 2 行请只填一个选项字母（A、B）"),
      expect.stringContaining("第 3 行的题号"), expect.stringContaining("第 5 行超出"),
    ]);
    const edited = replaceObjectiveAnswer(raw, 2, "A");
    expect(edited).toBe("AB\nA\n2.B\n \nA\n");
    expect(analyzeObjectiveAnswers(edited, items).invalid).toEqual([1, 3, 5]);
  });

  it("空白行按未答处理，不把非法行算成已答，也不跳过未写的尾题", () => {
    expect(analyzeObjectiveAnswers(" \n错误", items)).toMatchObject({
      missing: [1, 3], invalid: [2], answered: 0, answers: ["", "", ""],
    });
  });
});
