import path from "node:path";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { judgeObjectiveSubmission, type ObjectiveItem } from "../src/lib/objectiveProblem";

test("组题按账号恢复并保留锁定项，冲突零写入，按个人错题分别发专项和小测", async ({ page }) => {
  test.setTimeout(150_000);
  const url = "file:" + path.resolve("prisma/e2e.db").replaceAll("\\", "/");
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const password = "training-workflow-e2e";
    const passwordHash = await hash(password, 10);
    const [a, b, teacher, other] = await Promise.all(["alpha", "beta", "staff", "second"].map((name, i) =>
      db.user.create({ data: { role: i > 1 ? "teacher" : "student", username: "p3-" + name, passwordHash } })));
    const c = await db.user.create({ data: { username: "p3-gamma", role: "student", passwordHash } });
    const programs = [];
    const papers = [];
    const base = { category: "第三期专项", description: "测试", difficulty: "基础", sampleInput: "",
      sampleOutput: "", inputDescription: "", outputDescription: "" };
    for (let i = 0; i < 7; i++) {
      const problem = await db.problem.create({ data: { ...base, title: "轮换题" + i,
        testCases: { create: { input: "1", output: "2" } } } });
      programs.push(problem.id);
      await db.submission.create({ data: { problemId: problem.id, userId: i < 5 ? a.id : b.id, language: "C++",
        code: "int main(){}", status: "Wrong Answer" } });
    }
    for (const userId of [a.id, b.id]) {
      const item: ObjectiveItem = { kind: "judge", stem: "判断 " + userId + " 是偶数", answer: "A", score: 2,
        options: [{ label: "A", text: "正确" }, { label: "B", text: "错误" }] };
      const paper = await db.problem.create({ data: { ...base, problemType: "objective", title: "判断卷" + userId,
        objectiveItems: JSON.stringify([item]) } });
      papers.push(paper.id);
      const result = judgeObjectiveSubmission({ items: [item], answerText: "B" });
      await db.submission.create({ data: { userId, problemId: paper.id, language: "Objective", code: "B", status: result.status,
        passedCount: 0, totalCount: 1, caseResults: { create: result.caseResults } } });
    }
    await page.context().setExtraHTTPHeaders({ origin: "http://127.0.0.1:3100" });
    const login = async (username: string) => {
      await page.context().clearCookies();
      await page.goto("/login");
      await page.getByLabel("用户名").fill(username);
      await page.getByLabel("密码").fill(password);
      await page.getByRole("button", { name: "登录", exact: true }).click();
      await expect(page).not.toHaveURL(/\/login/);
    };
    const training = "/teacher/learning/" + a.id + "?view=training&students=" + b.id;
    const sheet = page.locator("[data-training-sheet]");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await login(teacher.username);
    await page.goto(training + "," + c.id);
    await page.getByLabel("原错题占比").selectOption("100");
    await page.getByLabel("建议数量").selectOption("2");
    await expect(button("加入建议题目 · 2 道")).toBeVisible();
    const firstSuggestions = await page.getByText(/^轮换题\d$/).allTextContents();
    await button("换一组建议").click();
    await expect(button("加入建议题目 · 2 道")).toBeVisible();
    for (const old of firstSuggestions) await expect(page.getByText(old, { exact: true })).toHaveCount(0);
    await button("加入建议题目 · 2 道").click();
    const initial = await sheet.locator("b").allTextContents();
    const first = initial.find(t => t.startsWith("1. "))!.slice(3);
    const second = initial.find(t => t.startsWith("2. "))!.slice(3);
    await button("锁定 " + first).click();
    await button("换一批").click();
    await expect(sheet).toContainText("已换 1 道");
    await expect(sheet).toContainText("1. " + first);
    await expect(sheet).not.toContainText("2. " + second);
    if (process.env.OJ_UI_SCREENSHOT_DIR) {
      for (const width of [1366, 1024, 768, 320]) {
        await page.setViewportSize({ width, height: 768 });
        await page.evaluate(() => window.scrollTo(0, 0));
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        if (width >= 1024) {
          await expect(button("查看题单 · 已选 2 道")).toBeHidden();
          await expect(sheet.locator("..")).toHaveCSS("position", "sticky");
        } else {
          await expect(button("查看题单 · 已选 2 道")).toBeInViewport();
        }
        await page.screenshot({ path: path.join(process.env.OJ_UI_SCREENSHOT_DIR, "training-" + width + ".png") });
      }
      await page.setViewportSize({ width: 1366, height: 768 });
    }
    await page.reload();
    await expect(sheet).toContainText("已恢复本机题单");
    await expect(button("解锁 " + first)).toBeVisible();
    await page.getByLabel("专项标题").fill("分组名单复核");
    await button("移除接收人 " + c.username).click();
    await expect(page).toHaveURL(new RegExp("students=" + b.id + "$"));
    await expect(page.getByLabel("专项标题")).toHaveValue("分组名单复核");
    await button("移除接收人 " + b.username).click();
    await expect(page).not.toHaveURL(/[?&]students=/);
    await expect(page.getByLabel("专项标题")).toHaveValue("分组名单复核");
    await expect(button("解锁 " + first)).toBeVisible();
    await page.reload();
    await expect(button("解锁 " + first)).toBeVisible();
    await expect(button("移除接收人 " + b.username)).toHaveCount(0);
    await expect(button("移除接收人 " + c.username)).toHaveCount(0);
    await page.goto("/teacher/learning/" + b.id + "?view=training");
    await expect(sheet).toContainText("编程 0 道");
    await login(other.username);
    await page.goto(training);
    await expect(sheet).toContainText("编程 0 道");
    await login(teacher.username);
    await page.goto(training);
    await expect(sheet).toContainText("已锁定 1 道");
    await page.getByLabel("原错题占比").selectOption("100");
    const firstId = programs[Number(first.slice(-1))];
    const conflict = await db.learningAssignment.create({ data: { title: "冲突任务", studentId: b.id,
      createdById: teacher.id, problems: { create: { problemId: firstId, problemTitle: first, problemCategory: base.category,
        problemDifficulty: base.difficulty } } } });
    await button("预览编程专项").click();
    await expect(page.getByRole("alert").filter({ hasText: b.username })).toContainText(first);
    expect(await db.learningAssignment.count({ where: { studentId: a.id } })).toBe(0);
    await db.learningAssignment.update({ where: { id: conflict.id }, data: { status: "archived", archivedAt: new Date() } });
    const option = page.getByLabel("按每位学生的薄弱点分别组题");
    await option.check();
    await button("预览编程专项").click();
    await expect(page.getByText(b.username + " · 2 道", { exact: true })).toBeVisible();
    await page.getByLabel("建议数量").selectOption("3");
    await expect(button("确认下发编程专项")).toHaveCount(0);
    await button("预览编程专项").click();
    await expect(button("确认下发编程专项")).toBeEnabled();
    // Another tab can replace this page's login cookie without reloading it.
    const originalCookies = await page.context().cookies();
    const switched = await page.context().request.post("/api/auth/login", {
      data: { username: other.username, password }, headers: { origin: "http://127.0.0.1:3100" },
    });
    expect(switched.ok()).toBe(true);
    for (const label of ["确认下发编程专项", "预览编程专项"]) {
      const rejected = page.waitForResponse(res => res.status() === 409 &&
        (res.url().includes("/assignments/bulk") || res.url().includes("action=individual")));
      await button(label).click();
      await rejected;
      await expect(page.getByRole("alert").filter({ hasText: "后台账号已切换" })).toBeVisible();
      expect(await db.learningAssignment.count({ where: { studentId: { in: [a.id, b.id] }, status: "active" } })).toBe(0);
    }
    await page.context().clearCookies();
    await page.context().addCookies(originalCookies);
    await button("预览编程专项").click();
    await button("确认下发编程专项").click();
    await expect(page).toHaveURL(/view=tracking/);
    const tasks = await db.learningAssignment.findMany({ where: { createdById: teacher.id, status: "active" },
      include: { problems: { orderBy: { order: "asc" } } }, orderBy: { studentId: "asc" } });
    expect(tasks).toHaveLength(2);
    for (const row of tasks) {
      expect(row.problems).toHaveLength(2);
      expect(row.problems[0].problemId).toBe(firstId);
      expect(row.studentId === a.id ? programs.slice(0, 5) : programs.slice(5)).toContain(row.problems[1].problemId);
    }
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(training + "&kind=judge");
    await expect(sheet).toContainText("编程 0 道");
    await page.getByLabel("原错题占比").selectOption("100");
    await button("加入建议题目 · 1 道").click();
    await button("查看题单 · 已选 1 道").click();
    await button("小测").click();
    await option.check();
    await expect(option).toBeChecked();
    await button("预览客观题任务").click();
    await expect(page.locator("summary").filter({ hasText: b.username })).toBeVisible();
    await page.locator("summary").filter({ hasText: b.username }).click();
    await expect(page.getByText("判断 " + b.id + " 是偶数", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await button("确认下发给 2 名学生").click();
    await expect(page.getByText(/已分别下发 2 份题单/)).toBeVisible();
    const assigned = await db.objectivePractice.findMany({ where: { createdById: teacher.id },
      include: { recipients: true, items: true }, orderBy: { id: "asc" } });
    expect(assigned.map(p => [p.recipients[0].studentId, p.items[0].problemId])).toEqual([[a.id, papers[0]], [b.id, papers[1]]]);
    await page.reload();
    await expect(sheet).toContainText("客观 0 小题");
    await expect(page.getByText(/上次下发.*尚未作答/).first()).toBeVisible();
  } finally {
    await db.$disconnect();
  }
});
