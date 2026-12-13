import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { judgeObjectiveSubmission, type ObjectiveItem } from "../src/lib/objectiveProblem";

const password = "objective-practice-e2e";
const prefix = "e2e-practice-";
const title = "跨卷订正 · 条件与逻辑";
const quiz = "单次小测 · 条件与逻辑";
const problems = ["一级条件选择卷", "二级逻辑判断卷"];
const items: ObjectiveItem[] = [
  { kind: "choice", stem: "1 + 3 等于几？", options: [{ label: "A", text: "4" }, { label: "B", text: "5" }], answer: "A", score: 2 },
  { kind: "judge", stem: "2 > 3 成立", options: [{ label: "A", text: "正确" }, { label: "B", text: "错误" }], answer: "B", score: 3 },
];

async function setup() {
  const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const passwordHash = await hash(password, 10);
    const [student] = await Promise.all(["member", "extra", "teacher"].map(suffix =>
      db.user.create({ data: { username: prefix + suffix, role: suffix === "teacher" ? "teacher" : "student", passwordHash } })));
    const sources = [];
    for (const [index, item] of items.entries()) {
      const problem = await db.problem.create({ data: {
        title: problems[index], description: "选择判断", problemType: "objective", objectiveItems: JSON.stringify([item]),
        inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
        difficulty: "基础", category: "条件判断",
      } });
      const code = index === 0 ? "B" : "A";
      const result = judgeObjectiveSubmission({ items: [item], answerText: code });
      const record = await db.submission.create({ data: {
        problemId: problem.id, userId: student.id, submissionType: "practice", code,
        language: "Objective", status: result.status, passedCount: 0, totalCount: 1,
        caseResults: { create: result.caseResults },
      } });
      sources.push({ submissionId: record.id, caseIndex: 1 });
    }
    return { studentId: student.id, sources };
  } finally {
    await db.$disconnect();
  }
}

async function login(page: Page, suffix: string) {
  await page.context().setExtraHTTPHeaders({ origin: "http://127.0.0.1:3100" });
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("用户名").fill(prefix + suffix);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("teacher previews cross-paper questions, then students correct privately or finish a one-shot quiz", async ({ page }) => {
  const { studentId, sources } = await setup();
  const endpoint = "/api/admin/learning/objective-practice";
  await login(page, "teacher");
  await page.goto(`/teacher/learning/${studentId}?view=archive`);
  for (const name of problems) await page.getByLabel(`选择 ${name} · 第 1 小题`, { exact: true }).check();
  await page.getByRole("navigation", { name: "学习档案栏目" }).getByRole("button", { name: /个性化训练/ }).click();
  const task = page.locator("section").filter({ has: page.getByRole("heading", { name: "客观题任务", exact: true }) }).last();
  await task.getByLabel("任务标题").fill(title);
  await task.getByRole("button", { name: "添加其他学生" }).click();
  await task.getByLabel("搜索学生用户名").fill(prefix + "extra");
  await task.getByRole("checkbox", { name: prefix + "extra" }).check();
  await task.getByRole("button", { name: "预览客观题任务" }).click();
  await expect(task).toContainText("共 2 题 · 5 分");
  const published = page.waitForResponse(response => response.url().endsWith(endpoint) && response.request().method() === "POST");
  await task.getByRole("button", { name: "确认下发给 2 名学生" }).click();
  const { id } = await (await published).json();
  expect(id).toBeGreaterThan(0);

  const draft = { mode: "quiz", title: quiz, items: sources, studentId, studentIds: [studentId] };
  const { preview } = await (await page.request.post(endpoint, { data: { action: "preview", ...draft } })).json();
  const quizResponse = await page.request.post(endpoint, { data: {
    action: "publish", ...draft, revision: preview.revision, requestId: "objective-quiz-e2e",
  } });
  expect(quizResponse.ok()).toBeTruthy();

  await login(page, "member");
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/student/assignments");
  await page.getByRole("link", { name: /客观题复习与小测/ }).first().click();
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await expect(page).toHaveURL(`/student/objective-practice/${id}`);
  const option = (index: number, label: string) => page.getByRole("radio", { name: `第 ${index} 题选项 ${label}` });
  const submit = page.getByRole("button", { name: "提交答案" });
  await option(1, "B").check();
  await expect(page.getByRole("button", { name: "第 1 题，已答" })).toBeVisible();
  await page.reload();
  await expect(option(1, "B")).toBeChecked();
  await submit.click();
  await expect(page.getByText("第 2 题还没有作答")).toBeVisible();
  await option(2, "B").check();
  await submit.click();
  await expect(page.getByText("第 1 次 · 答对 1/2 · 3/5 分")).toBeVisible();
  await page.getByRole("button", { name: "订正最近一次作答" }).click();
  await option(1, "A").check();
  await submit.click();
  await expect(page.getByText("第 2 次 · 答对 2/2 · 5/5 分")).toBeVisible();
  await page.getByLabel("历次作答").selectOption("1");
  await expect(page.getByText("你选了 B · 答错")).toBeVisible();
  await expect(submit).toHaveCount(0);

  await page.getByRole("link", { name: "返回客观题任务" }).click();
  await page.getByRole("link", { name: new RegExp(quiz) }).click();
  await option(1, "B").check();
  await option(2, "A").check();
  await submit.click();
  await page.getByRole("button", { name: "确认交卷" }).click();
  await expect(page.getByText("第 1 次 · 答对 0/2 · 0/5 分")).toBeVisible();
  await page.reload();
  await expect(option(2, "A")).toBeDisabled();
  await expect(submit).toHaveCount(0);
  await expect(page.getByRole("button", { name: "订正最近一次作答" })).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, "extra");
  await page.goto("/student/objective-practice");
  await expect(page.getByText(quiz)).toHaveCount(0);
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await expect(option(1, "B")).not.toBeChecked();
  await expect(option(2, "B")).not.toBeChecked();
  await expect(submit).toBeVisible();

  await login(page, "teacher");
  await page.goto(`/teacher/learning/${studentId}?view=tracking`);
  const records = page.locator("section").filter({ has: page.getByRole("heading", { name: "客观题任务记录", exact: true }) }).last();
  await records.getByRole("button", { name: "查看进度与错题" }).first().click();
  await expect(records).toContainText("第 1 题 · 学生选择 B");
  await expect(records).toContainText("第 2 题 · 学生选择 A");
  await records.getByRole("button", { name: "查看进度与错题" }).click();
  await expect(records).toContainText("全组完成 1 / 2 人");
  await expect(records).toContainText("本次全部答对。");
  const report = await (await page.request.get(`${endpoint}?id=${id}`)).json();
  expect(report.students).toMatchObject([
    { username: prefix + "extra", latest: null },
    { username: prefix + "member", attemptCount: 2, latest: { correct: [true, true], score: 5 } },
  ]);
});
