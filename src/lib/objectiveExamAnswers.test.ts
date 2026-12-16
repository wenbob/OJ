import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "oj-objective-exam-"));
  const file = path.join(dir, "test.db");
  const db = new DatabaseSync(file);
  db.exec(readFileSync(path.resolve("prisma/init.sql"), "utf8"));
  db.close();
  return { dir, url: `file:${file.replaceAll("\\", "/")}` };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasources: { db: { url: fixture.url } } }) };
});

import { prisma } from "@/lib/prisma";
import { createSessionToken, SESSION_COOKIE, type CurrentUser } from "@/lib/auth";
import { settleStudentExamsForLoginAndRotateSession } from "@/lib/examScoring";
import { endExam } from "@/lib/examLifecycle";
import { POST as save } from "@/app/api/exams/[id]/answers/route";
import { POST as submit } from "@/app/api/exams/[id]/submit/route";
import { POST as resume } from "@/app/api/admin/exams/[id]/records/[recordId]/resume/route";
import { POST as expire } from "@/app/api/exams/[id]/expire/route";

let sequence = 0;
let student: CurrentUser;
let examId: number;
let first: number;
let second: number;
let startedAt: Date;

async function createUser(role: CurrentUser["role"]) {
  const username = `objective-${role}-${++sequence}`;
  const { id } = await prisma.user.create({ data: { role, username, passwordHash: "fixture" } });
  return { role, username, id };
}

function item(answer: string, score: number) {
  return {
    kind: "choice", stem: "选择一个答案", answer, score,
    options: [{ label: "A", text: "甲" }, { label: "B", text: "乙" }],
  };
}

async function group(title: string, order: number, items: ReturnType<typeof item>[]) {
  // The question bank has changed since publication. Only the snapshot is valid.
  const { id: problemId } = await prisma.problem.create({ data: {
    title, problemType: "objective", objectiveItems: JSON.stringify([item("B", 99)]),
    description: "fixture", inputDescription: "", outputDescription: "",
    sampleInput: "", sampleOutput: "", difficulty: "basic", category: "test",
  } });
  const score = items.reduce((sum, question) => sum + question.score, 0);
  return {
    problemId, order, score, snapshotTitle: title, snapshotScore: score, snapshotAt: new Date(),
    snapshotProblemType: "objective", snapshotObjectiveItems: JSON.stringify(items),
  };
}

beforeEach(async () => {
  student = await createUser("student");
  const groups = [
    await group("第一组", 1, [item("A", 2), item("B", 3), item("B", 5)]),
    await group("第二组", 2, [item("A", 7)]),
  ];
  first = groups[0].problemId;
  second = groups[1].problemId;
  startedAt = new Date();
  const exam = await prisma.exam.create({ data: {
    title: "多组考试", status: "published", examType: "objective", durationMin: 60,
    problems: { create: groups }, records: { create: { userId: student.id, startedAt } },
  } });
  examId = exam.id;
});
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => {
  await prisma.$disconnect();
  const { rmSync } = await import("node:fs");
  rmSync(fixture.dir, { recursive: true, force: true });
});

type Answer = { problemId: number; code: string };
const a = (code = "A\nB\nB") => ({ problemId: first, code });
const b = (code = "A") => ({ problemId: second, code });
function post(route: typeof save | typeof submit | typeof expire, answers?: Answer[], user = student, origin = "http://oj.local", attempt?: string) {
  const path = route === save ? "answers" : route === expire ? "expire"
    : answers ? "submit?trigger=objective-complete" : "submit?trigger=pagehide";
  const token = createSessionToken({ ...user, sessionVersion: 0 });
  const request = new NextRequest(`http://oj.local/api/exams/${examId}/${path}`, {
    method: "POST",
    headers: { origin, cookie: `${SESSION_COOKIE}=${token}`, "content-type": "application/json" },
    body: answers ? JSON.stringify({ answers, attempt }) : undefined,
  });
  return route(request, { params: Promise.resolve({ id: String(examId) }) });
}

const record = () => prisma.examRecord.findUniqueOrThrow({
  where: { examId_userId: { examId, userId: student.id } },
});
const submissions = () => prisma.submission.findMany({
  where: { examId }, orderBy: { problemId: "asc" },
  include: { caseResults: { orderBy: { caseIndex: "asc" } } },
});

