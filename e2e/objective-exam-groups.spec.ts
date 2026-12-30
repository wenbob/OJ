import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import path from "node:path";
import { getProblemDraftKey } from "../src/lib/problemDraft";

const url = "file:" + path.resolve("prisma/e2e.db").replaceAll("\\", "/");
if (!url.endsWith("/prisma/e2e.db")) throw new Error("Requires the isolated e2e database");
const db = new PrismaClient({ datasources: { db: { url } } });
const password = "e2e-objective-exam-password";
test.afterAll(async () => { await db.$disconnect(); });

async function startExam(page: Page, scenario: string) {
  const username = "e2e-groups-" + scenario;
  const user = await db.user.upsert({
    where: { username },
    create: { username, passwordHash: await hash(password, 10), role: "student" },
    update: {},
  });
  const problems = [];
  for (const [index, answer] of ["A", "B"].entries()) {
    const title = index === 0 ? "第一组选择" : "第二组判断";
    const score = index === 0 ? 3 : 5;
    const objectiveItems = JSON.stringify([{
      kind: index === 0 ? "choice" : "judge", stem: title, answer, score,
      options: [{ label: "A", text: "正确" }, { label: "B", text: "错误" }],
    }]);
    const problem = await db.problem.create({ data: {
      title, problemType: "objective", objectiveItems, category: "多组交卷回归",
      description: "按题号作答", inputDescription: "", outputDescription: "",
      sampleInput: "", sampleOutput: "", difficulty: "基础",
    } });
    problems.push({
      problemId: problem.id, order: index + 1, score, snapshotScore: score,
      snapshotTitle: title, snapshotProblemType: "objective",
      snapshotObjectiveItems: objectiveItems, snapshotAt: new Date(),
    });
  }
  const { id: examId } = await db.exam.create({ data: {
    title: "多组客观题考试 " + scenario, examType: "objective",
    durationMin: 60, status: "published", problems: { create: problems },
    audience: { create: { restricted: true, members: { create: { studentId: user.id } } } },
  } });
  await page.goto("/login");
  await page.getByLabel("用户名").fill(username);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/student$/);
  const response = await page.request.post("/api/exams/" + examId + "/start", {
    headers: { origin: new URL(page.url()).origin },
  });
  expect(response.ok()).toBe(true);
  await page.goto("/student/exams/" + examId + "/take");
  return { userId: user.id, examId, problemIds: problems.map(p => p.problemId) };
}

type Exam = Awaited<ReturnType<typeof startExam>>;

function option(page: Page, answer: string) {
  return page.getByRole("radio", { name: `第 1 题选项 ${answer}`, exact: true });
}

async function answerBoth(page: Page, exam: Exam) {
  for (const [index, answer] of ["A", "B"].entries()) {
    if (index) {
      await page.locator("[data-exam-problem-tabs]").getByRole("link", { name: /第二组判断/ }).click();
      await expect(page.getByRole("heading", { name: "第二组判断", exact: true })).toBeVisible();
    }
    await expect(page.getByTestId("draft-status")).not.toHaveText("正在读取本机草稿…");
    await option(page, answer).check();
    await expect(option(page, answer)).toBeChecked();
    const key = getProblemDraftKey({
      userId: exam.userId, role: "student", scope: "exam", examId: exam.examId,
    }, "objective", exam.problemIds[index]);
    await expect.poll(() => page.evaluate(key =>
      JSON.parse(localStorage.getItem(key) ?? "{}").content, key)).toBe(answer);
  }
  expect(await db.submission.count({ where: { userId: exam.userId, examId: exam.examId } })).toBe(0);
}

async function confirmSubmission(page: Page) {
  await page.getByRole("button", { name: "检查并交卷", exact: true }).click();
  await page.getByRole("group", { name: "确认提交答案并交卷" })
    .getByRole("button", { name: "确认交整卷", exact: true }).click();
}

