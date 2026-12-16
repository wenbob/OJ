import { randomUUID } from "node:crypto";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

test("首页和专项练习按截止时间显示三类待办，订正及小测完成后移出，保留编程强提醒", async ({ page }) => {
  const url = `file:${path.resolve("prisma/e2e.db").replaceAll("\\", "/")}`;
  expect(url).toMatch(/\/prisma\/e2e\.db$/);
  const db = new PrismaClient({ datasources: { db: { url } } });
  const username = "todo-" + randomUUID().slice(0, 10);
  const password = "e2e-inbox-password";
  const item = {
    kind: "judge", stem: "2 > 3 成立", answer: "B", score: 2,
    options: [{ label: "A", text: "正确" }, { label: "B", text: "错误" }],
  };
  const reviewTitle = "订正任务" + "Review".repeat(12);
  const quizTitle = "即将截止的小测";
  try {
    const student = await db.user.create({
      data: { username, role: "student", passwordHash: await hash(password, 10) },
    });
    const source = await db.problem.create({ data: {
      title: username, description: "判断题", problemType: "objective", objectiveItems: JSON.stringify([item]),
      inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
      difficulty: "入门", category: "条件判断",
    } });
    const addPractice = (mode: "quiz" | "review", title: string, dueAt: Date | null) =>
      db.objectivePractice.create({ data: {
        mode, title, dueAt, createdByName: username, requestId: randomUUID(), requestHash: "e2e-inbox",
        itemCount: 1, totalScore: 2, recipients: { create: { studentId: student.id } },
        items: { create: {
          position: 1, problemId: source.id, problemTitle: source.title, itemNumber: 1,
          fingerprint: "e2e-inbox", snapshotObjectiveItem: JSON.stringify(item),
        } },
      } });
    const quiz = await addPractice("quiz", quizTitle, new Date(Date.now() + 3600000));
    const review = await addPractice("review", reviewTitle, null);
    await addPractice("quiz", "已截止的小测", new Date(0));

    await page.setViewportSize({ width: 320, height: 800 });
    const login = await page.request.post("/api/auth/login", {
      data: { username, password }, headers: { Origin: "http://127.0.0.1:3100" },
    });
    expect(login.status()).toBe(200);
    await page.goto("/student");
    const tasks = page.getByRole("region", { name: "学习待办" });
    const reminder = page.getByTestId("pending-assignment-reminder");
    const links = tasks.getByRole("link").filter({ hasText: /开始答题|去订正|继续练习|继续补做/ });
    const primary = tasks.getByTestId("student-primary-action");
    await expect(tasks.getByRole("heading", { name: "今日学习" })).toBeVisible();
    await expect(primary).toContainText(quizTitle);
    await expect(primary).toContainText("仅一次提交");
    await expect(tasks).toContainText("2 份待完成");
    await expect(tasks).not.toContainText("已截止的小测");
    await expect(links.nth(0)).toHaveAttribute("href", `/student/objective-practice/${quiz.id}`);
    await expect(links.nth(1)).toHaveAttribute("href", `/student/objective-practice/${review.id}`);
    await expect(reminder).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await links.nth(1).click();
    await page.getByRole("radio", { name: "第 1 题选项 A" }).check();
    const submit = page.getByRole("button", { name: "提交答案", exact: true });
    await submit.click();
    await expect(page.getByText("第 1 次 · 答对 0/1 · 0/2 分")).toBeVisible();

    const assignment = await db.learningAssignment.create({ data: {
      title: "两小时后截止的编程专项", studentId: student.id, dueAt: new Date(Date.now() + 7200000),
      problems: { create: { problemId: 101, problemTitle: "示例题", problemCategory: "循环", problemDifficulty: "入门" } },
    } });
    await page.goto("/student");
    await expect(reminder).toBeVisible();
    await expect(reminder).toContainText(assignment.title);
    await expect(reminder).not.toContainText(quizTitle);
    await reminder.getByRole("button", { name: "去完成专项练习" }).click();
    await expect(page).toHaveURL(/\/student\/assignments$/);
    await expect(tasks).toContainText("3 份待完成");
    await expect(links.nth(0)).toContainText(quizTitle);
    await expect(links.nth(1)).toHaveAttribute("href", `/student/assignments/${assignment.id}`);
    await expect(links.nth(2)).toContainText("待订正");
    await expect(tasks.getByRole("link", { name: /客观题复习与小测/ })).toHaveAttribute("href", "/student/objective-practice");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await links.nth(0).click();
    await page.getByRole("radio", { name: "第 1 题选项 A" }).check();
    await submit.click();
    await page.getByRole("button", { name: "确认交卷" }).click();
    await expect(page.getByText("第 1 次 · 答对 0/1 · 0/2 分")).toBeVisible();

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/student");
    await expect(tasks).toContainText("2 份待完成");
    await expect(tasks).not.toContainText(quizTitle);
    await expect(primary).toContainText(assignment.title);
    await expect(primary.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    await expect(tasks.getByRole("link", { name: /去订正/ })).toContainText("最近答对 0/1 题");
    await expect(reminder).toHaveCount(0);
    await tasks.getByRole("link", { name: /去订正/ }).click();
    await page.getByRole("button", { name: "订正最近一次作答" }).click();
    await page.getByRole("radio", { name: "第 1 题选项 B" }).check();
    await submit.click();
    await expect(page.getByText("第 2 次 · 答对 1/1 · 2/2 分")).toBeVisible();
    await page.goto("/student");
    await expect(tasks).toContainText("1 份待完成");
    await expect(links).toHaveCount(1);
    await expect(links.first()).toContainText(assignment.title);

    await db.learningAssignmentProblem.updateMany({
      where: { assignmentId: assignment.id }, data: { completedAt: new Date() },
    });
    await page.reload();
    await expect(tasks).toContainText("暂无待办");
    await expect(tasks).not.toContainText(assignment.title);
    await expect(primary).toHaveAttribute("href", "/student/problems");
  } finally {
    await db.objectivePractice.deleteMany({ where: { createdByName: username } });
    await db.user.deleteMany({ where: { username } });
    await db.problem.deleteMany({ where: { title: username } });
    await db.$disconnect();
  }
});
