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
import { judgeObjectiveSubmission, parseObjectiveItems } from "@/lib/objectiveProblem";
import { prisma } from "@/lib/prisma";
import { GET as staffList, POST as create } from "@/app/api/admin/exams/route";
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
  it("previews ten selected items from six ordered groups, then drafts the twelve actual exam items", async () => {
    const { id, createdAt, updatedAt, ...template } = await prisma.problem.findUniqueOrThrow({ where: { id: objective } });
    const problemIds = [id];
    for (let i = 1; i < 6; i++) {
      const row = await prisma.problem.create({ data: { ...template, title: "卷" + i, createdAt, updatedAt } });
      problemIds.unshift(row.id);
    }
    const selectedItems = [
      ...problemIds.map(problemId => ({ problemId, caseIndex: 1, submissionId: 0, position: 0, practiceId: null })),
      ...problemIds.slice(0, 4).map(problemId => ({ problemId, caseIndex: 2 })),
    ];
    const data = {
      ...base, examType: "objective", problemIds, studentIds: [second.id, student.id], selectedItems,
    };
    const count = await prisma.exam.count();
    const response = await makeDraft(request(teacher, "POST", { ...data, action: "preview" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const { preview } = await response.json();
    expect(preview).toEqual({
      revision: expect.stringMatching(/^[a-f0-9]{64}$/),
      totalItems: 12, totalScore: 60,
      students: [second, student].map(({ id, username }) => ({ id, username })),
      problems: problemIds.map(problemId => ({ problemId, title: expect.any(String), itemCount: 2, score: 10 })),
    });
    expect(await prisma.exam.count()).toBe(count);
    const createInput = { ...data, action: "create", revision: preview.revision };
    const reordered = [...selectedItems.slice(0, 6), ...selectedItems.slice(6).reverse()];
    for (const edit of [
      { selectedItems: reordered }, { selectedItems: selectedItems.slice(0, 6) },
      { studentIds: [student.id, second.id] }, { durationMin: 15 }, { title: "新考卷" },
    ]) {
      expect((await makeDraft(request(teacher, "POST", { ...createInput, ...edit }))).status).toBe(409);
    }
    expect((await makeDraft(request(other, "POST", createInput))).status).toBe(409);
    expect(await prisma.exam.count()).toBe(count);
    const result = await makeDraft(request(teacher, "POST", createInput));
    expect(result.status).toBe(201);
    const exam = await prisma.exam.findUniqueOrThrow({
      where: { id: (await result.json()).id }, include: { problems: { orderBy: { order: "asc" } } },
    });
    expect(exam.status).toBe("draft");
    expect(exam.problems.map(p => p.problemId)).toEqual(problemIds);
    expect(exam.problems.map(p => p.score)).toEqual(Array(6).fill(10));
  });

  it("checks the source student, original wording and current content of every group before drafting", async () => {
    const problem = await prisma.problem.findUniqueOrThrow({ where: { id: objective } });
    const items = parseObjectiveItems(problem.objectiveItems);
    const result = judgeObjectiveSubmission({ items, answerText: "B\nA" });
    const submission = await prisma.submission.create({ data: {
      userId: student.id, language: "Objective", problemId: objective, code: "B\nA", status: result.status,
      totalCount: result.totalCount, passedCount: result.passedCount, caseResults: { create: result.caseResults },
    } });
    const ref = { problemId: objective, caseIndex: 1, submissionId: submission.id };
    const input = {
      ...base, action: "preview", studentIds: [student.id], problemIds: [objective], examType: "objective", selectedItems: [ref],
    };
    const count = await prisma.exam.count();
    for (const selectedItems of [[], [ref, ref], [{ ...ref, caseIndex: 0 }], [{ ...ref, caseIndex: 3 }], [{ ...ref, problemId: programming }]]) {
      expect((await makeDraft(request(teacher, "POST", { ...input, selectedItems }))).status).toBe(400);
    }
    expect((await makeDraft(request(teacher, "POST", { ...input, action: undefined }))).status).toBe(400);
    expect((await makeDraft(request(teacher, "POST", { ...input, studentIds: [second.id] }))).status).toBe(409);
    const { preview } = await (await makeDraft(request(teacher, "POST", input))).json();
    const draft = { ...input, action: "create", revision: preview.revision };
    // An unselected sibling's answer is still part of a whole-group exam.
    items[1].answer = "B";
    await prisma.problem.update({ where: { id: objective }, data: {
      objectiveItems: JSON.stringify(items), updatedAt: problem.updatedAt,
    } });
    expect((await makeDraft(request(teacher, "POST", draft))).status).toBe(409);
    items[0].stem = "改动后的判断";
    await prisma.problem.update({ where: { id: objective }, data: { objectiveItems: JSON.stringify(items) } });
    expect((await makeDraft(request(teacher, "POST", input))).status).toBe(409);
    expect(await prisma.exam.count()).toBe(count);
  });

  it("previews programming scope without test data and rejects a removed recipient or retired problem", async () => {
    const input = { ...base, action: "preview", studentIds: [student.id], problemIds: [programming] };
    const response = await makeDraft(request(admin, "POST", input));
    expect(response.status).toBe(200);
    const { preview } = await response.json();
    expect(preview.problems).toEqual([{ problemId: programming, title: "练习", itemCount: 1, score: 100 }]);
    expect(JSON.stringify(preview)).not.toMatch(/hidden|result|passwordHash|objectiveItems/);
    const draft = { ...input, action: "create", revision: preview.revision };
    await prisma.user.update({ where: { id: student.id }, data: { role: "teacher" } });
    expect((await makeDraft(request(admin, "POST", draft))).status).toBe(409);
    await prisma.user.update({ where: { id: student.id }, data: { role: "student" } });
    await prisma.problem.update({ where: { id: programming }, data: { archivedAt: new Date() } });
    expect((await makeDraft(request(admin, "POST", draft))).status).toBe(409);
  });

  it("keeps the whole-group limit separate from practice item count and checks old practice positions", async () => {
    const row = await prisma.problem.findUniqueOrThrow({ where: { id: objective } });
    const original = parseObjectiveItems(row.objectiveItems)[0];
    const items = Array.from({ length: 101 }, (_, i) => ({ ...original, stem: "判断 " + i }));
    await prisma.problem.update({ where: { id: objective }, data: { objectiveItems: JSON.stringify(items) } });
    const practice = await prisma.objectivePractice.create({
      data: {
        title: "复习历史", mode: "review", createdByName: teacher.username, createdById: teacher.id,
        itemCount: 1, totalScore: original.score, requestId: "practice-" + objective, requestHash: "fixture",
        recipients: { create: { studentId: student.id, attemptCount: 1 } },
        items: { create: {
          problemId: objective, position: 1, itemNumber: 101, problemTitle: row.title, fingerprint: "fixture",
          snapshotObjectiveItem: JSON.stringify(items[100]),
        } },
      },
    });
    const selectedItems = items.map((_, i) => ({
      problemId: objective, caseIndex: i + 1, ...(i === 100 ? { practiceId: practice.id, position: 1 } : {}),
    }));
    const input = { ...base, action: "preview", studentIds: [student.id], problemIds: [objective], examType: "objective", selectedItems };
    const { preview } = await (await makeDraft(request(teacher, "POST", input))).json();
    expect(preview.totalItems).toBe(101);
    selectedItems[100].position = 2;
    const invalid = await makeDraft(request(teacher, "POST", input));
    expect(invalid.status).toBe(409);
    expect((await invalid.json()).error).toContain("第 101 项");
    expect((await makeDraft(request(teacher, "POST", { ...input, title: "A".repeat(65536) }))).status).toBe(413);
  });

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

  it("counts only students and stops a stale list from publishing a changed roster or paper", async () => {
    const id = await createDraft({ studentIds: [student.id, second.id] });
    const ctx = examContext(id);
    const post = (members: number, problems: number) => publish(request(
      teacher, "POST", undefined,
      `?audienceRevision=1&audienceCount=${members}&problemCount=${problems}`,
    ), ctx);
    await prisma.user.update({ where: { id: student.id }, data: { role: "teacher" } });
    const listed = await (await staffList(request(teacher, "GET"))).json();
    expect(listed.exams[0].audience._count.members).toBe(1);
    const edited = await (await staffDetail(request(teacher, "GET"), ctx)).json();
    expect(edited.exam.audience.members).toHaveLength(1);
    await prisma.user.delete({ where: { id: student.id } });
    expect((await post(2, 1)).status).toBe(409);
    expect((await post(1, 2)).status).toBe(409);
    expect((await prisma.exam.findUniqueOrThrow({ where: { id } })).status).toBe("draft");
    expect((await post(1, 1)).status).toBe(200);
  });

  it("checks the displayed problem count without blocking an intentional roster update at publication", async () => {
    const id = await createDraft();
    const ctx = examContext(id);
    const post = (problemCount: number) => update(request(teacher, "PUT", {
      ...base, status: "published", problemCount,
      audience: { mode: "selected", studentIds: [student.id, second.id], revision: 1 },
    }), ctx);
    expect((await post(2)).status).toBe(409);
    expect(await prisma.examAudienceMember.count({ where: { examId: id } })).toBe(1);
    expect((await post(1)).status).toBe(200);
    expect(await prisma.examAudienceMember.count({ where: { examId: id } })).toBe(2);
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
