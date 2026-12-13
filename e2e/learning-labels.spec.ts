import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

let objectiveId: number;
let studentId: number;

test.beforeAll(async () => {
  const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const student = await db.user.create({
      data: { role: "student", username: "e2e-labels-student", passwordHash: await hash("e2e-labels-student", 10) },
    });
    studentId = student.id;
    const base = {
      description: "关于循环枚举", inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
      difficulty: "基础", category: "一级真题",
    };
    const problem = await db.problem.create({ data: { ...base, title: "阶段回顾练习" } });
    await db.submission.create({ data: {
      userId: studentId, problemId: problem.id, language: "C++", code: "int main() {}", status: "Wrong Answer",
      createdAt: new Date("2026-01-31T16:00:00Z"),
    } });
    const options = [{ label: "A", text: "正确" }, { label: "B", text: "错误" }];
    const objective = await db.problem.create({ data: {
      ...base, title: "逐题知识点核对", problemType: "objective",
      objectiveItems: JSON.stringify([
        { kind: "choice", stem: "数组下标", options, answer: "A", score: 5 },
        { kind: "judge", stem: "整除的条件", options, answer: "B", score: 5 },
      ]),
    } });
    objectiveId = objective.id;
  } finally {
    await db.$disconnect();
  }
});

async function login(page: Page, role: "admin" | "teacher") {
  await page.context().setExtraHTTPHeaders({ origin: "http://127.0.0.1:3100" });
  await page.goto("/login");
  await page.getByLabel("用户名").fill("e2e-" + role);
  await page.getByLabel("密码").fill("e2e-" + role + "-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("an admin can override and batch-review suggested labels for individual objective items", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/problem-labels?type=items&q=" + objectiveId);
  const first = "#" + objectiveId + " 第 1 小题";
  const second = "#" + objectiveId + " 第 2 小题";
  await expect(page.getByLabel(first + " 知识点")).toHaveValue("数组");
  await page.getByLabel(first + " 知识点").fill("下标边界，数组");
  await page.getByLabel(second + " 级别").selectOption("2");
  await page.getByRole("button", { name: "审核并保存（2）" }).click();
  await expect(page.getByLabel(first + " 知识点")).toHaveCount(0);
  await page.getByRole("navigation", { name: "审核进度" }).getByRole("link", { name: "已审核" }).click();
  await expect(page.getByLabel(first + " 知识点")).toHaveValue("下标边界，数组");
  await expect(page.getByLabel(second + " 级别")).toHaveValue("2");
});

test("a teacher can confirm a Beijing-day suggestion, correct it, and remove the stage without losing evidence", async ({ page }) => {
  await login(page, "teacher");
  await page.goto("/teacher/learning/" + studentId + "?view=archive");
  const stages = page.locator("section[aria-label='学习阶段']");
  await stages.getByRole("button", { name: /阶段记录/ }).click();
  await stages.getByRole("button", { name: "核对建议" }).click();
  await expect(stages.getByLabel("学习级别")).toHaveValue("1");
  await expect(stages.getByLabel("开始日")).toHaveValue("2026-02-01");
  await expect(stages.getByLabel(/结束日/)).toHaveValue("2026-02-01");
  await stages.getByRole("button", { name: "确认保存" }).click();
  await expect(stages.getByText("2026-02-01 至 2026-02-01")).toBeVisible();
  await stages.getByRole("button", { name: "编辑" }).click();
  await stages.getByLabel("学习级别").selectOption("2");
  await stages.getByRole("button", { name: "确认保存" }).click();
  await expect(stages.getByText("二级", { exact: true })).toBeVisible();
  await stages.getByRole("button", { name: "编辑" }).click();
  await stages.getByRole("button", { name: "移除阶段" }).click();
  await stages.getByRole("button", { name: "确认移除" }).click();
  await expect(stages.getByRole("button", { name: "核对建议" })).toBeVisible();
  await expect(stages.getByText("1 个练习日未标注")).toBeVisible();
});
