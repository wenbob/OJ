import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import path from "node:path";

const roles = ["student", "teacher", "admin"] as const;
type Role = (typeof roles)[number];

function testDatabase() {
  const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
  return new PrismaClient({ datasources: { db: { url } } });
}

async function login(page: Page, role: Role) {
  const response = await page.request.post("/api/auth/login", {
    data: { username: `e2e-${role}`, password: `e2e-${role}-password` },
    headers: { Origin: "http://127.0.0.1:3100" },
  });
  expect(response.status()).toBe(200);
}

async function capture(page: Page, name: string) {
  const directory = process.env.OJ_UI_SCREENSHOT_DIR;
  if (!directory) return;
  await page.screenshot({
    path: path.join(directory, `${process.env.OJ_SCREEN_PREFIX ?? "ui"}-${name}.png`),
    animations: "disabled", style: "nextjs-portal { display: none }",
  });
}

for (const role of roles) {
  test(`${role} home, library and exams fit a phone and laptop`, async ({ page }) => {
    test.setTimeout(75_000);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await login(page, role);
    const paths = { home: "", library: role === "student" ? "/problems" : "/practice", exams: "/exams" };
    for (const [name, suffix] of Object.entries(paths)) {
      await page.setViewportSize({ width: 1366, height: 830 });
      await page.goto(`/${role}${suffix}`);
      await expect(page.locator("main.app-stage")).toBeVisible();
      await expect(page.locator("h1").first()).toBeVisible();
      if (name !== "home") await expect(page.locator(".view-switch [aria-current=page]")).toHaveCount(1);
      if (name === "library") {
        const detailBase = role === "student" ? "/student/problems" : `/${role}/practice/problems`;
        await expect(page.locator(".problem-open a").first()).toHaveAttribute("href", new RegExp(`^${detailBase}/\\d+`));
        await expect(page.locator(".library-categories [aria-current=page]")).toHaveCount(1);
        if (role !== "student") {
          await expect(page.locator(".problem-count-link").first()).toHaveAttribute("href", new RegExp(`^/${role}/submissions`));
        }
        const row = page.locator(".problem-entry").first();
        await row.hover();
        await expect(row).not.toHaveCSS("transform", "none");
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(row).toHaveCSS("transform", "none");
        await page.mouse.move(1, 1);
        await page.emulateMedia({ reducedMotion: "no-preference" });
      }
      for (const width of [1366, 1024, 768, 640, 375, 320]) {
        await page.setViewportSize({ width, height: 830 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        const clipped = await page.locator(".collection-heading, .library-tools, .problem-list, .exam-row, .staff-entry, .exam-actions .btn").evaluateAll(nodes =>
          nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.className));
        expect(clipped, `${role} ${name} at ${width}px`).toEqual([]);
        if (name === "library" && width <= 375) {
          const first = page.locator(".problem-entry").first();
          await expect(first).toHaveCSS("display", "grid");
          await expect(first.getByRole("link").last()).toBeInViewport();
        }
        if ([1366, 768, 375, 320].includes(width)) await capture(page, `${role}-${name}-${width}`);
      }
    }
    expect(errors).toEqual([]);
  });
}

test("slow document loads show an in-page placeholder, then expose the active mobile tab", async ({ page }) => {
  await login(page, "student");
  await page.setViewportSize({ width: 320, height: 650 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  // The dedicated test server delays the leaderboard. Observe insertion, not wall-clock timing.
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelector(".initial-content[data-view=leaderboard]")) {
        performance.mark("leaderboard-placeholder");
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await page.goto("/student/leaderboard");
  expect(await page.evaluate(() => performance.getEntriesByName("leaderboard-placeholder").length)).toBe(1);
  await expect(page.locator(".initial-content")).toHaveCount(0);
  await expect(page.locator(".shell-header-top > a")).toHaveAccessibleName(/学生端/);
  await expect(page.locator(".shell-nav-items [aria-current=page]")).toBeInViewport({ ratio: 0.98 });
  await expect(page.getByRole("button", { name: "向左查看更多导航" })).toBeVisible();
  const current = page.locator(".shell-nav-items [aria-current=page]");
  await current.focus();
  await page.keyboard.press("Tab");
  const next = page.locator(".shell-nav-items a:focus-visible");
  await expect(next).toBeInViewport({ ratio: 0.98 });
  expect(await next.evaluate(node => {
    const box = node.getBoundingClientRect();
    const top = document.elementFromPoint(box.right - 3, box.top + box.height / 2);
    return node.contains(top);
  })).toBe(true);
  const duration = await page.locator(".app-stage > section").first().evaluate(element =>
    parseFloat(getComputedStyle(element).animationDuration));
  expect(duration).toBeLessThan(0.001);
});

test("staff can still reach exam actions on a phone with long titles", async ({ page }) => {
  const db = testDatabase();
  const teacher = await db.user.findUniqueOrThrow({ where: { username: "e2e-teacher" }, select: { id: true } });
  const title = "小屏考试 " + "Cplusplus".repeat(9);
  const exam = await db.exam.create({ data: { title, createdById: teacher.id }, select: { id: true } });
  try {
    for (const role of ["teacher", "admin"] as const) {
      await login(page, role);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.goto(`/${role}/exams`);
      const row = page.getByRole("row").filter({ hasText: title });
      await expect(row.getByRole("link", { name: "进入做题" })).toHaveAttribute("href", `/${role}/exams/${exam.id}/practice`);
      await expect(row.getByRole("link", { name: "编辑" })).toBeVisible();
      await expect(row.getByRole("button", { name: "发布", exact: true })).toBeVisible();
      expect(await row.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await capture(page, `${role}-long-exam`);
    }
  } finally {
    await db.exam.deleteMany({ where: { id: exam.id, title, createdById: teacher.id, status: "draft" } });
    await db.$disconnect();
  }
});

test("a restored category stays in view without scrolling away from the page heading", async ({ page }) => {
  const db = testDatabase();
  const rows = await db.problem.createManyAndReturn({
    data: Array.from({ length: 15 }, (_, index) => ({
      title: `练习分组测试 ${index}`, category: `期末复习单元 ${index}`, difficulty: "入门",
      description: "布局测试", inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
    })),
    select: { id: true },
  });
  try {
    await login(page, "student");
    await page.setViewportSize({ width: 320, height: 790 });
    await page.goto("/student/problems");
    const categories = page.getByRole("navigation", { name: "题目分类" });
    const last = categories.getByRole("link").last();
    const href = await last.getAttribute("href");
    expect(href).toBeTruthy();
    await page.goto(href!);
    await expect(last).toHaveAttribute("aria-current", "page");
    await expect(last).toBeInViewport({ ratio: 0.98 });
    await expect(page.locator("main h1").first()).toBeInViewport();
    await expect.poll(() => categories.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    await page.setViewportSize({ width: 720, height: 790 });
    await expect(last).toBeInViewport({ ratio: 0.98 });
  } finally {
    await db.problem.deleteMany({ where: { id: { in: rows.map(row => row.id) } } });
    await db.$disconnect();
  }
});

test("an admin cannot select or modify stale rows during category or search requests", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/problems");
  const row = page.getByRole("row").filter({ hasText: "E2E 加法题" });
  const checkbox = row.getByRole("checkbox");
  const all = page.getByRole("checkbox", { name: "全选当前页" });
  for (const mode of ["category", "search"]) {
    await checkbox.check();
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/admin/problems?**", async route => {
      await gate;
      await route.continue();
    }, { times: 1 });
    try {
      if (mode === "category") {
        await page.getByRole("button", { name: "E2E", exact: true }).click();
      } else {
        const search = page.getByRole("searchbox", { name: "题名 / 题号" });
        await search.fill("加法题");
        await search.press("Enter");
      }
      await expect(page.getByRole("status").filter({ hasText: "正在更新题目列表" })).toBeVisible({ timeout: 3000 });
      await expect(checkbox).toBeDisabled({ timeout: 2000 });
      await expect(all).toBeDisabled();
      await expect(row.getByRole("button", { name: "编辑", exact: true })).toBeDisabled();
      await expect(row.getByRole("button", { name: "下架", exact: true })).toBeDisabled();
      await expect(page.getByRole("button", { name: "批量下架" })).toBeDisabled();
    } finally {
      release();
    }
    await expect(checkbox).toBeEnabled();
    await expect(checkbox).not.toBeChecked();
  }
  await checkbox.check();
  await checkbox.uncheck();
  await expect(checkbox).not.toBeChecked();
});

test("announcement content scrolls inside the phone and the confirmation stays reachable", async ({ page }) => {
  await login(page, "teacher");
  await page.route("**/api/announcements/pending", route => route.fulfill({ json: {
    announcement: { id: 1, title: "周末练习安排", body: "练习内容与时间说明。\n".repeat(100), publishedAt: new Date().toISOString() },
    unreadCount: 1, blockedByExam: false,
  } }));
  await page.setViewportSize({ width: 320, height: 580 });
  await page.goto("/teacher");
  const sheet = page.getByRole("dialog", { name: "周末练习安排" });
  await expect(sheet).toBeInViewport({ ratio: 0.98 });
  const confirm = sheet.getByRole("button", { name: "我知道了" });
  await expect(confirm).toBeInViewport();
  await capture(page, "dialog-mobile");
  await page.setViewportSize({ width: 640, height: 320 });
  await expect(confirm).toBeInViewport({ ratio: 0.98 });
  const content = sheet.locator(".dialog-scroll");
  await expect(content.getByRole("heading")).toBeInViewport();
  expect(await content.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await capture(page, "dialog-horizontal");
  await content.focus();
  await page.keyboard.press("End");
  await expect.poll(() => content.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(confirm).toBeInViewport({ ratio: 0.98 });
});