describe("formal objective exam group answers", () => {
  it("merges autosaves and the last edit, uses snapshot scores, and preserves blank lines", async () => {
    const saved = await post(save, [a("A\n\nB"), b("B")]);
    expect(saved.ok).toBe(true);
    expect(await saved.text()).not.toMatch(/expectedOutput|caseResults|passedCount|objectiveItems|snapshotObjectiveItems/);
    expect(await submissions()).toEqual([]);
    expect(await record()).toMatchObject({ status: "in_progress", totalScore: null });
    const response = await post(submit, [b()]);
    expect(response.ok).toBe(true);
    expect(await response.text()).not.toMatch(/expectedOutput|snapshotObjectiveItems/);
    expect(await record()).toMatchObject({ status: "submitted", totalScore: 14 });
    expect(await submissions()).toMatchObject([
      {
        problemId: first, userId: student.id, submissionType: "exam", language: "Objective",
        code: "A\n\nB", passedCount: 2, totalCount: 3,
        caseResults: [{ status: "Accepted" }, { status: "Wrong Answer" }, { status: "Accepted" }],
      },
      { problemId: second, userId: student.id, status: "Accepted", code: "A", passedCount: 1 },
    ]);
    expect(await prisma.rewardDraw.count({ where: { userId: student.id } })).toBe(0);
  });

  it("requires same origin, a student session and an active record inside the exam audience", async () => {
    expect((await post(save, [a()], student, "http://other.local")).status).toBe(403);
    expect((await post(save, [a()], await createUser("teacher"))).status).toBe(403);
    const other = await createUser("student");
    expect((await post(save, [a()], other)).ok).toBe(false);
    await prisma.examAudience.create({ data: { examId, restricted: true, members: { create: { studentId: other.id } } } });
    expect((await post(save, [a()])).ok).toBe(false);
    expect((await post(submit, [a()])).ok).toBe(false);
    expect(await record()).toMatchObject({ status: "in_progress" });
    expect(await submissions()).toEqual([]);
  });

  it("keeps simultaneous students' saves separate even for the same paper and group", async () => {
    const other = await createUser("student");
    await prisma.examRecord.create({ data: { examId, userId: other.id, startedAt } });
    expect((await post(save, [b()])).ok).toBe(true);
    expect((await post(save, [b("B")], other)).ok).toBe(true);
    expect((await post(submit, undefined, other)).ok).toBe(true);
    expect(await submissions()).toMatchObject([{ userId: other.id, code: "B" }]);
    expect(await record()).toMatchObject({ status: "in_progress" });
    expect((await post(submit)).ok).toBe(true);
    expect(await record()).toMatchObject({ status: "submitted", totalScore: 7 });
    expect(await submissions()).toHaveLength(2);
  });

  it("rejects stale tabs when the shared browser switches accounts", async () => {
    const other = await createUser("student");
    await prisma.examRecord.create({ data: { examId, userId: other.id, startedAt } });
    const attempt = (await record()).id + ":0";
    expect((await post(save, [a()], other, "http://oj.local", attempt)).status).toBe(409);
    expect((await post(submit, [], other, "http://oj.local", attempt)).status).toBe(409);
    expect(await prisma.examRecord.count({ where: { examId, status: "in_progress" } })).toBe(2);
    expect(await submissions()).toHaveLength(0);
  });

  it("rejects duplicate groups and groups outside this paper without changing a prior save", async () => {
    const unrelated = await group("不在本场", 3, [item("B", 1)]);
    expect((await post(save, [a()])).ok).toBe(true);
    expect((await post(save, [a("B"), a("B")])).ok).toBe(false);
    expect((await post(submit, [a("B"), { problemId: unrelated.problemId, code: "B" }])).ok).toBe(false);
    expect(await record()).toMatchObject({ status: "in_progress" });
    expect(await submissions()).toEqual([]);
    expect((await post(submit)).ok).toBe(true);
    expect(await record()).toMatchObject({ totalScore: 10 });
    expect(await submissions()).toMatchObject([{ problemId: first, code: a().code }]);
  });

  it("does not turn cleared or unanswered groups into formal submissions on exit", async () => {
    expect((await post(save, [a(), b()])).ok).toBe(true);
    expect((await post(save, [a("")])).ok).toBe(true);
    expect((await post(submit)).ok).toBe(true);
    expect(await submissions()).toMatchObject([{ problemId: second }]);
    expect(await record()).toMatchObject({ status: "submitted", totalScore: 7 });
  });

  it("finalizes a repeated request only once and closes the save endpoint", async () => {
    const responses = await Promise.all([post(submit, [a(), b()]), post(submit, [a(), b()])]);
    expect(responses.every(response => response.ok)).toBe(true);
    expect((await post(submit, [a("B")])).ok).toBe(true);
    expect((await post(save, [b("B")])).ok).toBe(false);
    expect(await record()).toMatchObject({ status: "submitted", totalScore: 17 });
    expect(await submissions()).toMatchObject([{ problemId: first }, { problemId: second }]);
  });

  it.each(["expire", "submit"])("counts only on-time saves at the exact deadline via %s", async (action) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const end = startedAt.getTime() + 60 * 60_000;
    vi.setSystemTime(end - 1);
    expect((await post(save, [a()])).ok).toBe(true);
    vi.setSystemTime(end);
    expect((await post(save, [a("B"), b()])).ok).toBe(false);
    const result = action === "expire" ? await post(expire) : await post(submit, [a("B"), b()]);
    expect(result.ok).toBe(true);
    expect(await record()).toMatchObject({ status: "expired", totalScore: 10 });
    const rows = await submissions();
    expect(rows).toMatchObject([{ problemId: first, code: a().code }]);
    expect(rows[0].createdAt.getTime()).toBeLessThan(end);
  });

  it("settles the saved groups before rotating the student login session", async () => {
    expect((await post(save, [a(), b()])).ok).toBe(true);
    const next = await settleStudentExamsForLoginAndRotateSession(student.id);
    expect(next.sessionVersion).toBe(1);
    expect(await record()).toMatchObject({ status: "submitted", totalScore: 17 });
    expect(await submissions()).toHaveLength(2);
    expect((await post(save, [b()], student)).status).toBe(401);
  });

  it("retains earlier scored groups on a staff resume, without replaying cleared buffers", async () => {
    const admin = await createUser("admin");
    expect((await post(save, [a()])).ok).toBe(true);
    expect((await post(submit)).ok).toBe(true);
    const closed = await record();
    expect(closed.totalScore).toBe(10);
    expect(await prisma.objectiveExamAnswer.count({ where: { examRecordId: closed.id } })).toBe(0);
    const token = createSessionToken({ ...admin, sessionVersion: 0 });
    const request = new NextRequest("http://oj.local/api/admin/exams/" + examId + "/records/" + closed.id + "/resume", {
      method: "POST", headers: { origin: "http://oj.local", cookie: SESSION_COOKIE + "=" + token },
      body: JSON.stringify({ reason: "误交卷后继续作答" }),
    });
    expect((await resume(request, { params: Promise.resolve({ id: String(examId), recordId: String(closed.id) }) })).ok).toBe(true);
    expect((await post(submit, [a()], student, "http://oj.local", closed.id + ":0")).status).toBe(409);
    expect(await record()).toMatchObject({ startedAt: closed.startedAt, totalScore: null, status: "in_progress" });
    expect((await post(submit, [b()])).ok).toBe(true);
    expect(await record()).toMatchObject({ totalScore: 17 });
    expect(await submissions()).toHaveLength(2);
  });

  it("still accepts legacy empty JSON submissions and rejects malformed groups", async () => {
    const token = createSessionToken({ ...student, sessionVersion: 0 });
    const handIn = (body: unknown) => submit(new NextRequest("http://oj.local/api/exams/" + examId + "/submit", {
      method: "POST", headers: { origin: "http://oj.local", cookie: SESSION_COOKIE + "=" + token },
      body: JSON.stringify(body),
    }), { params: Promise.resolve({ id: String(examId) }) });
    expect((await post(save, [b()])).ok).toBe(true);
    expect((await handIn({ answers: "A" })).status).toBe(400);
    expect((await handIn({})).ok).toBe(true);
    expect((await handIn({})).ok).toBe(true);
    expect(await record()).toMatchObject({ status: "submitted", totalScore: 7 });
    expect(await submissions()).toHaveLength(1);
  });

  it("rejects oversized answers and programming papers, without closing them", async () => {
    expect((await post(save, [a("A".repeat(16385))])).status).toBe(413);
    expect((await post(submit, [a("A".repeat(16385))])).status).toBe(413);
    await prisma.exam.update({ where: { id: examId }, data: { examType: "programming" } });
    expect((await post(save, [a()])).ok).toBe(false);
    expect((await post(submit, [a()])).ok).toBe(false);
    expect(await record()).toMatchObject({ status: "in_progress" });
    expect(await submissions()).toEqual([]);
  });

  it("uses the same settlement when staff ends the paper", async () => {
    const admin = await createUser("admin");
    expect((await post(save, [b()])).ok).toBe(true);
    await endExam({ ...admin, role: "admin" }, examId);
    expect(await record()).toMatchObject({ status: "expired", totalScore: 7 });
    expect(await submissions()).toMatchObject([{ problemId: second, code: "A" }]);
  });

  it("rolls back submissions and preserves the previous save when the score update fails", async () => {
    expect((await post(save, [a()])).ok).toBe(true);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER fail_exam_score BEFORE UPDATE OF totalScore ON ExamRecord
      BEGIN SELECT RAISE(ABORT, 'test rollback'); END;`);
    try {
      await expect(post(submit, [a("B"), b()]).then(response => response.ok, () => false)).resolves.toBe(false);
      expect(await record()).toMatchObject({ status: "in_progress", totalScore: null });
      expect(await submissions()).toEqual([]);
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER fail_exam_score");
    }
    expect((await post(submit, [b()])).ok).toBe(true);
    expect(await record()).toMatchObject({ status: "submitted", totalScore: 17 });
    expect(await submissions()).toHaveLength(2);
  });
});
