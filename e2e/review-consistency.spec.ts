import path from "node:path";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { judgeObjectiveSubmission, type ObjectiveItem } from "../src/lib/objectiveProblem";

const username = "e2e-review-consistency";
const password = "review-fixture-password";
const category = "错题统计测试";
const recurring = "循环条件再练";
const corrected = "循环下标订正";
const objective = "循环判断题组";

async function seedReview() {
  const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const student = await db.user.create({
      data: { username, passwordHash: await hash(password, 10), role: "student" },
    });
    const userId = student.id;
    const createdAt = new Date("2026-10-01T16:05:30Z");
    const common = {
      category, difficulty: "入门", description: "", inputDescription: "",
      outputDescription: "", sampleInput: "", sampleOutput: "",
    };
    let resumeHref = "";
    for (const [title, finalPass] of [[recurring, false], [corrected, true]] as const) {
      const problem = await db.problem.create({ data: { ...common, title } });
      for (const passed of [!finalPass, finalPass]) {
        const submission = await db.submission.create({ data: {
          userId, problemId: problem.id, createdAt, language: "C++", code: "int main(){}",
          status: passed ? "Accepted" : "Wrong Answer", passedCount: Number(passed), totalCount: 1,
        } });
        if (title === recurring && !passed) resumeHref = `/student/problems/${problem.id}?fromSubmission=${submission.id}`;
      }
    }

    const items: ObjectiveItem[] = [{
      kind: "judge", stem: "1 大于 2", options: [{ label: "A", text: "正确" }, { label: "B", text: "错误" }],
      answer: "B", score: 2,
    }];
    const group = await db.problem.create({
      data: { ...common, title: objective, problemType: "objective", objectiveItems: JSON.stringify(items) },
    });
    const result = judgeObjectiveSubmission({ items, answerText: "A" });
    const visible = await db.submission.create({ data: {
      userId, problemId: group.id, createdAt, language: "Objective", code: "A",
      status: result.status, passedCount: 0, totalCount: 1, caseResults: { create: result.caseResults },
    } });
    // A later submission outside the student's exam audience must not become the homepage link.
    const restricted = await db.exam.create({ data: {
      title: "已移出考试名单", examType: "objective", status: "ended", audience: { create: { restricted: true } },
    } });
    await db.submission.create({ data: {
      userId, problemId: group.id, createdAt: new Date(createdAt.getTime() + 1000),
      examId: restricted.id, submissionType: "exam", language: "Objective", code: "B",
      status: "Accepted", passedCount: 1, totalCount: 1,
    } });
    return { latestVisibleId: visible.id, resumeHref };
  } finally {
    await db.$disconnect();
  }
}

test("学生首页、错题本和做题档案区分首次未过、已经纠正和通过后复发", async ({ page }) => {
  const { latestVisibleId, resumeHref } = await seedReview();
  await page.context().setExtraHTTPHeaders({ origin: "http://127.0.0.1:3100" });
  await page.goto("/login");
  await page.getByLabel("用户名").fill(username);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();

  const today = page.getByRole("region", { name: "学习待办" });
  const resume = today.getByTestId("student-primary-action");
  await expect(resume).toContainText(recurring);
  await expect(resume).toContainText("继续编程");
  await expect(resume).toHaveAttribute("href", resumeHref);
  await expect(today.getByRole("link", { name: /待攻克/ })).toHaveAttribute("href", "/student/review?status=pending");
  await expect(today.getByRole("link", { name: /建议复习/ })).toHaveAttribute("href", "/student/review?status=revisit");
  const shortcut = page.locator('a.training-quick-link[href="/student/review"]');
  await expect(shortcut).toContainText("1 道待攻克 · 1 道建议复习");
  const latest = page.locator("a.training-latest");
  await expect(latest).toHaveAttribute("href", `/student/submissions/${latestVisibleId}`);
  await expect(latest).toContainText("00:05");
  await shortcut.click();
  await expect(page.getByText("已尝试题通过率 = 历史通过题数 ÷ 已尝试题数")).toBeVisible();

  const list = page.getByRole("region", { name: "错题清单" });
  const cards = list.getByRole("article");
  const filter = (name: string) => list.getByRole("link", { name, exact: true });
  const sections = page.getByRole("region", { name: "薄弱知识点" }).getByRole("link");
  await expect(sections.filter({ hasText: "编程题" })).toContainText("通过 2/2");
  await expect(sections.filter({ hasText: "选择判断" })).toContainText("通过 0/1");
  await expect(cards).toHaveCount(3);

  await filter("建议复习").click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText(recurring);
  await expect(cards).toContainText("曾通过");
  await expect(cards).toContainText("Wrong Answer");
  await filter(`${category} · 选择判断`).click();
  await expect(page.getByRole("heading", { name: "该筛选下没有题目" })).toBeVisible();
  await filter("待攻克").click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText(objective);
  await expect(cards.locator("time")).toHaveText("2026/10/02 00:05:30");
  await filter(`${category} · 编程题`).click();
  await expect(cards).toHaveCount(0);
  await filter("已攻克").click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText(corrected);

  await page.getByRole("link", { name: "我的做题档案", exact: true }).click();
  await page.getByLabel("当前状态").selectOption("unstable");
  await expect(page.getByRole("heading", { name: recurring, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: corrected, exact: true })).toHaveCount(0);
  await expect(page.getByText("最近答案错误", { exact: true })).toBeVisible();
});
