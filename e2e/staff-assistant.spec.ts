import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import path from "node:path";
import { seedBrowserDraft } from "./draft-fixtures";

const databaseUrl = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const setting = { key: "aiStaffProgrammingAssistEnabled" };
const actions = ["理解题目", "下一步提示", "检查当前代码"];
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const draft = "// 日常草稿\nint main() {}";
const examDraft = "// 考试练习草稿\nint main() {}";
let examId: number;
let previous: string;
const submissionIds: number[] = [];

test.beforeAll(async () => {
  expect(databaseUrl).toMatch(/\/prisma\/e2e\.db$/);
  previous = (await db.systemSetting.findUniqueOrThrow({ where: setting })).value;
  await db.systemSetting.update({ where: setting, data: { value: "true" } });
  const exam = await db.exam.create({ data: {
    createdById: 3, title: "编程练习", examType: "programming", aiEnabled: false,
    problems: { create: [101, 104, 102].map((problemId, i) => ({ order: i + 1, problemId })) },
  } });
  examId = exam.id;
  for (const userId of [1, 3]) {
    const saved = await db.submission.create({ data: {
      userId, problemId: 101, submissionType: "practice", status: "Wrong Answer",
      code: "int main() {}", language: "C++17", passedCount: 1, totalCount: 2,
    } });
    submissionIds.push(saved.id);
  }
});

test.afterAll(async () => {
  try {
    if (previous !== undefined) await db.systemSetting.update({ where: setting, data: { value: previous } });
    if (examId) await db.exam.delete({ where: { id: examId } });
    await db.submission.deleteMany({ where: { id: { in: submissionIds } } });
  } finally { await db.$disconnect(); }
});

async function capture(page: Page, name: string) {
  if (process.env.OJ_UI_SCREENSHOT_DIR) await page.screenshot({
    path: path.join(process.env.OJ_UI_SCREENSHOT_DIR, name + ".png"),
    animations: "disabled", style: "nextjs-portal {display:none}",
  });
}

