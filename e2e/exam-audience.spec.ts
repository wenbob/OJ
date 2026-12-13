import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const password = "exam-audience-e2e";
const prefix = "e2e-roster-";
const title = "定向考试 · 错题复测";
let problemId: number;

test.beforeAll(async () => {
  const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const passwordHash = await hash(password, 10);
    await db.user.createMany({
      data: ["teacher", "member", "extra", "outsider"].map((suffix) => ({
        username: prefix + suffix, role: suffix === "teacher" ? "teacher" : "student", passwordHash,
      })),
    });
    const problem = await db.problem.create({ data: {
      title: "定向考试编程题", description: "加法",
      inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
      difficulty: "基础", category: "定向考试",
      testCases: { create: { input: "1 2", output: "3" } },
    } });
    problemId = problem.id;
  } finally {
    await db.$disconnect();
  }
});

async function login(page: Page, suffix: string) {
  await page.context().setExtraHTTPHeaders({ origin: "http://127.0.0.1:3100" });
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("用户名").fill(prefix + suffix);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("a teacher selects two students and only the roster can see or enter the exam", async ({ page }) => {
  await login(page, "teacher");
  await page.goto("/teacher/exams/new");
  await page.getByLabel("考试名称").fill(title);
  await page.getByRole("radio", { name: "指定学生" }).check();
  const students = page.getByRole("group", { name: "考试范围" });
  await expect(students.getByText("请至少选择一名学生")).toBeVisible();
  for (const suffix of ["member", "extra"]) {
    await students.getByLabel("搜索学生用户名").fill(prefix + suffix);
    await students.getByRole("checkbox", { name: prefix + suffix }).check();
  }
  await expect(students).toContainText("已选 2 人");
  await page.getByRole("button", { name: "创建考试" }).click();
  await expect(page).toHaveURL(/\/teacher\/exams\/\d+\/edit$/);
  const id = Number(page.url().split("/").at(-2));
  await expect(students.getByRole("radio", { name: "指定学生" })).toBeChecked();
  await expect(students).toContainText("已选 2 人");
  const added = await page.request.post(`/api/admin/exams/${id}/problems`, { data: { problemId } });
  expect(added.status()).toBe(201);
  await page.goto("/teacher/exams");
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toContainText("指定 2 人");
  const publishing = page.waitForRequest((request) =>
    new URL(request.url()).pathname === `/api/admin/exams/${id}/publish` && request.method() === "POST",
  );
  await row.getByRole("button", { name: "发布", exact: true }).click();
  const expected = new URL((await publishing).url()).searchParams;
  expect(expected.get("problemCount")).toBe("1");
  expect(expected.get("audienceCount")).toBe("2");
  await expect(row.getByRole("button", { name: "取消发布" })).toBeVisible();
  await row.getByRole("link", { name: "编辑" }).click();
  await expect(students.getByRole("radio", { name: "全部学生" })).toBeDisabled();

  await login(page, "outsider");
  await page.goto("/student/exams");
  await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
  expect((await page.request.post(`/api/exams/${id}/start`)).status()).toBe(404);
  await page.goto(`/student/exams/${id}`);
  await expect(page.getByText(title)).toHaveCount(0);

  await login(page, "member");
  await page.goto("/student/exams");
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.goto(`/student/exams/${id}`);
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await expect(page.getByText(prefix + "extra")).toHaveCount(0);
});

test("exam editor discards obsolete search results, hidden picks and the previous question type", async ({ page }) => {
  await login(page, "teacher");
  const created = await page.request.post("/api/admin/exams", { data: {
    title: "定向考试 · 切换选题条件", durationMin: 30, examType: "programming",
  } });
  expect(created.status()).toBe(201);
  const { exam } = await created.json();
  await page.goto(`/teacher/exams/${exam.id}/edit`);
  let releaseSlow!: () => void;
  const holdSlow = new Promise<void>((resolve) => { releaseSlow = resolve; });
  await page.route("**/api/admin/problems/search?*", async (route) => {
    const category = new URL(route.request().url()).searchParams.get("category") || "初始分类";
    if (category === "慢分类") await holdSlow;
    await route.fulfill({ json: {
      categories: ["慢分类", "快分类"],
      problems: [{
        id: category === "快分类" ? problemId : 999999,
        title: category + "的练习", category, problemType: "programming", difficulty: "基础",
      }],
    } });
  });
  const search = page.getByRole("button", { name: "搜索", exact: true });
  await search.click();
  const oldResult = page.getByRole("checkbox", { name: /初始分类的练习/ });
  await oldResult.check();
  await page.getByLabel("搜索题目名称").fill("练习");
  await expect(oldResult).toHaveCount(0);
  await search.click();
  await expect(oldResult).not.toBeChecked();
  await oldResult.check();
  const slow = page.waitForRequest((request) => new URL(request.url()).searchParams.get("category") === "慢分类");
  await page.getByRole("button", { name: "慢分类" }).click();
  await slow;
  await expect(oldResult).toHaveCount(0);
  await page.getByRole("button", { name: "快分类" }).click();
  const fastResult = page.getByRole("checkbox", { name: /快分类的练习/ });
  await expect(fastResult).toBeVisible();
  releaseSlow();
  await expect(page.getByText("已选择 0 道题")).toBeVisible();
  await fastResult.check();
  await expect(page.getByText("已选择 1 道题")).toBeVisible();
  const type = page.getByLabel("考试类型");
  await type.selectOption("objective");
  await expect(page.getByText(/请先保存考试/)).toBeVisible();
  await expect(search).toBeHidden();
  await type.selectOption("programming");
  await expect(fastResult).toHaveCount(0);
  await expect(search).toBeEnabled();

  let finishSave!: () => void;
  const saving = new Promise<void>((resolve) => { finishSave = resolve; });
  await page.route(`**/api/admin/exams/${exam.id}`, async (route) => {
    await saving;
    await route.fulfill({ status: 409, json: { error: "请重新核对考试范围" } });
  });
  await page.getByRole("button", { name: "保存考试" }).click();
  await expect(page.getByLabel("考试名称")).toBeDisabled();
  await expect(page.getByRole("radio", { name: "指定学生" })).toBeDisabled();
  await expect(search).toBeDisabled();
  finishSave();
  await expect(page.getByText("请重新核对考试范围")).toBeVisible();
  await expect(search).toBeEnabled();
  await expect(page.getByLabel("考试名称")).toBeEnabled();
});
