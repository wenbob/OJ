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
import { gradePractice, pendingPracticeSummary, previewOrPublishPractice } from "./objectivePractice";
import { getStudentTasks } from "./studentTasks";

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

const individual = {
  action: "preview", studentId: 1, studentIds: [1, 2], mode: "quiz", title: "分层巩固",
  individual: [
    { studentId: 2, items: [{ submissionId: 0, problemId: 10, caseIndex: 2 }] },
    { studentId: 1, items: draft.items },
  ],
};

it("previews individual quizzes in request order, isolates recipients and replays a single atomic publication", async () => {
  const response = await request(3, "staff", "", individual);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  const result = await response.json();
  expect(result.previews).toMatchObject([
    { students: [{ id: 2, username: "u2" }], totalScore: 3, duplicateCount: 0, items: [{ itemNumber: 2 }] },
    { students: [{ id: 1, username: "u1" }], totalScore: 5, duplicateCount: 1, items: [{ itemNumber: 1 }, { itemNumber: 1 }] },
  ]);
  expect(JSON.stringify(result)).not.toMatch(/"answer"|expectedOutput|sourceSubmissionId|fingerprint|snapshotObjectiveItem/);
  expect(await prisma.objectivePractice.count()).toBe(0);
  const body = { ...individual, action: "publish", revision: result.revision, requestId: "individual-quiz-001" };
  for (const modification of [
    { title: "改标题" }, { studentId: 2 }, { individual: [...individual.individual].reverse() },
    { revision: result.previews[0].revision },
  ]) expect((await request(3, "staff", "", { ...body, ...modification })).status).toBe(409);
  expect((await request(4, "staff", "", body)).status).toBe(409);
  expect(await prisma.objectivePractice.count()).toBe(0);

  const repeated = await Promise.all([previewOrPublishPractice(teacher, body), previewOrPublishPractice(teacher, body)]);
  expect(repeated).toEqual([{ ids: [1, 2] }, { ids: [1, 2] }]);
  expect((await request(3, "staff", "", { ...body, mode: "review" })).status).toBe(409);
  expect((await request(3, "staff", "", { ...draft, action: "publish", revision: result.revision, requestId: body.requestId })).status).toBe(409);
  expect(await prisma.objectivePractice.count()).toBe(2);
  expect(await prisma.objectivePracticeItem.count()).toBe(3);
  expect(await prisma.objectivePracticeRecipient.count()).toBe(2);
  expect((await request(1, "student", 1)).status).toBe(404);
  expect((await request(2, "student", 2)).status).toBe(404);
  expect((await (await request(2, "student", 1)).json()).items).toHaveLength(1);
  expect((await (await request(1, "student", 2)).json()).items).toHaveLength(2);
  expect((await request(4, "staff", "?id=1")).status).toBe(404);
  await prisma.problem.updateMany({ data: { archivedAt: new Date() } });
  expect(await (await request(3, "staff", "", body)).json()).toEqual({ ids: [1, 2] });
});

it("validates the complete individual roster, one source owner per assignment and every live version", async () => {
  const [second, first] = individual.individual;
  const body = { ...individual, mode: "review" };
  expect((await request(1, "staff", "", body)).status).toBe(403);
  expect((await request(3, "staff", "", body, true)).status).toBe(403);
  for (const change of [
    { items: draft.items }, { individual: [first, first] }, { individual: [first] },
    { studentIds: [1], individual: [first] }, { studentIds: [1, 6] },
    { individual: [first, { studentId: 2, items: [] }] },
    { individual: [first, { studentId: 2, items: Array(11).fill(second.items[0]) }] },
    { individual: [first, { studentId: 2, items: [{ submissionId: 0, caseIndex: 1 }] }] },
  ]) expect((await request(5, "staff", "", { ...body, ...change })).status).toBe(400);
  const foreign = await request(5, "staff", "", { ...body, individual: [first, { studentId: 2, items: first.items }] });
  expect(foreign.status).toBe(409);
  expect((await foreign.json()).error).toContain("u2");
  const { revision } = await (await request(5, "staff", "", body)).json();
  const publish = { ...body, action: "publish", revision, requestId: "individual-review-001" };
  await prisma.problem.update({ where: { id: 20 }, data: { archivedAt: new Date() } });
  const stale = await request(5, "staff", "", publish);
  expect(stale.status).toBe(409);
  expect((await stale.json()).error).toContain("u1");
  await prisma.problem.update({ where: { id: 20 }, data: { archivedAt: null } });
  await prisma.user.update({ where: { id: 1 }, data: { username: "edited" } });
  expect((await request(5, "staff", "", publish)).status).toBe(409);
  expect(await prisma.objectivePractice.count()).toBe(0);
  expect(await prisma.objectivePracticeRecipient.count()).toBe(0);
});

