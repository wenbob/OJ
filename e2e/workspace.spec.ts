import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { seedBrowserDraft } from "./draft-fixtures";

async function enter(page: Page) {
  await page.goto("/login");
  await page.getByLabel("用户名").fill("e2e-student");
  await page.getByLabel("密码").fill("e2e-student-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/student$/);
}

async function screenshot(page: Page, name: string) {
  if (!process.env.OJ_UI_SCREENSHOT_DIR) return;
  const directory = process.env.OJ_UI_SCREENSHOT_DIR;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, name + ".png"), animations: "disabled", style: "nextjs-portal {display: none}" });
}

const practice = { userId: 2, role: "student", scope: "practice" } as const;
const code = "// 本机草稿 123\nint main() { return 0; }";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("local Monaco, split controls, focus, AI and mobile results keep one draft", async ({ page }) => {
  const errors: string[] = [];
  const resources: URL[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", r => { if (/monaco|\/vs\//.test(r.url())) resources.push(new URL(r.url())); });
  await page.setViewportSize({ width: 1366, height: 768 });
  await enter(page);
  await screenshot(page, "today");
  const key = await seedBrowserDraft(page, practice, "programming", 101, code);
  await page.goto("/student/problems/101?returnTo=" + encodeURIComponent("/student/problems?problemType=programming&pageSize=50"));
  const editor = page.getByRole("textbox", { name: "Editor content", exact: true });
  await expect(editor).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("本机草稿");
  expect(resources.some(r => r.pathname.endsWith("/vs/loader.js"))).toBe(true);
  expect(resources.every(r => r.origin === new URL(page.url()).origin)).toBe(true);
  const separator = page.getByRole("separator", { name: "调整题面宽度" });
  await expect(separator).toHaveAttribute("aria-valuenow", "46");
  await screenshot(page, "workspace");
  const rect = (await separator.boundingBox())!;
  await page.mouse.move(rect.x + 8, rect.y + 50);
  await page.mouse.down();
  await page.mouse.move(rect.x - 55, rect.y + 50);
  await page.mouse.up();
  await expect.poll(async () => Number(await separator.getAttribute("aria-valuenow"))).toBeLessThan(46);
  await separator.press("Home");
  await separator.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "39");
  await page.reload();
  await expect(separator).toHaveAttribute("aria-valuenow", "39");
  await separator.dblclick();
  await expect(separator).toHaveAttribute("aria-valuenow", "46");
  await button(page, "专注模式").click();
  await expect(page.locator("[data-app-shell-header]")).toBeHidden();
  const ai = page.getByRole("heading", { name: "AI 学习助手" });
  await expect(ai).toHaveCount(0);
  await button(page, "AI 学习助手").click();
  await expect(ai).toBeVisible();
  await button(page, "题面").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-app-shell-header]")).toBeVisible();
  await expect(editor).toBeVisible();
  for (const width of [1440, 1024, 768, 320]) {
    await page.setViewportSize({ width, height: 844 });
    if (width < 840) {
      await button(page, "题面").click();
      await expect(page.locator("article.surface")).toBeVisible();
      await button(page, "作答").click();
    }
    await expect(editor).toBeVisible();
    await expect(button(page, "提交代码")).toBeInViewport();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator(".monaco-editor .view-lines")).toContainText("本机草稿");
  }
  await screenshot(page, "workspace-mobile");
  await page.route("**/api/problems/101/run", route => route.fulfill({ json: {
    cooldownSeconds: 0, run: { status: "sample_passed", runtimeMs: 2, cases: [
      { status: "matched", input: "1 2", expectedOutput: "3", actualOutput: "3", runtimeMs: 2, caseIndex: 1 },
    ] },
  } }));
  await button(page, "在线自测").click();
  await expect(page.getByTestId("problem-run-result")).toHaveCount(1);
  await expect(page.locator(".ws-report")).toHaveAttribute("data-tone", "sample");
  await expect(page.getByText(/提交代码后才能判定是否通过/)).toBeInViewport();
  await expect(editor).toBeVisible();
  await button(page, "结果").click();
  const trial = page.getByTestId("problem-run-result");
  await expect(trial).toBeVisible();
  await page.locator(".ws-feedback summary").click();
  await expect(trial).toBeHidden();
  await button(page, "作答").click();
  await button(page, "在线自测").click();
  await button(page, "结果").click();
  await expect(trial).toBeVisible();
  await button(page, "作答").click();
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)!).content, key)).toBe(code);
  await page.route("**/api/problems/101/submit", route => route.fulfill({ json: {
    submission: { id: 215, status: "Accepted", passedCount: 3, totalCount: 3, runtimeMs: 2 },
  } }));
  await button(page, "提交代码").click();
  const next = page.getByRole("link", { name: "继续下一题" });
  await button(page, "结果").click();
  await expect(page.getByTestId("submission-result")).toBeVisible();
  await expect(trial).toBeHidden();
  await button(page, "作答").click();
  await expect(next).toHaveAttribute("href", /\/student\/problems\/\d+\?returnTo=.*programming.*pageSize/);
  await next.click();
  await expect(page).not.toHaveURL(/problems\/101\?/);
  expect(errors).toEqual([]);
});

test("local editor loading failure preserves the draft without a reload", async ({ page }) => {
  await enter(page);
  const key = await seedBrowserDraft(page, practice, "programming", 101, code);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/vs/loader.js", route => route.abort("failed"));
  await page.goto("/student/problems/101");
  const basic = page.getByRole("textbox", { name: "基础代码输入" });
  await expect(basic).toHaveValue(code, { timeout: 15000 });
  await basic.fill(code + "\n// 继续作答");
  await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k)!).content, key)).toBe(code + "\n// 继续作答");
  await expect(button(page, "提交代码")).toBeEnabled();
  await screenshot(page, "workspace-fallback");
  expect(errors).toEqual([]);
});

test("mobile card keeps its answer through panel switches and focus mode", async ({ page }) => {
  await enter(page);
  await page.goto("/student/problems/103");
  await expect(button(page, "批量输入")).toBeVisible();
  await screenshot(page, "workspace-card");
  await page.setViewportSize({ width: 320, height: 800 });
  await button(page, "作答").click();
  const first = page.getByRole("radio", { name: "第 1 题选项 A" });
  await first.check();
  await button(page, "稍后检查").click();
  await button(page, "题面").click();
  await button(page, "结果").click();
  await expect(page.locator(".ws-results")).toContainText("运行或提交后");
  await button(page, "作答").click();
  await button(page, "专注模式").click();
  await expect(first).toBeChecked();
  await expect(button(page, "稍后检查")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "提交本题答案")).toBeInViewport();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await screenshot(page, "workspace-card-mobile");
});
