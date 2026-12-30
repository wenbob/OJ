import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RunCppResult } from "@/lib/cppRun";
import { isRunResult, ProgrammingFeedback, type SubmissionFeedback, type Trial } from "./ProgrammingFeedback";

const result: RunCppResult = {
  status: "sample_passed", runtimeMs: 4,
  cases: [{ caseIndex: 1, status: "matched", runtimeMs: 4, input: "1 2", expectedOutput: "3", actualOutput: "3" }],
};
const request = { code: "a", sequence: 1, submitAttempt: 0 };
const submission: SubmissionFeedback = {
  attempt: 1, code: "a", status: "Accepted", label: "#15", content: "通过了", error: "",
};

function render(trial: Trial | null, formal?: SubmissionFeedback, code = "a") {
  return renderToStaticMarkup(
    <ProgrammingFeedback code={code} sampleCount={1} trial={trial} submission={formal} />,
  );
}

describe("ProgrammingFeedback", () => {
  it("distinguishes a matched sample, a custom run and a confirmed acceptance", () => {
    const sample = render({ ...request, state: "done", result });
    expect(sample).toContain('data-tone="sample"');
    expect(sample).toContain("提交代码后才能判定是否通过");
    expect(sample).not.toContain("通过了");
    const custom = render({
      ...request, state: "done", input: "1 2",
      result: { ...result, status: "completed", cases: [{ ...result.cases[0], expectedOutput: undefined, status: "completed" }] },
    });
    expect(custom).toContain('data-tone="neutral"');
    expect(custom).not.toContain("标准输出");
    expect(custom).toContain("输入已修改");
    expect(render(null, submission)).toContain('data-tone="good"');
  });

  it("shows the version warning for runs and submissions without losing the result", () => {
    expect(render({ ...request, state: "done", result }, undefined, "b")).toContain("修改前的代码");
    const old = render(null, submission, "b");
    expect(old).toContain("修改前的代码");
    expect(old).toContain("通过了");
    expect(render(null, submission)).not.toContain("修改前的代码");
  });

  it("does not confuse unavailable services or lost responses with an incorrect answer", () => {
    const busy = render({ ...request, state: "error", error: "稍后再试", failure: "busy" });
    expect(busy).toContain('data-tone="warning"');
    expect(busy).toContain("评测服务繁忙");
    expect(busy).not.toContain("未通过");
    const incomplete = { ...submission, status: undefined, failure: "unknown" as const, error: "网络中断" };
    const withoutLink = render(null, incomplete);
    expect(withoutLink).not.toContain("href=");
    const practice = render(null, { ...incomplete, recordsHref: "/student/submissions?problemId=42" });
    expect(practice).toContain('data-tone="warning"');
    expect(practice).toContain('href="/student/submissions?problemId=42"');
    expect(practice).not.toContain("通过了");
    expect(render(null, { ...submission, status: "Wrong Answer", content: "未通过" })).toContain('data-tone="bad"');
  });

  it("rejects incomplete trial payloads, while preserving legitimate compiler diagnostics", () => {
    expect(isRunResult(result)).toBe(true);
    expect(isRunResult({ ...result, cases: [] })).toBe(false);
    expect(isRunResult({ ...result, cases: [{ ...result.cases[0], actualOutput: {} as string }] })).toBe(false);
    expect(isRunResult({ status: "compile_error", runtimeMs: 0, cases: [], errorMessage: "编译失败" })).toBe(true);
  });
});
