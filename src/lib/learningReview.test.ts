import { PrismaClient } from "@prisma/client";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getStudentLearningReview, getStudentLearningReviewSummary } from "./learningReview";

const dir = mkdtempSync(join(tmpdir(), "oj-review-"));
const file = join(dir, "fixture.db");
const init = new DatabaseSync(file);
try {
  init.exec(readFileSync("prisma/init.sql", "utf8"));
} finally {
  init.close();
}
const db = new PrismaClient({ datasources: { db: { url: "file:" + file.replaceAll("\\", "/") } } });
const when = new Date("2026-12-01T00:00:00Z");
const read = (filter: Parameters<typeof getStudentLearningReview>[1] = {}, userId = 1) =>
  getStudentLearningReview(userId, filter, db);

beforeAll(async () => {
  await db.user.createMany({
    data: [1, 2, 3, 4, 5].map((id) => ({ id, username: "review" + id, role: "student", passwordHash: "fixture" })),
  });
  await db.problem.createMany({
    data: Array.from({ length: 8 }, (_, i) => ({
      id: i + 1,
      title: "题目" + (i + 1),
      problemType: i === 2 || i === 5 ? "objective" : "programming",
      category: i === 4 ? " 字符串 " : i === 6 ? " " : "循环",
      difficulty: "入门", description: "", inputDescription: "", outputDescription: "",
      sampleInput: "", sampleOutput: "", archivedAt: i === 7 ? when : null,
    })),
  });
  await db.exam.create({ data: { id: 1, title: "公开考试" } });
  await db.exam.create({
    data: { id: 2, title: "仅限第二位学生", audience: { create: { members: { create: { studentId: 2 } } } } },
  });
  const attempts: [number, number, string, number?][] = [
    [1, 1, "Wrong Answer"], [1, 1, "Accepted"], [1, 1, "Wrong Answer", 1],
    [1, 2, "Accepted"], [1, 3, "Wrong Answer", 1],
    [1, 4, "Compile Error"], [1, 4, "Wrong Answer"],
    [1, 5, "Wrong Answer"], [1, 5, "Accepted"],
    [1, 6, "Accepted"], [1, 6, "Wrong Answer"],
    [1, 7, "Wrong Answer"], [1, 8, "Wrong Answer"], [1, 8, "Accepted"],
    [1, 4, "Accepted", 2], [1, 1, "Accepted", 2],
    [2, 1, "Accepted"], [2, 1, "Runtime Error", 2],
    [4, 1, "Wrong Answer"], [4, 1, "Accepted"], [4, 1, "Wrong Answer"], [4, 1, "Accepted"],
  ];
  await db.submission.createMany({
    data: attempts.map(([userId, problemId, status, examId], i) => ({
      id: i + 1, userId, problemId, status, examId, createdAt: when,
      submissionType: examId ? "exam" : "practice",
      code: "private", language: problemId === 3 || problemId === 6 ? "Objective" : "C++17",
    })),
  });
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

it("keeps never-passed, recently failed and corrected problems disjoint while preserving historical credit", async () => {
  const { summary, entries } = await read();
  expect(summary).toMatchObject({
    attemptedProblemCount: 7, acceptedProblemCount: 4, mistakeProblemCount: 6,
    pendingProblemCount: 3, revisitProblemCount: 2, conqueredProblemCount: 1,
    totalFailedAttemptCount: 8,
  });
  expect(entries.map((e) => [e.problemId, e.status])).toEqual([
    [7, "pending"], [4, "pending"], [3, "pending"], [6, "revisit"], [1, "revisit"], [5, "conquered"],
  ]);
  expect(entries.find((e) => e.problemId === 4)).toMatchObject({
    attemptCount: 2, failedAttemptCount: 2, latestStatus: "Wrong Answer", firstAcceptedAt: null,
  });
  expect(entries.find((e) => e.problemId === 5)).toMatchObject({
    firstAcceptedAt: when, latestStatus: "Accepted", category: "字符串",
  });
  expect(entries.find((e) => e.problemId === 7)?.category).toBe("未分类");
  expect((await read({ status: "revisit" }, 4)).entries).toHaveLength(0);
  expect((await read({ status: "conquered" }, 4)).entries[0]).toMatchObject({ problemId: 1, attemptCount: 4 });
});

it("uses the last visible submission by time then id, only resuming daily practice", async () => {
  const { entries } = await read();
  expect(entries.find((e) => e.problemId === 1)).toMatchObject({
    attemptCount: 3, firstAcceptedAt: when, latestSubmissionId: 3, latestSubmittedAt: when,
    latestSubmissionType: "exam", latestStatus: "Wrong Answer", resumeSubmissionId: 2,
  });
  expect(entries.find((e) => e.problemId === 3)?.resumeSubmissionId).toBeNull();
  expect(entries.some((e) => "code" in e || "caseResults" in e)).toBe(false);
  expect((await read({}, 2)).entries).toMatchObject([{ problemId: 1, latestSubmissionId: 18, status: "revisit" }]);
});

it("separates identical labels by type and counts first-try passes in the attempted denominator", async () => {
  const { weakCategories } = await read();
  const sameLabel = weakCategories.filter((c) => c.category === "循环");
  expect(sameLabel).toHaveLength(2);
  expect(sameLabel.find((c) => c.problemType === "programming")).toMatchObject({
    attemptedProblemCount: 3, acceptedProblemCount: 2, passRatePercent: 67,
    pendingProblemCount: 1, revisitProblemCount: 1, totalFailedAttemptCount: 4,
  });
  expect(sameLabel.find((c) => c.problemType === "objective")).toMatchObject({
    attemptedProblemCount: 2, acceptedProblemCount: 1, passRatePercent: 50,
    pendingProblemCount: 1, revisitProblemCount: 1,
  });
});

it("applies status, type and category together before counting and clamping the page", async () => {
  const filter = { status: "revisit", category: "循环", pageSize: 1 } as const;
  const page = await read({ ...filter, page: 200 });
  expect(page.pagination).toEqual({ total: 2, page: 2, pageSize: 1, totalPages: 2 });
  expect(page.entries.map((row) => row.problemId)).toEqual([1]);
  expect((await read(filter)).entries.map((row) => row.problemId)).toEqual([6]);
  const objective = await read({ ...filter, problemType: "objective" });
  expect(objective.entries.map((row) => row.problemId)).toEqual([6]);
  expect(objective.pagination.total).toBe(1);
  expect(objective.summary).toEqual(page.summary);
  expect((await read({ category: "不存在的分类" })).pagination.total).toBe(0);
  expect((await read({ status: "pending", category: "循环", problemType: "programming" })).entries)
    .toMatchObject([{ problemId: 4 }]);
});

it("home matches the review counts and resumes the latest eligible daily problem without code", async () => {
  for (const userId of [1, 2, 3, 4]) {
    const { pendingProblemCount, revisitProblemCount } = (await read({}, userId)).summary;
    expect(await getStudentLearningReviewSummary(userId, db)).toEqual({
      pendingProblemCount, revisitProblemCount,
      resume: userId === 1 ? { problemId: 7, submissionId: 12, title: "题目7" } : null,
    });
  }
  const empty = await read({}, 3);
  expect(empty.entries).toHaveLength(0);
  expect(empty.weakCategories).toHaveLength(0);
  expect(empty.summary).toMatchObject({ attemptedProblemCount: 0, mistakeProblemCount: 0, totalFailedAttemptCount: 0 });
  expect(empty.pagination).toEqual({ page: 1, pageSize: 20, total: 0, totalPages: 1 });
});

it("never resumes an assignment or an exam and removes a corrected daily problem", async () => {
  const userId = 5;
  const assignment = await db.learningAssignment.create({ data: { studentId: userId, title: "专项" } });
  const submit = (problemId: number, status: string, context: { learningAssignmentId?: number; examId?: number } = {}) =>
    db.submission.create({ data: {
      userId, problemId, status, createdAt: when, code: "private", language: "C++17",
      submissionType: context.examId ? "exam" : "practice", ...context,
    } });
  await submit(1, "Accepted");
  const last = await submit(1, "Wrong Answer");
  await submit(2, "Wrong Answer", { learningAssignmentId: assignment.id });
  await submit(4, "Wrong Answer", { examId: 1 });
  await submit(8, "Wrong Answer");
  expect((await getStudentLearningReviewSummary(userId, db)).resume)
    .toEqual({ problemId: 1, submissionId: last.id, title: "题目1" });
  await submit(1, "Accepted");
  expect((await getStudentLearningReviewSummary(userId, db)).resume).toBeNull();
});
