import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "oj-exam-audience-"));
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

import { createSessionToken, type CurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { POST as create } from "@/app/api/admin/exams/route";
import { GET as staffDetail, PUT as update } from "@/app/api/admin/exams/[id]/route";
import { GET as candidates } from "@/app/api/admin/exams/candidates/route";
import { POST as publish } from "@/app/api/admin/exams/[id]/publish/route";
import { POST as makeDraft } from "@/app/api/admin/learning/exam-drafts/route";
import { GET as list } from "@/app/api/exams/route";
import { GET as detail } from "@/app/api/exams/[id]/route";
import { POST as start } from "@/app/api/exams/[id]/start/route";
import { GET as take } from "@/app/api/exams/[id]/take/route";
import { POST as submitExam } from "@/app/api/exams/[id]/submit/route";
import { POST as expire } from "@/app/api/exams/[id]/expire/route";
import { POST as run } from "@/app/api/problems/[id]/run/route";
import { POST as submitProblem } from "@/app/api/problems/[id]/submit/route";

let sequence = 0;
let teacher: CurrentUser;
let other: CurrentUser;
let admin: CurrentUser;
let student: CurrentUser;
let second: CurrentUser;
let outsider: CurrentUser;
let programming: number;
let objective: number;

const base = { title: "错题复测", durationMin: 30, examType: "programming" };
const examContext = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const all = { mode: "all", studentIds: [] };
function request(user: CurrentUser, method = "POST", body?: unknown, query = "") {
  return new NextRequest(`http://oj.local/api/exams${query}`, {
    method,
    headers: {
      origin: "http://oj.local",
      "content-type": "application/json",
      cookie: `oj_session=${createSessionToken({ ...user, sessionVersion: 0 })}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(async () => {
  sequence++;
  const account = async (role: CurrentUser["role"], name: string) => {
    const username = `${sequence}-${name}`;
    const { id } = await prisma.user.create({ data: { role, username, passwordHash: "fixture" } });
    return { id, username, role };
  };
  teacher = await account("teacher", "teacher");
  other = await account("teacher", "other");
  admin = await account("admin", "admin");
  student = await account("student", "member");
  second = await account("student", "second");
  outsider = await account("student", "outsider");
  const problem = {
    title: "练习", description: "测试", category: "一级", difficulty: "basic",
    inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
  };
  programming = (await prisma.problem.create({
    data: { ...problem, testCases: { create: { input: "hidden", output: "result" } } },
  })).id;
  objective = (await prisma.problem.create({
    data: {
      ...problem, problemType: "objective",
      objectiveItems: JSON.stringify([3, 7].map((score) => ({
        score, kind: "judge", stem: "判断", answer: "A",
        options: [{ label: "A", text: "对" }, { label: "B", text: "错" }],
      }))),
    },
  })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
  const { rmSync } = await import("node:fs");
  rmSync(fixture.dir, { recursive: true, force: true });
});

async function createDraft(options = {}) {
  const response = await makeDraft(request(teacher, "POST", {
    ...base, studentIds: [student.id], problemIds: [programming], ...options,
  }));
  expect(response.status).toBe(201);
  const data = await response.json();
  expect(data).toEqual({ id: expect.any(Number) });
  return data.id as number;
}

async function visibleIds(user: CurrentUser) {
  const response = await list(request(user, "GET"));
  expect(response.status).toBe(200);
  return (await response.json()).exams.map((exam: { id: number }) => exam.id);
}

describe("directed exams with real SQLite and session checks", () => {
  it("keeps the roster private, honors ownership, and enforces membership everywhere", async () => {
    const id = await createDraft({ studentIds: [student.id, second.id] });
    const ctx = examContext(id);
    expect(await visibleIds(student)).not.toContain(id);
    expect((await staffDetail(request(other, "GET"), ctx)).status).toBe(404);
    expect((await publish(request(other), ctx)).status).toBe(404);
    expect((await update(request(other, "PUT", { ...base, audience: all }), ctx)).status).toBe(404);
    const draft = await (await staffDetail(request(admin, "GET"), ctx)).json();
    expect(draft.exam).toMatchObject({
      createdById: teacher.id, status: "draft", aiEnabled: false,
      audience: { restricted: true, revision: 1, members: [{ student: { id: student.id } }, { student: { id: second.id } }] },
      problems: [{ problemId: programming, score: 100, order: 1 }],
    });
    expect((await publish(request(teacher), ctx)).status).toBe(200);
    expect(await visibleIds(student)).toContain(id);
    expect(await visibleIds(second)).toContain(id);
    expect(await visibleIds(outsider)).not.toContain(id);
    for (const route of [detail, take]) {
      expect((await route(request(outsider, "GET"), ctx)).status).toBe(404);
    }
    for (const route of [start, submitExam, expire]) {
      expect((await route(request(outsider), ctx)).status).toBe(404);
    }
    for (const route of [run, submitProblem]) {
      const req = request(outsider, "POST", { examId: id, code: "int main(){}", mode: "custom" });
      expect((await route(req, examContext(programming))).status).toBe(404);
    }
    expect(await prisma.examRecord.count({ where: { examId: id } })).toBe(0);
    expect((await start(request(student), ctx)).status).toBe(201);
    const paper = await take(request(student, "GET"), ctx);
    expect(paper.status).toBe(200);
    expect(await paper.text()).not.toMatch(/audience|members|hidden|passwordHash/);
    expect((await update(request(teacher, "PUT", { ...base, status: "published", audience: all }), ctx)).status).toBe(409);
    expect((await submitExam(request(student), ctx)).status).toBe(200);
  });

  it("uses whole objective groups and their scores, while keeping answer keys private", async () => {
    const id = await createDraft({ examType: "objective", problemIds: [objective] });
    const ctx = examContext(id);
    expect((await update(request(teacher, "PUT", {
      ...base, examType: "objective", status: "published",
    }), ctx)).status).toBe(200);
    expect(await prisma.examProblem.findFirst({ where: { examId: id } })).toMatchObject({
      score: 10, snapshotScore: 10, snapshotProblemType: "objective",
    });
    expect((await start(request(student), ctx)).status).toBe(201);
    const paper = await take(request(student, "GET"), ctx);
    expect(paper.status).toBe(200);
    expect(await paper.text()).not.toContain('"answer"');
    const score = await submitProblem(request(student, "POST", { examId: id, code: "A\nB" }), examContext(objective));
    expect(score.status).toBe(200);
    expect((await submitExam(request(student), ctx)).status).toBe(200);
    expect(await prisma.examRecord.findFirst({ where: { examId: id } })).toMatchObject({ totalScore: 3 });
  });

  it("never opens an empty restricted audience after account deletion or a role change", async () => {
    const id = await createDraft();
    const ctx = examContext(id);
    await prisma.user.update({ where: { id: student.id }, data: { role: "teacher" } });
    expect((await publish(request(teacher), ctx)).status).toBe(400);
    await prisma.user.delete({ where: { id: student.id } });
    expect((await publish(request(teacher), ctx)).status).toBe(400);
    expect((await update(request(admin, "PUT", { ...base, status: "published" }), ctx)).status).toBe(400);
    expect(await prisma.examAudience.findUnique({ where: { examId: id } })).toMatchObject({ restricted: true });
    const replace = { mode: "selected", studentIds: [second.id], revision: 1 };
    expect((await update(request(admin, "PUT", { ...base, audience: replace }), ctx)).status).toBe(200);
    expect((await update(request(teacher, "PUT", { ...base, audience: { ...all, revision: 1 } }), ctx)).status).toBe(409);
    expect((await publish(request(teacher, "POST", undefined, "?audienceRevision=1"), ctx)).status).toBe(409);
    expect((await publish(request(teacher), ctx)).status).toBe(200);
    await prisma.user.delete({ where: { id: second.id } });
    expect(await visibleIds(outsider)).not.toContain(id);
    expect((await start(request(outsider), ctx)).status).toBe(404);
  });

  it("supports ordinary creation, explicit public drafts, and legacy exams", async () => {
    const restricted = { mode: "selected", studentIds: [student.id] };
    const response = await create(request(admin, "POST", { ...base, audience: restricted }));
    expect(response.status).toBe(201);
    const { exam } = await response.json();
    expect(exam.createdById).toBe(admin.id);
    const ctx = examContext(exam.id);
    const broaden = { ...base, audience: { ...all, revision: 1 } };
    expect((await update(request(admin, "PUT", broaden), ctx)).status).toBe(200);
    expect(await prisma.examAudienceMember.count({ where: { examId: exam.id } })).toBe(0);
    const legacy = await prisma.exam.create({ data: { ...base, status: "published" } });
    await prisma.exam.update({ where: { id: exam.id }, data: { status: "published" } });
    expect(await visibleIds(outsider)).toEqual(expect.arrayContaining([exam.id, legacy.id]));
    expect((await detail(request(outsider, "GET"), examContext(legacy.id))).status).toBe(200);
  });

  it("rejects invalid lists, unauthorized writers, mixed and unavailable questions with no partial drafts", async () => {
    const input = { ...base, studentIds: [student.id], problemIds: [programming] };
    const total = await prisma.exam.count();
    expect((await makeDraft(request(student, "POST", input))).status).toBe(403);
    for (const studentIds of [[], [0], ["2"], [student.id, student.id], [student.id, other.id]]) {
      expect((await makeDraft(request(teacher, "POST", { ...input, studentIds }))).status).toBe(400);
      const audience = { mode: "selected", studentIds };
      expect((await create(request(teacher, "POST", { ...base, audience }))).status).toBe(400);
    }
    for (const problemIds of [[], [programming, programming], [programming, objective]]) {
      expect((await makeDraft(request(teacher, "POST", { ...input, problemIds }))).status).toBe(400);
    }
    await prisma.problem.update({ where: { id: programming }, data: { archivedAt: new Date() } });
    expect((await makeDraft(request(teacher, "POST", input))).status).toBe(400);
    expect(await prisma.exam.count()).toBe(total);
    expect((await candidates(request(student, "GET"))).status).toBe(403);
    const result = await candidates(request(teacher, "GET", undefined, `?q=${sequence}-`));
    expect(await result.json()).toEqual({
      hasMore: false,
      students: [student, outsider, second].map(({ id, username }) => ({ id, username })),
    });
  });
});
