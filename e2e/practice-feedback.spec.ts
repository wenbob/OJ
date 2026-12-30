import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import path from "node:path";

const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
const db = new PrismaClient({ datasources: { db: { url } } });
const staffSetting = { key: "aiStaffProgrammingAssistEnabled" };
let previous: string;
let examId: number;
let assignmentId: number;

const sample = {
  status: "sample_failed", runtimeMs: 7,
  errorMessage: "程序输出与标准输出不一致",
  cases: [
    { caseIndex: 1, input: "1 0", expectedOutput: "1", actualOutput: "1", runtimeMs: 2, status: "matched" },
    { caseIndex: 2, input: "1 2", expectedOutput: "3", actualOutput: "-1", runtimeMs: 5, status: "mismatched",
      errorMessage: "程序输出与标准输出不一致" },
  ],
};
const failed = { id: 501, status: "Wrong Answer", passedCount: 1, totalCount: 2, runtimeMs: 6 };
const passed = { ...failed, status: "Accepted", passedCount: 2 };
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
type Role = "student" | "teacher" | "admin";

test.beforeAll(async () => {
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  previous = (await db.systemSetting.findUniqueOrThrow({ where: staffSetting })).value;
  await db.systemSetting.update({ where: staffSetting, data: { value: "true" } });
  const student = await db.user.create({ data: {
    username: "e2e-motion", role: "student", passwordHash: await hash("e2e-motion-password", 10),
    studentProfile: { create: { aiAccessEnabled: true } },
  } });
  assignmentId = (await db.learningAssignment.create({ data: {
    studentId: student.id, createdById: 3, title: "专项反馈",
    problems: { create: { problemId: 101, order: 1, problemTitle: "E2E 加法题", problemCategory: "测试", problemDifficulty: "入门" } },
  } })).id;
  examId = (await db.exam.create({ data: {
    createdById: 3, title: "反馈练习", examType: "programming",
    problems: { create: [101, 104].map((problemId, i) => ({ order: i + 1, problemId })) },
  } })).id;
});

test.afterAll(async () => {
  try {
    if (previous !== undefined) await db.systemSetting.update({ where: staffSetting, data: { value: previous } });
    if (examId) await db.exam.delete({ where: { id: examId } });
    if (assignmentId) await db.learningAssignment.update({ where: { id: assignmentId }, data: { archivedAt: new Date() } });
  } finally { await db.$disconnect(); }
});

async function login(page: Page, role: Role) {
  await page.setViewportSize({ width: 1366, height: 768 });
  const user = role === "student" ? "e2e-motion" : `e2e-${role}`;
  await page.goto("/login");
  await page.getByLabel("用户名").fill(user);
  await page.getByLabel("密码").fill(user + "-password");
  await button(page, "登录").click();
  await expect(page).toHaveURL(new RegExp("/" + role + "$"));
}

async function capture(page: Page, name: string) {
  if (process.env.OJ_UI_SCREENSHOT_DIR) await page.screenshot({
    path: path.join(process.env.OJ_UI_SCREENSHOT_DIR, name + ".png"),
    animations: "disabled", style: "nextjs-portal{display:none}",
  });
}

