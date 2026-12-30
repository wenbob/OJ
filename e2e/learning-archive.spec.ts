import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const prefix = "e2e-learning-archive-";
const password = "archive-fixture-only";
const title = "一级循环判断复测";
const className = "共性循环检索测试";
async function makeRecords() {
  const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const passwordHash = await hash(password, 10);
    const [student, peer] = await Promise.all(
      ["student", "peer", "teacher"].map((name) =>
        db.user.create({
          data: { username: prefix + name, role: name === "teacher" ? "teacher" : "student", passwordHash },
        }),
      ),
    );
    const problem = await db.problem.create({
      data: {
        title,
        description: "循环判断",
        category: className,
        difficulty: "基础",
        inputDescription: "",
        outputDescription: "",
        sampleInput: "",
        sampleOutput: "",
        testCases: { create: { input: "hidden-input", output: "hidden-output" } },
      },
    });
    for (const [i, userId] of [student.id, student.id, student.id, peer.id].entries()) {
      const pass = i === 0 || i === 2;
      await db.submission.create({
        data: {
          problemId: problem.id,
          userId,
          language: "C++",
          status: pass ? "Accepted" : "Wrong Answer",
          code: pass ? "for(int i=0;i<n;i++) {}" : "for(int i=0;i<=n;i++) {}",
          totalCount: 1,
          passedCount: pass ? 1 : 0,
        },
      });
    }
    return student.id;
  } finally {
    await db.$disconnect();
  }
}
async function login(page: Page, role: string) {
  await page.context().setExtraHTTPHeaders({ origin: "http://127.0.0.1:3100" });
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("用户名").fill(prefix + role);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("复发后已改正的题能查到、对照、标注、复测，教师备注只在后台可见", async ({ page }) => {
  const id = await makeRecords();
  await login(page, "teacher");
  await page.goto("/teacher/learning?window=all");
  const directorySearch = page.getByRole("searchbox", { name: "搜索学生", exact: true });
  await directorySearch.fill(prefix + "student");
  const directory = page.getByRole("region", { name: "学生目录" });
  await expect(directory.getByRole("link")).toHaveCount(1);
  await expect(directory.locator('button[aria-current="location"]')).toHaveCount(1);
  await directory.getByRole("link").click();
  await expect(page.getByRole("heading", { name: prefix + "student 的学情" })).toHaveCount(1);
  await page.getByRole("link", { name: /返回学情看板/ }).click();
  await expect(directorySearch).toHaveValue(prefix + "student");
  await page.getByRole("button", { name: "按薄弱点选学生" }).click();
  await page.getByLabel(/知识点或分类（最多/).selectOption(className);
  await page.getByRole("button", { name: /选择本组/ }).click();
  await page.getByRole("link", { name: "为 2 人组题" }).click();
  await expect(page.getByText(title, { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /返回学情看板/ })).toHaveAttribute("href", "/teacher/learning?window=all");
  await page.getByRole("link", { name: /返回学情看板/ }).click();
  await expect(page.getByRole("link", { name: "为 2 人组题" })).toBeVisible();
  await expect(directorySearch).toHaveValue(prefix + "student");
  await page.getByRole("link", { name: "近 7 天" }).click();
  await expect(directorySearch).toHaveValue("");
  await expect(page.getByRole("button", { name: "按薄弱点选学生" })).toBeVisible();
  await page.goto(`/teacher/learning/${id}?view=archive`);
  const search = page.getByRole("searchbox", { name: "搜索做题档案" });
  await search.fill("未提交的搜索词");
  await page.getByRole("button", { name: "清空筛选" }).click();
  await expect(search).toHaveValue("");
  await page.getByLabel("错误经历").selectOption("relapse");
  await page.getByLabel("当前状态").selectOption("fixed");
  const applied = page.getByRole("group", { name: "已应用的档案筛选条件" });
  await applied.getByRole("button", { name: /错误经历 · 通过后又错/ }).click();
  await expect(page.getByLabel("错误经历")).toHaveValue("");
  await expect(page.getByLabel("当前状态")).toHaveValue("fixed");
  await page.getByLabel("错误经历").selectOption("relapse");
  await expect(page.getByText("最近已纠正")).toBeVisible();
  await page.getByRole("button", { name: "查看作答轨迹" }).click();
  await expect(page.getByText("待核实的线索")).toBeVisible();
  await expect(page.getByText(/核对循环首尾值/)).toBeVisible();
  await page.getByText("标注错因").click();
  await page.getByRole("combobox", { name: "错因", exact: true }).selectOption("循环边界");
  await page.getByLabel("补充说明").fill("仅教师查看的记录");
  await page.getByRole("button", { name: "保存错因" }).click();
  await expect(page.getByText(/教师确认 · 循环边界/)).toBeVisible();
  for (const width of [320, 768, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      .toBe(true);
  }
  if (process.env.OJ_ARCHIVE_CAPTURE) await page.screenshot({ path: "tmp/qa-archive.png", fullPage: true });
  await page.getByText("日期、错因与重复次数", { exact: true }).click();
  const reason = page.getByLabel(/教师确认的错因/);
  await reason.selectOption("循环边界");
  await page.getByRole("button", { name: "查看作答轨迹" }).click();
  await page.getByText("标注错因").click();
  await page.getByRole("combobox", { name: "错因", exact: true }).selectOption("审题");
  await page.getByRole("button", { name: "保存错因" }).click();
  await expect(page.getByText("没有匹配的作答")).toBeVisible();
  await expect(page.getByLabel("选择 " + title)).toHaveCount(0);
  await reason.selectOption("");
  await page.getByLabel("选择 " + title).check();
  await page.getByText("个性化训练", { exact: true }).click();
  await expect(page.getByText(/手选题库/)).toBeVisible();
  if (process.env.OJ_ARCHIVE_CAPTURE) await page.screenshot({ path: "tmp/qa-training.png" });
  await page.getByRole("button", { name: "编程考试" }).click();
  await page.getByRole("button", { name: "预览考试范围" }).click();
  await page.getByRole("button", { name: "确认生成定向考试草稿" }).click();
  await expect(page).toHaveURL(/\/teacher\/exams\/\d+\/edit/);
  await expect(page.getByRole("radio", { name: "指定学生" })).toBeChecked();
  await login(page, "student");
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/student/learning");
  await page.getByRole("button", { name: "查看作答轨迹" }).click();
  await page.getByText("写下反思").click();
  await expect(page.getByText("仅教师查看的记录")).toHaveCount(0);
  await page.getByRole("combobox", { name: "错因", exact: true }).selectOption("审题");
  await page.getByRole("button", { name: "保存错因" }).click();
  await expect(page.getByText(/学生反思 · 审题/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await login(page, "teacher");
  await page.goto(`/teacher/learning/${id}?view=diagnose`);
  await page
    .getByRole("article")
    .filter({ hasText: "通过后再错" })
    .getByRole("button", { name: "查看记录" })
    .click();
  await page.getByLabel("选择 " + title).check();
  await page.getByText("个性化训练", { exact: true }).click();
  await expect(page.getByText(/手选题库/)).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    .toBe(true);
  await page.getByLabel("专项标题").fill("单题循环专项");
  await page.getByRole("button", { name: "预览编程专项" }).click();
  await page.getByRole("button", { name: "确认下发编程专项" }).click();
  await expect(page.getByRole("region", { name: "专项与考试跟踪" })).toContainText("单题循环专项");
});
