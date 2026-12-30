import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { StudentReviewSummary } from "@/lib/learningReview";
import type { StudentTask, StudentTasks } from "@/lib/studentTasks";
import { StudentToday } from "./StudentToday";
import { TaskProgress } from "./StudentTaskPanel";

const tasks: StudentTasks = {
  active: [], archived: [], completed: [], reminderItems: [], total: 0, next: [], examBlocked: false,
};
const review: StudentReviewSummary = {
  pendingProblemCount: 1, revisitProblemCount: 2,
  resume: { problemId: 17, submissionId: 42, title: "循环条件" },
};
const task: StudentTask = {
  id: 10, mode: "review", needsCorrection: true, pendingCount: 1, correctionCount: 1,
  title: "条件判断", dueAt: new Date("2026-12-14T16:00:00Z"), overdue: false,
  itemCount: 6, completedCount: 4,
};

function render(next: StudentTask[], counts: StudentReviewSummary, examBlocked = false) {
  return renderToStaticMarkup(<StudentToday
    problemCount={12} tasks={{ ...tasks, total: next.length, next, examBlocked }} review={counts}
  />);
}

it("a teacher task precedes daily practice without hiding the resume link", () => {
  const html = render([task], review);
  expect(html).toContain("2026/12/15 00:00");
  expect(html).toContain("最近答对 4/6 题");
  expect(html).toContain('aria-valuenow="4"');
  expect(html).toContain("去订正");
  expect(html).toContain('href="/student/problems/17?fromSubmission=42"');
  expect(html.indexOf("去订正")).toBeLessThan(html.indexOf("继续编程"));
});

it("an ongoing exam supersedes homework and review actions in today's panel", () => {
  const html = render([{ ...task, mode: "programming" }], review, true);
  expect(html).toContain('href="/student/exams"');
  expect(html).not.toMatch(/条件判断|循环条件|student\/review|student\/assignments|继续编程/);
});

it("without homework the first action moves from daily code to pending, revisit and free practice", () => {
  const pending = { ...review, resume: null };
  const revisit = { ...pending, pendingProblemCount: 0 };
  const empty = { ...revisit, revisitProblemCount: 0 };
  expect(render([], review)).toContain("上次提交未通过");
  expect(render([], pending)).toContain("去攻克");
  expect(render([], revisit)).toContain("去复习");
  expect(render([], empty)).toContain("去选题");
});

it("keeps a single primary action and secondary tasks before growth in narrow reading order", () => {
  const quiz: StudentTask = { ...task, id: 11, mode: "quiz", needsCorrection: false, correctionCount: 0 };
  const html = renderToStaticMarkup(<StudentToday
    tasks={{ ...tasks, total: 2, next: [task, quiz] }} review={review} problemCount={10}
    rank={<span>我的段位</span>} podium={<span>天梯前三名</span>} latest={<span>最近提交</span>}
  />);
  expect(html.match(/student-primary-action/g)).toHaveLength(1);
  expect(html.indexOf("去订正")).toBeLessThan(html.indexOf("开始答题"));
  expect(html.indexOf("开始答题")).toBeLessThan(html.indexOf("我的段位"));
  expect(html.indexOf("最近提交")).toBeLessThan(html.indexOf("天梯前三名"));
  expect(html).toContain('href="/student/learning"');
});

it("uses task-specific counts for progress and omits an empty scale", () => {
  const progress = (total: number) => renderToStaticMarkup(<TaskProgress label="本任务" completed={2} total={total} />);
  expect(progress(4)).toContain('aria-valuetext="2 / 4 题"');
  expect(progress(4)).toContain("width:50%");
  expect(progress(0)).toBe("");
});