async function checkResult({ examId, userId, problemIds }: Exam) {
  const record = await db.examRecord.findUniqueOrThrow({ where: { examId_userId: { examId, userId } } });
  expect(record.status).toBe("submitted");
  expect(record.totalScore).toBe(8);
  const submissions = await db.submission.findMany({
    where: { examId, userId }, orderBy: { problemId: "asc" },
    select: { problemId: true, code: true, status: true, passedCount: true },
  });
  expect(submissions).toEqual(problemIds.map((problemId, i) => ({
    problemId, code: i === 0 ? "A" : "B", status: "Accepted", passedCount: 1,
  })));
}

test("touch panels keep the countdown, hand-in and draft while changing exam groups", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 740 }, hasTouch: true });
  const page = await context.newPage();
  try {
    const exam = await startExam(page, "phone");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const tabs = page.locator("[data-exam-problem-tabs]");
    const timer = page.getByText(/剩余时间/);
    const submit = button("检查并交卷");
    for (const name of ["作答", "题面", "结果", "作答"]) {
      await button(name).tap();
      await expect(timer).toBeInViewport();
      await expect(tabs).toBeInViewport();
      await expect(submit).toBeInViewport();
      if (name === "作答") await option(page, "A").check();
    }
    await button("专注模式").tap();
    await tabs.getByRole("link", { name: /第二组判断/ }).tap();
    await expect(page.getByRole("heading", { name: "第二组判断", exact: true })).toBeVisible();
    await button("作答").tap();
    await option(page, "B").check();
    await expect(timer).toBeInViewport();
    await expect(submit).toBeInViewport();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await db.submission.count({ where: { examId: exam.examId } })).toBe(0);
    await confirmSubmission(page);
    await expect(page).toHaveURL("/student/exams/" + exam.examId + "/result");
    await checkResult(exam);
  } finally { await context.close(); }
});

test("multi-group objective exam scores both groups on one final confirmation", async ({ page }) => {
  const exam = await startExam(page, "finish");
  await answerBoth(page, exam);
  await confirmSubmission(page);
  await expect(page).toHaveURL("/student/exams/" + exam.examId + "/result");
  await checkResult(exam);
  await expect(page.getByText("8 分", { exact: true })).toBeVisible();
  for (const [title, score] of [["第一组选择", "3"], ["第二组判断", "5"]]) {
    const cells = page.getByRole("row").filter({ hasText: title }).getByRole("cell");
    await expect(cells.nth(2)).toHaveText(score);
    await expect(cells.nth(4)).toHaveText("1");
  }
});

test("leaving a multi-group objective exam submits all answers including the last edit", async ({ page }) => {
  const exam = await startExam(page, "leave");
  await answerBoth(page, exam);
  await page.goto("about:blank");
  await expect.poll(async () => {
    const record = await db.examRecord.findUniqueOrThrow({
      where: { examId_userId: { examId: exam.examId, userId: exam.userId } },
    });
    return record.status;
  }).toBe("submitted");
  await checkResult(exam);
});

test("an unsaved group can be retried, and missing groups can be completed before hand-in", async ({ page }) => {
  const exam = await startExam(page, "save-retry");
  await page.route("**/api/exams/" + exam.examId + "/answers", route => route.abort("failed"), { times: 1 });
  await option(page, "A").check();
  await page.getByRole("button", { name: "重新保存" }).click();
  await expect(page.getByText("已保存至本场考试", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "检查并交卷", exact: true }).click();
  const confirmation = page.getByRole("group", { name: "确认提交答案并交卷" });
  await expect(page.getByRole("button", { name: "检查并交卷", exact: true, disabled: true })).toHaveCount(1);
  await expect(confirmation).toContainText("第 2 组缺 1 题");
  await expect(confirmation.getByRole("button", { name: "继续作答" })).toBeFocused();
  await confirmation.getByRole("button", { name: "继续作答" }).click();
  await expect(page.getByRole("button", { name: "检查并交卷" })).toBeFocused();
  await expect(confirmation).toBeHidden();
  const tabs = page.locator("[data-exam-problem-tabs]");
  await tabs.getByRole("link", { name: /第二组判断/ }).click();
  await expect(page.getByRole("heading", { name: "第二组判断", exact: true })).toBeVisible();
  await expect(tabs.getByRole("link", { name: /第一组选择/ })).toContainText("已填写");
  await page.getByRole("button", { name: "批量输入", exact: true }).click();
  await page.getByLabel("批量答案").fill("B");
  await expect(page.getByText("已保存至本场考试", { exact: false })).toBeVisible();
  expect(await db.submission.count({ where: { examId: exam.examId } })).toBe(0);
  await confirmSubmission(page);
  await expect(page).toHaveURL("/student/exams/" + exam.examId + "/result");
  await checkResult(exam);
});

