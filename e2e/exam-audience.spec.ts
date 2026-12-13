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
  await row.getByRole("button", { name: "发布", exact: true }).click();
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
