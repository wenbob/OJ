import { expect, test, type Page } from "@playwright/test";
import { seedBrowserDraft } from "./draft-fixtures";
import path from "node:path";

async function capture(page: Page, name: string) {
  if (!process.env.OJ_UI_SCREENSHOT_DIR) return;
  await page.screenshot({
    path: path.join(process.env.OJ_UI_SCREENSHOT_DIR, name + ".png"),
    animations: "disabled",
    style: "nextjs-portal {display: none}",
  });
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const code = "// 独立草稿\nint main() {\n  return 0;\n}";
async function openPractice(page: Page) {
  await page.goto("/login");
  await page.getByLabel("用户名").fill("e2e-student");
  await page.getByLabel("密码").fill("e2e-student-password");
  await button(page, "登录").click();
  await expect(page).toHaveURL(/\/student$/);
  await seedBrowserDraft(page, { userId: 2, role: "student", scope: "practice" }, "programming", 101, code);
  await page.goto("/student/problems/101");
}

const actions = ["理解题目", "下一步提示", "检查当前代码"];
const show = (page: Page) => button(page, "AI 学习助手").click();

test("three practice actions keep the editor visible and resume a lost request in place", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const calls: Array<{ mode: string; requestId: string; history: unknown[]; code?: string; reread?: boolean; readingCheck?: boolean }> = [];
  await page.route("**/api/ai/problem-assist", async route => {
    const body = route.request().postDataJSON();
    calls.push(body);
    if (calls.length === 3) return route.abort();
    await route.fulfill({ json: { advice: "看看题目中的相等条件。" + calls.length, cached: false,
      cooldownSeconds: 20, remainingCooldownSeconds: 0,
      requestId: body.requestId, conversationId: body.conversationId } });
  });
  await openPractice(page);
  const editor = page.locator(".monaco-editor").first();
  await expect(editor).toBeVisible();
  const before = await editor.boundingBox();
  await show(page);
  const scroll = await page.evaluate(() => window.scrollY);
  expect(calls).toHaveLength(0);
  const controls = page.getByRole("group", { name: "AI 辅助功能" });
  await expect(controls.getByRole("button")).toHaveText(actions);
  await capture(page, "desk-empty");
  await expect(page.getByRole("heading", { name: "AI 学习助手" })).toHaveCount(1);
  await button(page, actions[0]).click();
  await expect(page.getByText("看看题目中的相等条件。1")).toBeVisible();
  await button(page, actions[0]).click();
  await expect(page.getByText("看看题目中的相等条件。2")).toBeVisible();
  expect(calls[0].code).toBeUndefined();
  expect(calls[1]).toMatchObject({ reread: true, history: [] });
  await button(page, actions[1]).click();
  await expect(page.locator(".ai-desk").getByRole("alert")).toContainText("网络");
  await button(page, actions[1]).click();
  await expect(page.getByText("看看题目中的相等条件。4")).toBeVisible();
  expect(calls[2].requestId).toBe(calls[3].requestId);
  await button(page, actions[1]).click();
  await expect(page.getByText("看看题目中的相等条件。5")).toBeVisible();
  expect(calls[4].history).toHaveLength(6);
  await button(page, actions[2]).click();
  await expect(page.getByText("看看题目中的相等条件。6")).toBeVisible();
  expect(calls[5]).toMatchObject({ code, mode: "code_review" });
  await capture(page, "desk-chat");
  expect(await editor.boundingBox()).toEqual(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
  await expect(controls.getByRole("button")).toHaveText(actions);
  await editor.locator(".view-lines").click();
  await page.keyboard.press("Space");
  await expect(page.getByText(/代码已修改/)).toBeVisible();
  await button(page, actions[2]).click();
  await expect(page.getByText("看看题目中的相等条件。7")).toBeVisible();
  expect(calls[6].history).toHaveLength(0);
  expect(calls[6].code).not.toBe(code);
  await button(page, actions[1]).click();
  await expect(page.getByText("看看题目中的相等条件。8")).toBeVisible();
  expect(calls[7].history).toHaveLength(2);
  expect(calls[7].history[1]).toMatchObject({ content: "看看题目中的相等条件。7" });
  await button(page, "题面").click();
  await show(page);
  await expect(page.getByText("看看题目中的相等条件。7")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("oj-ai-chat:v1:student-2:scope-practice:problem-101")))
    .not.toContain("独立草稿");
});