for (const role of ["teacher", "admin"] as const) {
  test(`${role} shares the split assistant in the library and exam practice without mixing drafts or chats`, async ({ page }) => {
    const userId = role === "teacher" ? 3 : 1;
    const calls: {
      code?: string; mode: string; problemId: number; examId?: number; reread?: boolean; history: unknown[];
    }[] = [];
    const requests: string[] = [];
    await page.route("**/api/**/programming-assist", async route => {
      const body = route.request().postDataJSON();
      requests.push(new URL(route.request().url()).pathname);
      calls.push(body);
      const advice = body.mode === "code_review"
        ? (body.examId ? "考试练习里的提示。" : "日常练习里的提示。")
        : `读题或提示第 ${calls.length} 次。`;
      await route.fulfill({ json: { advice,
        requestId: body.requestId, conversationId: body.conversationId, remainingCooldownSeconds: 0 } });
    });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/login");
    await page.getByLabel("用户名").fill(`e2e-${role}`);
    await page.getByLabel("密码").fill(`e2e-${role}-password`);
    await button(page, "登录").click();
    await expect(page).not.toHaveURL(/\/login/);
    await seedBrowserDraft(page, { role, userId, scope: "practice" }, "programming", 101, draft);
    await seedBrowserDraft(page, { role, userId, scope: "exam-practice", examId }, "programming", 101, examDraft);
    const list = `/${role}/practice?problemType=programming&pageSize=50`;
    const daily = `/${role}/practice/problems/101?returnTo=${encodeURIComponent(list)}`;
    const exam = `/${role}/exams/${examId}/practice`;
    const editor = page.locator(".monaco-editor").first();
    const panel = page.getByRole("group", { name: "AI 辅助功能" });
    for (const inExam of [false, true]) {
      await page.goto(inExam ? exam : daily);
      await expect(page.getByRole("link", { name: inExam ? "返回模拟考试管理" : "返回题库", exact: true }))
        .toHaveAttribute("href", inExam ? `/${role}/exams` : list);
      await expect(page.getByText("最近一次练习提交", { exact: true })).toBeVisible();
      await expect(editor).toBeVisible();
      await expect(button(page, "提交代码")).toBeInViewport();
      await expect(page.locator(".ws-grid > aside > details")).toHaveCount(0);
      await capture(page, role + (inExam ? "-exam" : "-daily"));
      const before = await editor.boundingBox();
      await button(page, "AI 学习助手").click();
      await expect(panel.getByRole("button")).toHaveText(actions);
      await expect(page.locator(".ws-grid > article")).toBeHidden();
      await expect(page.getByText("日常练习里的提示。")).toHaveCount(0);
      const start = inExam ? 5 : 0;
      expect(calls).toHaveLength(start);
      for (const action of [actions[0], actions[0], actions[1], actions[1]]) {
        const number = calls.length + 1;
        await button(page, action).click();
        await expect(page.getByText(`读题或提示第 ${number} 次。`)).toBeVisible();
      }
      await button(page, actions[2]).click();
      await expect(page.getByText(inExam ? "考试练习里的提示。" : "日常练习里的提示。")).toBeVisible();
      const turns = calls.slice(start);
      expect(turns.map(turn => turn.mode)).toEqual(["overview", "overview", "next_step", "next_step", "code_review"]);
      expect(requests.slice(start)).toEqual(Array(5).fill("/api/admin/problems/101/programming-assist"));
      for (const turn of turns) {
        expect(turn.problemId).toBe(101);
        expect(turn.examId).toBe(inExam ? examId : undefined);
        expect(turn.code).toBe(turn.mode === "overview" ? undefined : inExam ? examDraft : draft);
      }
      expect(turns[0].reread).toBeUndefined();
      expect(turns[1].reread).toBe(true);
      expect(turns.map(turn => turn.history.length)).toEqual([0, 0, 4, 6, 8]);
      expect(await editor.boundingBox()).toEqual(before);
      await capture(page, role + (inExam ? "-exam-ai" : "-daily-ai"));
      await button(page, "专注模式").click();
      await expect(editor).toBeVisible();
      await expect(page.getByRole("complementary", { name: "考试题目" })).toBeHidden();
      await page.keyboard.press("Escape");
      await expect(button(page, "专注模式")).toBeVisible();
      for (const width of [1280, 1100, 1024, 768, 375, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(page.getByLabel("向 AI 询问当前题目")).toBeInViewport();
        for (const action of actions) await expect(button(page, action)).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (width === 375) await capture(page, role + (inExam ? "-exam-small" : "-daily-small"));
      }
      await button(page, "作答").click();
      await expect(editor).toBeVisible();
      await button(page, "AI 学习助手").click();
      await expect(page.getByText(inExam ? "考试练习里的提示。" : "日常练习里的提示。")).toBeVisible();
      await page.setViewportSize({ width: 1366, height: 768 });
    }
    await page.getByRole("link", { name: /第 2 题.*双倍题/ }).click();
    await expect(page.locator(".ws")).toHaveAttribute("data-problem", "104");
    await expect(button(page, "题面")).toHaveAttribute("aria-pressed", "true");
    await button(page, "AI 学习助手").click();
    await expect(page.getByText("考试练习里的提示。")).toHaveCount(0);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(exam + "?problemId=102");
    await expect(page.locator('.staff-practice-list a[aria-current="page"]')).toBeInViewport();
    await page.goto(daily);
    await button(page, "AI 学习助手").click();
    await expect(page.getByText("日常练习里的提示。")).toBeVisible();
    expect(calls).toHaveLength(10);
  });
}

test("staff programming switch and objective practice retain their separate controls", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("用户名").fill("e2e-teacher");
  await page.getByLabel("密码").fill("e2e-teacher-password");
  await button(page, "登录").click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto("/teacher/practice/problems/103");
  await expect(page.locator(".ws")).toBeVisible();
  await expect(button(page, "AI 学习助手")).toHaveCount(0);
  await db.systemSetting.update({ where: setting, data: { value: "false" } });
  try {
    for (const url of ["/teacher/practice/problems/101", `/teacher/exams/${examId}/practice`]) {
      await page.goto(url);
      await expect(page.locator(".ws")).toBeVisible();
      await expect(page.locator(".ws[data-assist]")).toHaveCount(0);
      await expect(page.getByText("AI 学习助手", { exact: true })).toHaveCount(0);
    }
  } finally {
    await db.systemSetting.update({ where: setting, data: { value: "true" } });
  }
});