for (const role of ["student", "teacher", "admin"] as const) {
  test(`${role} sees the first mismatch and a stable editor on both practice routes`, async ({ page }) => {
    await login(page, role);
    const student = role === "student";
    const paths = student ? ["/student/problems/101", "/student/problems/101?assignment=" + assignmentId]
      : [`/${role}/practice/problems/101`, `/${role}/exams/${examId}/practice`];
    const editor = page.locator(".monaco-editor").first();
    const report = page.locator(".ws-report");
    await page.route("**/api/problems/101/run", route => route.fulfill({ json: { run: sample } }));
    let accepted = false;
    await page.route("**/api/problems/101/submit", route => route.fulfill({ json: {
      submission: accepted ? passed : failed, firstAccepted: true,
      countedForLearningAssignment: accepted && !!route.request().postDataJSON().learningAssignmentId,
    } }));
    for (const [index, target] of paths.entries()) {
      accepted = false;
      await page.goto(target);
      await expect(editor).toBeVisible();
      await expect(button(page, "提交代码")).toBeInViewport();
      const before = await editor.boundingBox();
      await button(page, "在线自测").click();
      await expect(report.locator("summary")).toContainText("样例 2 · 不匹配");
      await expect(report.getByTestId("sample-actual-output").locator("mark").first()).toBeInViewport();
      await expect(report.getByTestId("sample-expected-output")).toHaveText("3");
      await expect(report).not.toContainText("程序输出与标准输出不一致");
      await expect.poll(() => editor.boundingBox()).toEqual(before);
      await capture(page, `${role}-${index}-trial`);
      await button(page, "放大结果区").click();
      await expect(report.getByText("样例 1 · 匹配")).toBeInViewport();
      await page.keyboard.press("Escape");
      await expect(button(page, "放大结果区")).toBeFocused();
      await editor.locator(".view-lines").click();
      await page.keyboard.press("Space");
      await expect(report).toContainText("修改前的代码");
      await button(page, "提交代码").click();
      await expect(report.getByText("答案不正确")).toBeInViewport();
      await expect(report.getByTestId("sample-output-comparison")).toHaveCount(0);
      await expect.poll(() => editor.boundingBox()).toEqual(before);
      await capture(page, `${role}-${index}-submit`);
      if (index === 1) {
        accepted = true;
        await button(page, "提交代码").click();
        await expect(report.getByText("通过了", { exact: true })).toBeVisible();
        if (!student) await expect(page.getByLabel("通过此题提示")).toHaveCount(0);
        else await expect(report).toContainText("已计入专项练习");
        await expect(page.getByLabel("通过此题提示")).toBeHidden();
        await capture(page, role + "-accepted");
      }
    }
  });
}

test("a late trial cannot replace a newer verdict, even after a code edit or busy response", async ({ page }) => {
  await login(page, "student");
  await page.goto("/student/problems/101");
  const editor = page.locator(".monaco-editor").first();
  await expect(editor).toBeVisible();
  const samples = page.getByRole("tab", { name: "运行样例" });
  const custom = page.getByRole("tab", { name: "自定义输入" });
  await samples.press("ArrowRight");
  await expect(custom).toBeFocused();
  await page.getByLabel("程序输入", { exact: true }).fill("8 13");
  await custom.press("Home");
  await expect(samples).toBeFocused();
  await samples.press("End");
  await expect(page.getByLabel("程序输入", { exact: true })).toHaveValue("8 13");
  await custom.press("ArrowLeft");
  await expect(samples).toHaveAttribute("aria-selected", "true");
  let finish!: () => void;
  const wait = new Promise<void>(resolve => { finish = resolve; });
  await page.route("**/api/problems/101/run", async route => {
    await wait;
    await route.fulfill({ json: { run: { status: "sample_passed", runtimeMs: 2, cases: [sample.cases[0]] } } });
  });
  let submits = 0;
  await page.route("**/api/problems/101/submit", async route => {
    submits++;
    if (submits === 2) return route.fulfill({ status: 503, headers: { "Retry-After": "2" }, json: { error: "评测队列繁忙" } });
    return route.fulfill({ json: { submission: submits === 1 ? failed : passed, firstAccepted: submits === 3 } });
  });
  await button(page, "在线自测").click();
  await expect(button(page, "自测中")).toBeDisabled();
  await editor.locator(".view-lines").click();
  await page.keyboard.press("Space");
  await button(page, "提交代码").click();
  const report = page.locator(".ws-report");
  await expect(report).toContainText("未通过");
  await expect(report).toHaveAttribute("data-tone", "bad");
  finish();
  await expect(button(page, "在线自测")).toBeEnabled();
  await expect(report).toContainText("未通过");
  await expect(report).not.toContainText("样例匹配");
  await button(page, "提交代码").click();
  await expect(page.getByRole("button", { name: /秒后可提交/ })).toBeDisabled();
  await expect(report).toContainText("评测队列繁忙");
  await expect(report).toHaveAttribute("data-tone", "warning");
  await expect(report).not.toContainText("未通过");
  await expect(button(page, "提交代码")).toBeEnabled();
  expect(submits).toBe(2);
  await button(page, "提交代码").click();
  const celebration = page.getByLabel("通过此题提示", { exact: true });
  await expect(celebration).toBeVisible();
  await expect(celebration).toBeHidden();
  await button(page, "提交代码").click();
  await expect(button(page, "提交代码")).toBeEnabled();
  await expect(report).toContainText("通过了");
  await expect(report).toHaveAttribute("data-tone", "good");
  await expect(celebration).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  submits = 2;
  await button(page, "提交代码").click();
  await expect(button(page, "提交代码")).toBeEnabled();
  await expect(celebration).toHaveCount(0);
  await expect(report.locator(".ws-signal")).toHaveCSS("animation-name", "none");
  let attempts = 0;
  await page.route("**/api/problems/101/submit", route => {
    attempts++;
    return route.fulfill({ status: 200, contentType: "application/json", body: "{" });
  });
  await button(page, "提交代码").click();
  await expect(report).toHaveAttribute("data-tone", "warning");
  await expect(report).toContainText("提交结果待确认");
  await expect(report.getByRole("link", { name: "查看本题提交记录" })).toHaveAttribute("href", "/student/submissions?problemId=101");
  await expect(button(page, "提交代码")).toBeEnabled();
  expect(attempts).toBe(1);
});