test("rereading and revising a draft send only bounded clues and the current version's conversation", async ({ page }) => {
  const turns: Array<Record<string, unknown>> = [];
  await page.route("**/vs/loader.js", route => route.abort());
  await page.route("**/api/ai/problem-assist", async route => {
    const body = route.request().postDataJSON();
    turns.push(body);
    await route.fulfill({ json: {
      advice: turns.length === 1 ? "看看分号，旧版提示。" : "本题提示。" + turns.length,
      requestId: body.requestId, conversationId: body.conversationId, remainingCooldownSeconds: 0,
    } });
  });
  await openPractice(page);
  const editor = page.getByLabel("基础代码输入");
  await editor.fill("int main(){\n  int n = 1\n}");
  await show(page);
  await button(page, actions[2]).click();
  await expect(page.getByText("看看分号，旧版提示。")).toBeVisible();
  await editor.fill("int main(){\n  int n = 1;\n}");
  for (const index of [0, 0, 0, 2, 1]) {
    const count = turns.length + 1;
    await button(page, actions[index]).click();
    await expect(page.getByText("本题提示。" + count)).toBeVisible();
  }
  for (const read of turns.slice(1, 4)) {
    expect(read.history).toEqual([]);
    expect(read.code).toBeUndefined();
    expect(read.editorChange).toBeUndefined();
    expect(read.earlierTopics).toBeUndefined();
  }
  expect(turns[3]).toMatchObject({ reread: true, readingCheck: true });
  expect(turns[4]).toMatchObject({ editorChange: "第 2 行新增了分号", earlierTopics: ["分号"] });
  expect(turns[5].editorChange).toBeUndefined();
  expect(JSON.stringify(turns.slice(1))).not.toContain("旧版提示");
  expect(turns[5].history).toHaveLength(8);
});

test("mobile assistant has its own space, with no automatic help or follow-up buttons", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/vs/loader.js", route => route.abort());
  let calls = 0;
  await page.route("**/api/ai/problem-assist", async route => {
    calls += 1;
    const body = route.request().postDataJSON();
    await route.fulfill({ json: { advice: "留意题意。".repeat(40), requestId: body.requestId,
      conversationId: body.conversationId, cooldownSeconds: 0 } });
  });
  await page.route("**/api/problems/101/submit", route => route.fulfill({ json: {
    submission: { id: 900, status: "Wrong Answer", passedCount: 1, totalCount: 2, runtimeMs: 1 },
  } }));
  await openPractice(page);
  await button(page, "作答").click();
  await expect(page.getByLabel("基础代码输入")).toHaveValue(code);
  await button(page, "提交代码").click();
  await button(page, "结果").click();
  await expect(page.locator(".ws-feedback")).toBeVisible();
  await expect(page.getByText(/请 AI 帮我/)).toHaveCount(0);
  await show(page);
  await expect(button(page, "提交代码")).toBeHidden();
  expect(calls).toBe(0);
  const q = page.getByLabel("向 AI 询问当前题目");
  await q.fill("刚好相等怎么办？");
  await button(page, "发送当前题目的问题").click();
  await expect(page.getByText(/留意题意/)).toBeVisible();
  for (const width of [320, 375, 768, 932, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(q).toBeInViewport();
    await capture(page, "desk-" + width);
    for (const action of actions) await expect(button(page, action)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await button(page, "作答").click();
  await expect(page.getByLabel("基础代码输入")).toHaveValue(code);
  expect(calls).toBe(1);
});
