import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "oj-learning-tracking-"));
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
import { GET } from "@/app/api/admin/learning/tracking/route";
import { prisma } from "@/lib/prisma";
import type { StaffUser } from "@/lib/staffAccess";
import { getLearningTracking } from "./learningTracking";

const day = 86400000;
const anchor = Date.parse("2026-05-01T10:00:00+08:00");
const at = (days: number) => new Date(anchor + days * day);
let student: CurrentUser;
let teacher: StaffUser;
let other: StaffUser;
let admin: StaffUser;
let sequence = 0;
let original: number;
const category = "一级循环";

async function problem(topic = category, objective = false) {
  const row = await prisma.problem.create({
    data: {
      title: "测试题", description: "", category: topic, difficulty: "基础",
      inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
      problemType: objective ? "objective" : "programming",
      testCases: { create: { input: "secret", output: "never_return" } },
    },
  });
  return row.id;
}

async function attempt(problemId: number, offset: number, passed: boolean, examId?: number, objective = false) {
  return prisma.submission.create({ data: {
    userId: student.id, problemId, code: "PRIVATE_SOURCE", language: objective ? "Objective" : "C++17",
    createdAt: at(offset), status: passed ? "Accepted" : "Wrong Answer",
    examId, submissionType: examId ? "exam" : "practice",
  } });
}

async function assign(problemIds: number[], completed = true) {
  return prisma.learningAssignment.create({ data: {
    studentId: student.id, createdById: teacher.id, title: "循环专项", createdAt: at(0),
    problems: { create: problemIds.map((problemId, index) => ({
      problemId, order: index + 1, problemTitle: "训练题", problemCategory: category, problemDifficulty: "基础",
      completedAt: completed ? at(1) : null,
    })) },
  } });
}

beforeEach(async () => {
  sequence++;
  async function user<T extends CurrentUser["role"]>(role: T, suffix: string) {
    const username = `tracking-${sequence}-${suffix}`;
    const { id } = await prisma.user.create({ data: { role, username, passwordHash: "fixture" } });
    return { id, role, username };
  }
  student = await user("student", "student");
  teacher = await user("teacher", "teacher");
  other = await user("teacher", "other");
  admin = await user("admin", "admin");
  original = await problem();
});

afterAll(async () => {
  await prisma.$disconnect();
  const { rmSync } = await import("node:fs");
  rmSync(fixture.dir, { recursive: true, force: true });
});

function request(viewer: CurrentUser, id: number, filter = "") {
  return new NextRequest(`http://oj.local/api/admin/learning/tracking?studentId=${id}${filter}`, {
    headers: { cookie: `oj_session=${createSessionToken({ ...viewer, sessionVersion: 0 })}` },
  });
}

