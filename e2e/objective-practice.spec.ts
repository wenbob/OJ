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

test("从 6 改为 10 道判断题，小测按小题、考试按整组，名单与确认同步", async ({ page }) => {
  const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const passwordHash = await hash(password, 10);
    const [student, extra, teacher] = await Promise.all(["member", "extra", "teacher"].map(suffix =>
      db.user.create({ data: { username: prefix + "sync-" + suffix, role: suffix === "teacher" ? "teacher" : "student", passwordHash } })));
    for (let index = 1; index <= 6; index++) {
      const paper = [1, 2].map(n => ({ ...items[1], stem: `同步判断卷${index} 第 ${n} 题：2 > 3 成立` }));
      const problem = await db.problem.create({ data: {
        title: "同步判断卷" + index, description: "选择判断", problemType: "objective", objectiveItems: JSON.stringify(paper),
        inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "", difficulty: "基础", category: "题量同步专项",
      } });
      const code = index <= 4 ? "A\nA" : "A\nB";
      const result = judgeObjectiveSubmission({ items: paper, answerText: code });
      await db.submission.create({ data: {
        problemId: problem.id, userId: student.id, submissionType: "practice", code,
        language: "Objective", status: result.status, passedCount: result.passedCount, totalCount: 2,
        caseResults: { create: result.caseResults },
      } });
    }
    await login(page, "sync-teacher");
    await page.goto(`/teacher/learning/${student.id}?view=training&kind=judge`);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const size = page.getByLabel("建议数量");
    await expect(size).toHaveValue("6");
    await page.getByLabel("原错题占比").selectOption("100");
    await button("加入建议题目 · 6 道").click();
    await size.selectOption("10");
    await button("加入建议题目 · 4 道").click();
    await expect(page.getByText("已选 10 道小题，来自 6 组客观题")).toBeVisible();
    await button("小测").click();
    await button("预览客观题任务").click();
    await expect(page.getByText("共 10 题 · 30 分")).toBeVisible();
    await button("预览考试范围").click();
    await expect(page.getByText("实考 12 道小题 · 共 36 分")).toBeVisible();
    await expect(page.getByText("整组出题将额外包含 2 道未勾选的小题。")).toBeVisible();
    await expect(page.getByText("已选第 1、2 小题 · 整组 2 题 · 6 分")).toHaveCount(4);
    expect(await db.exam.count({ where: { createdById: teacher.id } })).toBe(0);
    if (process.env.OJ_SYNC_CAPTURE) {
      await page.locator("section").filter({ has: page.getByRole("heading", { name: "定向考试", exact: true }) })
        .last().screenshot({ path: "tmp/qa-exam-sync.png" });
    }
    await button("移除 同步判断卷1 · 第 2 小题").click();
    await expect(page.getByText("已选 9 道小题，来自 6 组客观题")).toBeVisible();
    await expect(button("预览考试范围")).toBeVisible();
    await expect(button("预览客观题任务")).toBeVisible();
    await button("加入建议题目 · 1 道").click();
    await button("预览考试范围").click();
    await expect(button("确认生成定向考试草稿")).toBeVisible();
    await button("添加其他学生").click();
    await page.getByLabel("搜索学生用户名").fill(extra.username);
    await page.getByRole("checkbox", { name: extra.username }).check();
    await expect(button("移除接收人 " + extra.username)).toBeVisible();
    await expect(button("预览考试范围")).toBeVisible();
    await button("做题档案").click();
    await page.getByRole("navigation", { name: "学习档案栏目" }).getByRole("button", { name: /个性化训练/ }).click();
    await expect(size).toHaveValue("10");
    await expect(button("移除接收人 " + extra.username)).toBeVisible();
    await page.setViewportSize({ width: 320, height: 740 });
    await button("预览考试范围").click();
    await expect(page.getByText("实考 12 道小题 · 共 36 分")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await button("确认生成定向考试草稿").click();
    await expect(page).toHaveURL(/\/teacher\/exams\/\d+\/edit/);
    const exam = await db.exam.findFirstOrThrow({ where: { createdById: teacher.id }, select: {
      status: true, _count: { select: { problems: true } }, audience: { select: { members: { select: { studentId: true } } } },
    } });
    expect(exam.status).toBe("draft");
    expect(exam._count.problems).toBe(6);
    expect(exam.audience?.members.map(m => m.studentId).sort()).toEqual([student.id, extra.id].sort());

    // A draft never counts as homework. Dispatch the same student's 10 mistakes in two batches.
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`/teacher/learning/${student.id}?view=training&kind=judge`);
    await page.getByLabel("原错题占比").selectOption("100");
    await expect(page.getByText(/本次推荐 6 道 · 未发过 6 道 · 曾发过 0 道/)).toBeVisible();
    await button("加入建议题目 · 6 道").click();
    await button("预览客观题任务").click();
    await button("确认下发给 1 名学生").click();
    await expect(page.getByText(/本次推荐 6 道 · 未发过 4 道 · 曾发过 2 道/)).toBeVisible();
    await expect(page.getByText("重新选入刚发的小题")).toBeVisible();
    await expect(button("预览客观题任务")).toHaveCount(0);
    if (process.env.OJ_SYNC_CAPTURE) {
      await page.getByText(/本次推荐 6 道 · 未发过 4 道/).locator("..").screenshot({ path: "tmp/qa-rotation.png" });
    }
    await button("只加入未发过的题 · 4 道").click();
    await button("小测").click();
    await button("预览客观题任务").click();
    await expect(page.getByText("共 4 题 · 12 分")).toBeVisible();
    await button("确认下发给 1 名学生").click();
    await expect(page.getByText(/本次推荐 6 道 · 未发过 0 道 · 曾发过 6 道/)).toBeVisible();
    const delivered = await db.objectivePracticeItem.findMany({
      where: { practice: { recipients: { some: { studentId: student.id } } } }, select: { fingerprint: true },
    });
    expect(delivered).toHaveLength(10);
    expect(new Set(delivered.map(d => d.fingerprint)).size).toBe(10);
  } finally {
    await db.$disconnect();
  }
});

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
  await expect(page.getByRole("group", { name: "提交作答" })).toContainText("复习单可订正");
  const option = (index: number, label: string) => page.getByRole("radio", { name: `第 ${index} 题选项 ${label}` });
  const submit = page.getByRole("button", { name: "提交答案" });
  const batch = page.getByRole("button", { name: "批量输入", exact: true });
  const text = page.getByLabel("批量答案");
  const mark = page.getByRole("button", { name: "稍后检查", exact: true });
  const next = page.getByRole("button", { name: "下一题", exact: true });
  await option(1, "A").check();
  await option(1, "A").press("ArrowRight");
  await expect(option(1, "B")).toBeChecked();
  await expect(page.getByRole("button", { name: "第 1 题，已答" })).toBeVisible();
  await mark.click();
  await batch.click();
  await expect(text).toHaveValue("B");
  await text.fill("B\nC\nB");
  await expect(page.getByText(/第 2 行请只填/)).toBeVisible();
  await expect(page.getByText(/第 3 行超出/)).toBeVisible();
  await submit.click();
  await expect(text).toBeFocused();
  await page.reload();
  await expect(option(1, "B")).toBeChecked();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await batch.click();
  await expect(text).toHaveValue("B\nC\nB");
  await text.fill("\n2. b");
  await page.getByRole("button", { name: "点选作答" }).click();
  await expect(option(1, "B")).not.toBeChecked();
  await next.click();
  await expect(option(2, "B")).toBeChecked();
  await page.getByRole("button", { name: "清空本题" }).click();
  await page.getByRole("button", { name: "定位未答题" }).click();
  await option(1, "B").check();
  await expect(page.getByRole("group", { name: "客观题答题卡" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await submit.click();
  await expect(page.getByText("第 2 题还没有作答")).toBeVisible();
  await option(2, "B").check();
  await submit.click();
  await expect(page.getByText("第 1 次 · 答对 1/2 · 3/5 分")).toBeVisible();
  await page.getByRole("button", { name: "订正最近一次作答" }).click();
  await expect(mark).toHaveAttribute("aria-pressed", "false");
  await option(1, "A").check();
  await submit.click();
  await expect(page.getByText("第 2 次 · 答对 2/2 · 5/5 分")).toBeVisible();
  await page.getByLabel("历次作答").selectOption("1");
  await expect(page.getByText("你选了 B · 答错")).toBeVisible();
  await expect(submit).toHaveCount(0);

  await page.getByRole("link", { name: "返回客观题任务" }).click();
  await page.getByRole("link", { name: new RegExp(quiz) }).click();
  await option(1, "B").check();
  await next.click();
  await option(2, "A").check();
  await expect(page.getByRole("group", { name: "提交作答" })).toContainText("小测仅一次");
  await submit.click();
  await expect(page.getByRole("button", { name: "继续检查" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(submit).toBeFocused();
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
  await next.click();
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