test("invalid bulk answer in another group blocks manual hand-in until corrected", async ({ page }) => {
  const exam = await startExam(page, "invalid-cross-group");
  const submit = page.getByRole("button", { name: "检查并交卷", exact: true });
  const tabs = page.locator("[data-exam-problem-tabs]");
  const batch = page.getByRole("button", { name: "批量输入", exact: true });
  const field = page.getByLabel("批量答案");
  await batch.click();
  await field.fill("C");
  await expect(submit).toBeDisabled();
  await tabs.getByRole("link", { name: /第二组判断/ }).click();
  await expect(page.getByRole("heading", { name: "第二组判断", exact: true })).toBeVisible();
  await option(page, "B").check();
  await expect(submit).toBeDisabled();
  await expect(page.getByText(/第 1 组第 1 行/).first()).toBeVisible();
  expect(await db.submission.count({ where: { examId: exam.examId } })).toBe(0);
  await tabs.getByRole("link", { name: /第一组选择/ }).click();
  await expect(page.getByRole("heading", { name: "第一组选择", exact: true })).toBeVisible();
  await batch.click();
  await expect(field).toHaveValue("C");
  await field.fill("A");
  await expect(submit).toBeEnabled();
  await confirmSubmission(page);
  await expect(page).toHaveURL("/student/exams/" + exam.examId + "/result");
  await checkResult(exam);
});

test("an older local answer cannot replace a saved answer when returning to a group", async ({ page }) => {
  const exam = await startExam(page, "older-local");
  const key = getProblemDraftKey({
    userId: exam.userId, role: "student", scope: "exam", examId: exam.examId,
  }, "objective", exam.problemIds[1]);
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify({
    version: 2, contextKey: key, content: "A", savedAt: Date.now(),
  })), key);
  expect((await page.request.post("/api/exams/" + exam.examId + "/answers", {
    headers: { origin: new URL(page.url()).origin },
    data: { answers: [{ problemId: exam.problemIds[1], code: "B" }] },
  })).ok()).toBe(true);
  await page.locator("[data-exam-problem-tabs]").getByRole("link", { name: /第二组判断/ }).click();
  await expect(page.getByText(/另有一份不同的草稿/)).toBeVisible();
  await expect(option(page, "B")).toBeChecked();
  await page.getByRole("button", { name: "保留本场答案" }).click();
  await confirmSubmission(page);
  await expect(page).toHaveURL("/student/exams/" + exam.examId + "/result");
  const rows = await db.submission.findMany({ where: { examId: exam.examId }, select: { code: true } });
  expect(rows).toEqual([{ code: "B" }]);
});

test("a failed objective hand-in stays editable and retries without duplicate submissions", async ({ page }) => {
  const exam = await startExam(page, "retry");
  await answerBoth(page, exam);
  await page.route("**/api/exams/" + exam.examId + "/submit?trigger=objective-complete",
    route => route.abort("failed"), { times: 1 });
  await confirmSubmission(page);
  await expect(page.getByRole("alert").filter({ hasText: /重试|网络|失败/ }).first()).toBeVisible();
  await expect(option(page, "B")).toBeChecked();
  const record = await db.examRecord.findUniqueOrThrow({
    where: { examId_userId: { examId: exam.examId, userId: exam.userId } },
  });
  expect(record.status).toBe("in_progress");
  expect(await db.submission.count({ where: { examId: exam.examId, userId: exam.userId } })).toBe(0);
  await confirmSubmission(page);
  await expect(page).toHaveURL("/student/exams/" + exam.examId + "/result");
  await checkResult(exam);
});
