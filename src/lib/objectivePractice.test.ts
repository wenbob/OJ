import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { judgeObjectiveSubmission, type ObjectiveItem } from "./objectiveProblem";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "oj-practice-"));
  const file = path.join(dir, "isolated.db");
  const sql = readFileSync(path.resolve("prisma/init.sql"), "utf8");
  function initialize() {
    const db = new DatabaseSync(file);
    try { db.exec(sql); } finally { db.close(); }
  }
  return { dir, file, initialize, url: `file:${file.replaceAll("\\", "/")}` };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasources: { db: { url: fixture.url } } }) };
});
import { prisma } from "./prisma";
import { readArchive } from "./learningArchive";
import { createSessionToken, type Role } from "./auth";
import { objectivePracticeApi } from "./objectivePracticeApi";
import { gradePractice, previewOrPublishPractice } from "./objectivePractice";

const roles: Role[] = ["student", "student", "teacher", "teacher", "admin", "student"];
const teacher = { id: 3, username: "u3", role: "teacher" } as const;
const items: ObjectiveItem[] = [
  { kind: "choice", stem: "2 + 3 是几？", options: [{ label: "A", text: "5" }, { label: "B", text: "4" }], answer: "A", score: 2 },
  { kind: "judge", stem: "2 == 3", options: [{ label: "A", text: "正确" }, { label: "B", text: "错误" }], answer: "B", score: 3 },
];
const draft = {
  action: "preview", studentId: 1, studentIds: [1, 2], mode: "review", title: "错题复习",
  items: [
    { submissionId: 11, caseIndex: 1 },
    { submissionId: 12, caseIndex: 1 },
    { submissionId: 0, caseIndex: 2, problemId: 10 },
  ],
};
function request(user: number, key: "staff" | "student", query: string | number, body?: unknown, foreign = false) {
  const req = new NextRequest(`http://oj.local/api/practice${typeof query === "string" ? query : "/" + query}`, {
    method: body ? "POST" : "GET",
    headers: {
      ...(user ? { cookie: `oj_session=${createSessionToken({ id: user, username: `u${user}`, role: roles[user - 1], sessionVersion: 0 })}` } : {}),
      origin: foreign ? "http://another.local" : "http://oj.local",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return objectivePracticeApi(req, key, typeof query === "string" ? undefined : query);
}

beforeEach(async () => {
  fixture.initialize();
  await prisma.user.createMany({ data: roles.map((role, i) => ({ id: i + 1, role, username: `u${i + 1}`, passwordHash: "fixture" })) });
  for (const id of [10, 20]) {
    const values = id === 10 ? items : [items[1], items[0]];
    await prisma.problem.create({
      data: {
        id, title: `套卷${id}`, description: "题组", problemType: "objective", objectiveItems: JSON.stringify(values),
        inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "", difficulty: "基础", category: "一级",
      },
    });
    const examId = id === 20 ? 1 : null;
    if (examId) {
      await prisma.exam.create({ data: { id: 1, title: "已结束", examType: "objective", status: "ended" } });
      await prisma.examProblem.create({
        data: { examId, problemId: id, snapshotProblemType: "objective", snapshotObjectiveItems: JSON.stringify(values) },
      });
    }
    const result = judgeObjectiveSubmission({ items: values, answerText: id === 10 ? "B\n" : "A\nA" });
    await prisma.submission.create({ data: {
      userId: 1, language: "Objective", id: id === 10 ? 11 : 12, problemId: id, examId,
      submissionType: examId ? "exam" : "practice", code: "local", status: result.status, passedCount: result.passedCount,
      totalCount: result.totalCount, caseResults: { create: result.caseResults },
    } });
  }
});

afterEach(async () => {
  await prisma.$disconnect();
  const { unlinkSync } = await import("node:fs");
  unlinkSync(fixture.file);
});

async function createPractice() {
  const { preview } = await (await request(3, "staff", "", draft)).json();
  const response = await request(3, "staff", "", {
    ...draft, action: "publish", revision: preview.revision, requestId: "publish-practice-0001",
  });
  expect(await response.json()).toEqual({ id: 1 });
}

afterAll(async () => {
  const { rmSync } = await import("node:fs");
  rmSync(fixture.dir, { recursive: true, force: true });
});

it("checks account, same-origin, role, recipients, historical ownership and version before publication", async () => {
  expect((await request(0, "staff", "", draft)).status).toBe(401);
  expect((await request(1, "staff", "", draft)).status).toBe(403);
  expect((await request(3, "staff", "", draft, true)).status).toBe(403);
  expect((await request(3, "staff", "", { ...draft, studentIds: [1, 4] })).status).toBe(409);
  expect((await request(3, "staff", "", { ...draft, studentId: 2 })).status).toBe(409);
  expect((await request(3, "staff", "", { ...draft, dueAt: "2020-01-01T00:00:00Z" })).status).toBe(400);
  expect((await request(3, "staff", "", { ...draft, dueAt: "2099-02-30T11:00+08:00" })).status).toBe(400);
  expect((await request(3, "staff", "", { ...draft, dueAt: "2099-03-01T11:00+08:00" })).status).toBe(200);
  const response = await request(3, "staff", "", draft);
  expect(response.status).toBe(200);
  const { preview } = await response.json();
  expect(preview).toMatchObject({ duplicateCount: 1, totalScore: 5 });
  expect(preview.items).toHaveLength(2);
  expect(preview.items[0]).not.toHaveProperty("answer");
  expect((await (await request(1, "student", "")).json()).total).toBe(0);
  const publish = { ...draft, revision: preview.revision, action: "publish", requestId: "publish-practice-0001" };
  expect((await request(4, "staff", "", publish)).status).toBe(409);
  expect((await request(3, "staff", "", { ...publish, title: "修改" })).status).toBe(409);
  const results = await Promise.all([previewOrPublishPractice(teacher, publish), previewOrPublishPractice(teacher, publish)]);
  expect(results).toEqual([{ id: 1 }, { id: 1 }]);
  expect((await request(3, "staff", "", { ...publish, note: "冲突" })).status).toBe(409);
  expect((await request(3, "student", 1)).status).toBe(403);
  expect((await request(6, "student", 1)).status).toBe(404);
  expect((await request(4, "staff", "?id=1")).status).toBe(404);
  expect((await request(5, "staff", "?id=1")).status).toBe(200);
  expect((await (await request(3, "staff", "?studentId=2")).json()).total).toBe(1);
});

it("isolates a student's attempts, allows correction, freezes complete results and never writes official progress", async () => {
  await createPractice();
  const response = await request(1, "student", 1);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  const value = await response.json();
  expect(value.items).toHaveLength(2);
  expect(JSON.stringify(value)).not.toMatch(/"answer"|sourceSubmissionId|expectedOutput|username|fingerprint/);
  const submitted = { requestId: "attempt-practice-0001", answers: ["B", "B"], attemptCount: 0, score: 100, correct: [true, true] };
  expect((await request(6, "student", 1, submitted)).status).toBe(404);
  expect((await request(2, "student", 1, { ...submitted, studentId: 1 })).status).toBe(409);
  expect((await request(1, "student", 1, submitted, true)).status).toBe(403);
  expect((await request(1, "student", 1, { ...submitted, answers: ["A", "D"] })).status).toBe(400);
  const one = await Promise.all([gradePractice(1, 1, submitted), gradePractice(1, 1, submitted)]);
  expect(one[0]).toEqual(one[1]);
  expect(one[0]).toMatchObject({ correct: [false, true], score: 3 });
  expect((await request(1, "student", 1, { ...submitted, answers: ["A", "A"] })).status).toBe(409);
  expect((await request(1, "student", 1, { ...submitted, attemptCount: 1 })).status).toBe(409);
  const next = { ...submitted, requestId: "attempt-practice-0002", answers: ["A", "B"] };
  expect((await request(1, "student", 1, next)).status).toBe(409);
  expect((await request(1, "student", 1, { ...next, attemptCount: 1 })).status).toBe(200);
  expect((await request(1, "student", 1, { ...next, attemptCount: 2, requestId: "attempt-practice-0003" })).status).toBe(409);
  const detail = await (await request(1, "student", 1)).json();
  expect(detail).toMatchObject({ attemptCount: 2, correctCount: 2, score: 5 });
  expect(detail.attempts.map((r: { score: number }) => r.score)).toEqual([5, 3]);
  expect(detail.completedAt).toBeTruthy();
  const report = await (await request(3, "staff", "?id=1")).json();
  expect(report.students).toMatchObject([{ id: 2, latest: null }, { id: 1, latest: { answers: ["A", "B"] } }]);
  const followup = { ...draft, items: [{ submissionId: 0, caseIndex: 1, problemId: 10, practiceId: 1, position: 1 }] };
  expect((await request(3, "staff", "", followup)).status).toBe(200);
  expect((await request(3, "staff", "", { ...followup, studentId: 2 })).status).toBe(409);
  expect((await (await request(2, "student", 1)).json()).attempts).toHaveLength(0);
  expect(await prisma.submission.count()).toBe(2);
  expect(await prisma.examRecord.count()).toBe(0);
  expect(await prisma.pointReward.count()).toBe(0);
  const archive = await readArchive(1, new URLSearchParams("source=review"), prisma);
  expect(archive.total).toBe(2);
  expect(archive.rows.find(row => row.problemId === 10)).toMatchObject({
    item: 1, kind: "choice", source: "review", attempts: 3, errors: 2, passed: true, firstWrong: true,
    usable: true, submissionId: 0, practiceId: 1, position: 1,
  });
  expect(archive.rows.find(row => row.problemId === 20)).toMatchObject({
    item: 1, kind: "judge", attempts: 3, errors: 1, passed: true, position: 2,
  });
  expect(JSON.stringify(archive)).not.toMatch(/"answer"|expectedOutput|snapshotObjectiveItem/);
});

it("rejects unsafe historical and stale selections before writing any recipients", async () => {
  const { preview } = await (await request(3, "staff", "", draft)).json();
  const changed = [{ ...items[0], score: 8 }, items[1]];
  await prisma.problem.update({ where: { id: 10 }, data: { objectiveItems: JSON.stringify(changed) } });
  const stale = { ...draft, revision: preview.revision, action: "publish", requestId: "publish-practice-0003" };
  expect((await request(3, "staff", "", stale)).status).toBe(409);
  expect((await request(3, "staff", "", { ...draft, items: [{ submissionId: 11, caseIndex: 1, problemId: 20 }] })).status).toBe(409);
  expect((await request(3, "staff", "", { ...draft, items: [{ submissionId: 0, caseIndex: 3, problemId: 10 }] })).status).toBe(409);
  await prisma.examProblem.updateMany({ data: { snapshotObjectiveItems: JSON.stringify(items) } });
  expect((await request(3, "staff", "", draft)).status).toBe(409);
  await prisma.examProblem.updateMany({ data: { snapshotObjectiveItems: null } });
  expect((await request(3, "staff", "", draft)).status).toBe(409);
  await prisma.submissionCaseResult.updateMany({ where: { submissionId: 11 }, data: { input: "旧答题格式" } });
  expect((await request(3, "staff", "", { ...draft, items: [draft.items[0]] })).status).toBe(409);
  const conflict = [{ ...items[0], answer: "B" }];
  await prisma.problem.update({ where: { id: 20 }, data: { objectiveItems: JSON.stringify(conflict) } });
  const current = [10, 20].map(problemId => ({ submissionId: 0, caseIndex: 1, problemId }));
  expect((await request(3, "staff", "", { ...draft, items: current })).status).toBe(409);
  expect((await (await request(1, "student", "")).json()).total).toBe(0);
  expect((await (await request(2, "student", "")).json()).total).toBe(0);
});

it("checks current deadlines, exam lock, archived sources and changed content, and preserves single-shot quiz snapshots", async () => {
  await createPractice();
  const quiz = { ...draft, mode: "quiz", dueAt: new Date(Date.now() + 3600000).toISOString() };
  const { preview } = await (await request(3, "staff", "", quiz)).json();
  const body = { ...quiz, action: "publish", requestId: "publish-practice-0002", revision: preview.revision };
  expect((await request(3, "staff", "", body)).status).toBe(200);
  const attempt = { requestId: "single-quiz-try-0001", attemptCount: 0, answers: ["A", "A"] };
  const exam = await prisma.exam.create({ data: { title: "进行中", durationMin: 60, status: "published" } });
  await prisma.examRecord.create({ data: { examId: exam.id, userId: 2, status: "in_progress" } });
  expect((await request(2, "student", 2)).status).toBe(403);
  expect((await request(2, "student", 2, attempt)).status).toBe(403);
  await prisma.examRecord.updateMany({ data: { status: "submitted" } });
  const changed = [{ ...items[0], answer: "B" }, items[1]];
  await prisma.problem.update({ where: { id: 10 }, data: { objectiveItems: JSON.stringify(changed) } });
  expect((await request(3, "staff", "", draft)).status).toBe(409);
  expect((await (await request(2, "student", 2, attempt)).json()).score).toBe(2);
  expect((await request(2, "student", 2, { ...attempt, requestId: "single-quiz-try-0002", attemptCount: 1 })).status).toBe(409);
  await prisma.problem.update({ where: { id: 10 }, data: { archivedAt: new Date() } });
  expect((await request(1, "student", 2, attempt)).status).toBe(409);
  expect((await (await request(1, "student", "")).json()).tasks[0].paused).toBe(true);
  expect((await (await request(1, "student", 2)).json()).items).toHaveLength(0);
  expect((await (await request(2, "student", 2)).json()).attempts).toHaveLength(1);
  await prisma.$executeRaw`UPDATE ObjectivePractice SET dueAt=${new Date(0)} WHERE id=1`;
  expect((await request(2, "student", 1, attempt)).status).toBe(409);
});