test("AI respects the reading position while hidden and during a response", async ({ page }) => {
  await login(page, "student");
  await page.goto("/student/problems/101");
  let requests = 0;
  let reply!: () => void;
  const wait = new Promise<void>(resolve => { reply = resolve; });
  await page.route("**/api/ai/problem-assist", async route => {
    const body = route.request().postDataJSON();
    if (++requests === 2) await wait;
    await route.fulfill({ json: { advice: "第" + requests + "次提示。" + "注意变量的范围和边界条件。".repeat(120),
      conversationId: body.conversationId, requestId: body.requestId, cooldownSeconds: 0 } });
  });
  await button(page, "AI 学习助手").click();
  const log = page.getByRole("log", { name: "本题对话" });
  const top = () => log.evaluate(el => el.scrollTop);
  await button(page, "理解题目").click();
  await expect.poll(top).toBeGreaterThan(100);
  await button(page, "下一步提示").click();
  await expect(log).toHaveAttribute("aria-busy", "true");
  await expect(button(page, "下一步提示")).toHaveAttribute("aria-busy", "true");
  await expect(button(page, "理解题目")).toHaveAttribute("aria-busy", "false");
  await expect(button(page, "检查当前代码")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator(".ai-desk-meta[aria-live]")).toHaveCount(0);
  await log.evaluate(el => { el.scrollTop = 28; });
  await expect.poll(top).toBe(28);
  await button(page, "题面").click();
  reply();
  await expect(page.locator(".ai-desk-log")).toContainText("第2次提示");
  await button(page, "AI 学习助手").click();
  await expect(log).toContainText("第2次提示");
  await page.setViewportSize({ width: 1280, height: 774 });
  await expect.poll(top).toBe(28);
  await capture(page, "reading-preserved");
});

test("mobile results remain visible without switching away from the answer or moving the buttons", async ({ page }) => {
  await login(page, "student");
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/student/problems/101");
  await button(page, "作答").click();
  await expect(page.locator(".monaco-editor").first()).toBeVisible();
  const actions = page.locator(".ws-actions");
  const position = await actions.boundingBox();
  await page.route("**/api/problems/101/run", route => route.fulfill({ json: { run: sample, cooldownSeconds: 5 } }));
  await page.route("**/api/problems/101/submit", route => route.fulfill({ json: { submission: failed } }));
  await button(page, "在线自测").click();
  await expect(page.getByTestId("sample-actual-output")).toBeInViewport();
  await capture(page, "mobile-failed");
  await button(page, "提交代码").click();
  await expect(page.getByText("答案不正确", { exact: true })).toBeInViewport();
  await expect(button(page, "作答")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => actions.boundingBox()).toEqual(position);
  await capture(page, "mobile-submit");
});

test("formal programming exams keep the same result panel without a celebration overlay", async ({ page }) => {
  await login(page, "student");
  const origin = new URL(page.url()).origin;
  const started = await page.request.post("/api/exams/205/start", { headers: { origin } });
  expect(started.ok()).toBeTruthy();
  try {
    await page.goto("/student/exams/205/take?problemId=101");
    await page.route("**/api/problems/101/submit", route => route.fulfill({ json: { firstAccepted: true, submission: passed } }));
    const editor = page.locator(".monaco-editor").first();
    await expect(editor).toBeVisible();
    const before = await editor.boundingBox();
    await button(page, "提交本题代码").click();
    await expect(page.getByText("通过了", { exact: true })).toBeInViewport();
    await expect(page.getByLabel("通过此题提示")).toHaveCount(0);
    await expect.poll(() => editor.boundingBox()).toEqual(before);
    await expect(page.locator(".ws-exam-top")).toHaveCSS("position", "sticky");
    await capture(page, "formal-exam");
  } finally {
    await page.request.post("/api/exams/205/submit", { headers: { origin } });
  }
});