it("rolls back an earlier assignment when the last individual write fails, then accepts the same request", async () => {
  const body = { ...individual, mode: "review" };
  const { revision } = await (await request(3, "staff", "", body)).json();
  const publish = { ...body, action: "publish", revision, requestId: "individual-review-002" };
  await prisma.$executeRaw`CREATE TRIGGER fail_second_recipient BEFORE INSERT ON ObjectivePracticeRecipient
    WHEN NEW.studentId=1 BEGIN SELECT RAISE(ABORT,'simulate second write failure'); END`;
  await expect(previewOrPublishPractice(teacher, publish)).rejects.toThrow();
  expect(await prisma.objectivePractice.count()).toBe(0);
  expect(await prisma.objectivePracticeRecipient.count()).toBe(0);
  expect(await prisma.objectivePracticeItem.count()).toBe(0);
  await prisma.$executeRaw`DROP TRIGGER fail_second_recipient`;
  expect(await (await request(3, "staff", "", publish)).json()).toEqual({ ids: [1, 2] });
});

it("accepts 100 distinct ten-item plans in one bounded staff request", async () => {
  const studentIds = Array.from({ length: 100 }, (_, index) => index + 100);
  await prisma.user.createMany({ data: studentIds.map(id => ({
    id, role: "student", username: "class-" + id, passwordHash: "fixture",
  })) });
  const paper = Array.from({ length: 10 }, (_, index) => ({ ...items[0], stem: "题干 " + index }));
  await prisma.problem.update({ where: { id: 10 }, data: { objectiveItems: JSON.stringify(paper) } });
  const sources = paper.map((_, i) => ({ problemId: 10, caseIndex: i + 1, submissionId: 0, title: "本地不可信标题" }));
  const input = {
    ...individual, studentIds, studentId: studentIds[0], individual: studentIds.map(studentId => ({ studentId, items: sources })),
  };
  expect(Buffer.byteLength(JSON.stringify(input))).toBeGreaterThan(64 * 1024);
  const { previews, revision } = await (await request(3, "staff", "", input)).json();
  expect(previews).toHaveLength(100);
  expect(previews[99].items).toHaveLength(10);
  expect(previews[99].items[0].problemTitle).toBe("套卷10");
  const oversized = { ...input, note: "x".repeat(192 * 1024) };
  expect((await request(3, "staff", "", oversized)).status).toBe(413);
  const response = await request(3, "staff", "", { ...input, revision, action: "publish", requestId: "class-publication-001" });
  expect((await response.json()).ids).toHaveLength(100);
  expect(await prisma.objectivePracticeItem.count()).toBe(1000);
  expect(await prisma.objectivePracticeRecipient.count()).toBe(100);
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

it("combines pending work by deadline without duplicating programming reminders or leaking recipients", async () => {
  const now = Date.now();
  const assignment = (title: string, offset: number | null, completed = false, status = "active") =>
    prisma.learningAssignment.create({ data: {
      studentId: 1, title, status, dueAt: offset === null ? null : new Date(now + offset),
      problems: { create: { problemTitle: "编程", problemCategory: "循环", problemDifficulty: "基础",
        completedAt: completed ? new Date(now) : null } },
    } });
  await assignment("先到期", 120000);
  await assignment("后到期", 180000);
  await assignment("无期限", null);
  await assignment("已逾期", -60000);
  await assignment("已完成", 10000, true);
  await assignment("已归档", 5000, false, "archived");
  await createPractice();
  const quiz = { ...draft, studentIds: [1], mode: "quiz", title: "小测", dueAt: new Date(now + 60000).toISOString() };
  const { preview } = await previewOrPublishPractice(teacher, quiz);
  const { id } = await previewOrPublishPractice(teacher, {
    ...quiz, action: "publish", revision: preview!.revision, requestId: "tasks-quiz-publication",
  });
  const one = await getStudentTasks(1);
  expect(one.total).toBe(6);
  expect(one.next.map(row => row.title)).toEqual(["小测", "先到期", "错题复习"]);
  expect(one.next[1].pendingCount).toBe(4);
  expect(one.reminderItems.map(row => row.title)).toEqual(["先到期", "后到期", "已逾期", "无期限"]);
  expect(one.active[2].overdue).toBe(true);
  const list = await getStudentTasks(1, true);
  expect(list.next).toEqual(one.next);
  expect(list.completed.map(row => row.title)).toEqual(["已完成"]);
  expect(list.archived.map(row => row.title)).toEqual(["已归档"]);
  expect((await getStudentTasks(2)).next.map(row => row.title)).toEqual(["错题复习"]);
  expect((await getStudentTasks(6)).total).toBe(0);

  const attempt = { answers: ["B", "B"], attemptCount: 0, requestId: "tasks-first-attempt" };
  await gradePractice(1, id!, attempt);
  await gradePractice(1, 1, attempt);
  const after = await getStudentTasks(1);
  expect(after.total).toBe(5);
  expect(after.next[1]).toMatchObject({
    mode: "review", needsCorrection: true, completedCount: 1, correctionCount: 1, itemCount: 2,
  });
  expect(JSON.stringify(after.next)).not.toMatch(/"answer"|snapshotObjectiveItem|correctCount/);
  await gradePractice(1, 1, { answers: ["A", "B"], attemptCount: 1, requestId: "tasks-second-attempt" });
  expect((await getStudentTasks(1)).next.map(row => row.mode)).toEqual(["programming"]);
});

it("counts unpaged tasks, skips paused and closed items and hides objective work during a live exam", async () => {
  const deadline = new Date(Date.now() + 3600000);
  const make = (id: number, dueAt: Date | null, problemId = 10) => prisma.objectivePractice.create({ data: {
    id, title: `练习${id}`, dueAt, requestId: `pending-practice-${id}`, requestHash: "fixture",
    mode: "review", createdByName: "teacher", itemCount: 1, totalScore: 2,
    items: { create: { position: 1, problemId, problemTitle: "判断题", itemNumber: 1,
      fingerprint: "test", snapshotObjectiveItem: JSON.stringify(items[0]) } },
    recipients: { create: { studentId: 1 } },
  } });
  await make(1, deadline);
  for (let i = 2; i <= 22; i++) await make(i, null);
  await make(23, new Date(deadline.getTime() - 1000), 20);
  await make(24, new Date(0));
  await prisma.problem.update({ where: { id: 20 }, data: { archivedAt: new Date() } });
  const tasks = await getStudentTasks(1);
  expect(tasks.total).toBe(22);
  expect(tasks.next).toMatchObject([{ id: 1, pendingCount: 22, dueAt: deadline }]);
  expect(tasks.reminderItems).toHaveLength(0);
  expect(await pendingPracticeSummary(1, deadline)).toMatchObject([{ id: 22, pendingCount: 21 }]);
  const exam = await prisma.exam.create({ data: { title: "进行中", status: "published", durationMin: 60 } });
  await prisma.examRecord.create({ data: { examId: exam.id, userId: 1, status: "in_progress" } });
  expect(await getStudentTasks(1)).toMatchObject({ total: 0, next: [], examBlocked: true });
  await prisma.examRecord.updateMany({ data: { status: "submitted" } });
  expect(await getStudentTasks(1)).toMatchObject({ total: 22, examBlocked: false });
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
