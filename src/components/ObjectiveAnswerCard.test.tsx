import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getPublicObjectiveItems } from "@/lib/objectiveProblem";
import { ObjectiveAnswerCard } from "./ObjectiveAnswerCard";

const items = getPublicObjectiveItems([
  { kind: "choice", stem: "计算 $2^3$ 的结果", options: [{ label: "A", text: "`x`" }, { label: "B", text: "8" }], score: 2, answer: "B" },
  { kind: "judge", stem: "判断条件", options: [{ label: "A", text: "正确" }, { label: "B", text: "错误" }], score: 3, answer: "A" },
]);

describe("ObjectiveAnswerCard", () => {
  it("逐题模式以受控草稿反映进度、选项和题号，默认不显示答案编辑器", () => {
    const html = renderToStaticMarkup(
      <ObjectiveAnswerCard storageKey="only-for-browser-storage" items={items} value={"1. a\n"} onChange={() => {}} />,
    );
    expect(html).toContain("点选作答");
    expect(html).toContain("批量输入");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("only-for-browser-storage");
    expect(html).toContain("第 1 题，已答");
    expect(html).toContain("第 2 题，未答");
    expect(html).toContain("已答 1/2");
    expect(html).toContain("定位未答题");
    expect(html).toContain("稍后检查");
    expect(html).toMatch(/<input[^>]*aria-label="第 1 题选项 A"[^>]*checked/);
    expect(html).not.toContain("判断条件");
    expect(html).toContain("katex");
    expect(html).toContain("<code");
  });

  it("订正可从首错题开始，锁定时不能改答案，非法行即便收起批量输入也可见", () => {
    const html = renderToStaticMarkup(
      <ObjectiveAnswerCard storageKey="test" initialQuestion={2} disabled items={items} value={"D\nA\nC"} onChange={() => {}} />,
    );
    expect(html).toContain("判断条件");
    expect(html).toMatch(/<fieldset[^>]*disabled/);
    expect(html).toContain("第 1 行");
    expect(html).toContain("第 3 行");
    expect(html).toContain("第 1 题，格式错误");
  });
});