describe("learning progress and retest evidence", () => {
  it("uses distinct attempted questions, stable first verdicts, and never treats a repeated question as fresh", async () => {
    const assignment = await assign([original]);
    const before = await problem();
    const after = await problem();
    const old = await problem();
    const unrelated = await problem("二级数组");
    await attempt(original, -31, true);
    await attempt(original, -30, false);
    await attempt(original, -30, true);
    await attempt(original, 0, true);
    await attempt(original, 1, false);
    await attempt(original, 4, true);
    await attempt(before, -3, false);
    await attempt(before, 1, true);
    await attempt(after, 1, false);
    await attempt(after, 1, true);
    await attempt(old, -42, true);
    await attempt(old, -1, false);
    await attempt(old, 2, true);
    await attempt(unrelated, 1, true);
    await attempt(await problem(category, true), 2, true, undefined, true);
    const result = await getLearningTracking(student.id, teacher, "all", 1, at(2).getTime());
    expect(result?.rows).toHaveLength(1);
    expect(result?.rows[0]).toMatchObject({
      id: assignment.id, kind: "assignment", total: 1, completed: 1, anchor,
      beforeStart: at(-30).getTime(), afterEnd: at(2).getTime(),
      categories: [category], retestIds: [original],
      same: {
        before: { attempted: 1, firstPassed: 0, passed: 1, submissions: 2 },
        after: { attempted: 1, firstPassed: 1, passed: 1, submissions: 2 },
      },
      fresh: {
        before: { attempted: 1, firstPassed: 0, passed: 0, submissions: 1 },
        after: { attempted: 1, firstPassed: 0, passed: 1, submissions: 2 },
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE_SOURCE|secret|never_return/);
    await attempt(original, 30, true);
    const long = await getLearningTracking(student.id, teacher, "assignment", 1, at(60).getTime());
    expect(long?.rows[0].afterEnd).toBe(at(30).getTime());
    expect(long?.rows[0].same.after.submissions).toBe(3);
  });

  it("includes directed exams before participation and respects teacher ownership and score snapshots", async () => {
    const data = {
      title: "仅指定学生", status: "published", durationMin: 45, createdById: teacher.id, createdAt: at(-5),
      audience: { create: { restricted: true, members: { create: { studentId: student.id } } } },
      problems: { create: { problemId: original, score: 25, snapshotScore: 35 } },
    };
    const assigned = await prisma.exam.create({ data });
    await prisma.exam.create({ data: { ...data, title: "他人定向", createdById: other.id } });
    await prisma.exam.create({ data: { title: "公共未考", status: "published", createdById: teacher.id } });
    const initial = await getLearningTracking(student.id, teacher, "exam", 1);
    expect(initial?.rows).toHaveLength(1);
    expect(initial?.rows[0]).toMatchObject({ id: assigned.id, anchor: null, directed: 1, retestIds: [] });
    expect((await getLearningTracking(student.id, admin, "exam", 1))?.rows).toHaveLength(2);
    await prisma.examRecord.create({ data: {
      examId: assigned.id, userId: student.id, startedAt: at(0), status: "submitted", totalScore: 35,
    } });
    await attempt(original, 0, true, assigned.id);
    const response = await GET(request(teacher, student.id, "&kind=exam"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.json()).rows).toMatchObject([{
      anchor, maxScore: 35, score: 35, recordStatus: "submitted", same: { after: { firstPassed: 1 } },
    }]);
    expect((await GET(request(student, student.id))).status).toBe(403);
    expect((await GET(request(teacher, other.id))).status).toBe(404);
    expect((await GET(request(teacher, student.id, "&page=0"))).status).toBe(400);
  });

  it("counts group-level objective attempts, isolates other exams and excludes objective questions from programming retests", async () => {
    const objective = await problem(category, true);
    const data = {
      title: "整组判断", status: "ended", examType: "objective", createdById: teacher.id, createdAt: at(-3),
      problems: { create: { problemId: objective, score: 15 } },
      records: { create: { userId: student.id, startedAt: at(0), status: "submitted", totalScore: 0 } },
    };
    const own = await prisma.exam.create({ data });
    const hidden = await prisma.exam.create({ data: { ...data, createdById: other.id } });
    await attempt(objective, 0, false, own.id, true);
    await attempt(objective, 1, true, hidden.id, true);
    await attempt(original, 1, true);
    const rows = (await getLearningTracking(student.id, teacher, "all", 1))!.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: own.id, score: 0, directed: 0, retestIds: [],
      same: { after: { attempted: 1, passed: 0, submissions: 1 } }, fresh: { after: { attempted: 0 } },
    });
  });

  it("keeps retired and pending tasks in history while only proposing available retests, capped at ten", async () => {
    const retired = await problem();
    await prisma.problem.update({ where: { id: retired }, data: { archivedAt: at(1) } });
    const missingCases = await problem();
    await prisma.testCase.deleteMany({ where: { problemId: missingCases } });
    const ids = await Promise.all(Array.from({ length: 12 }, () => problem()));
    await assign([original], false);
    const exam = await prisma.exam.create({ data: {
      title: "编程考试", status: "ended", createdById: teacher.id, createdAt: at(-1),
      problems: { create: [retired, original, missingCases, ...ids].map((problemId, order) => ({ problemId, order })) },
      records: { create: { userId: student.id, status: "submitted", startedAt: at(0) } },
    } });
    await attempt(ids[11], 1, false);
    const result = await getLearningTracking(student.id, teacher, "all", 1);
    const paper = result?.rows.find((row) => row.kind === "exam" && row.id === exam.id);
    expect(paper?.retestIds).toEqual([ids[11], ...ids.slice(0, 9)]);
    expect(result?.rows.find((row) => row.kind === "assignment")?.retestIds).toEqual([]);
    for (let i = 0; i < 7; i++) await assign([ids[i]]);
    const first = await getLearningTracking(student.id, teacher, "assignment", 1);
    const next = await getLearningTracking(student.id, teacher, "assignment", 2);
    expect(first?.hasMore).toBe(true);
    expect(first?.rows).toHaveLength(6);
    expect(next?.hasMore).toBe(false);
    expect(next?.rows).toHaveLength(2);
    expect(new Set([...(first?.rows ?? []), ...(next?.rows ?? [])].map((row) => row.id)).size).toBe(8);
  });
});
