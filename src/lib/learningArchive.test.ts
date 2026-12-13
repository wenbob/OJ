import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createSessionToken } from "./auth";
import { judgeObjectiveSubmission, type ObjectiveItem } from "./objectiveProblem";
import { compareCode, trainingChoices } from "./learningTraining";
import { readArchive, historyFor, diagnose, commonGroups } from "./learningArchive";
import { GET, POST } from "@/app/api/learning-archive/route";
import { prisma } from "./prisma";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(join(tmpdir(), "oj-archive-"));
  const file = join(dir, "archive.db");
  const db = new DatabaseSync(file);
  try {
    db.exec(readFileSync("prisma/init.sql", "utf8"));
  } finally {
    db.close();
  }
  return { dir, url: "file:" + file.replaceAll("\\", "/") };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasources: { db: { url: fixture.url } } }) };
});
const userRoles = ["student", "teacher", "student", "admin"] as const;
const items: ObjectiveItem[] = [
  {
    kind: "choice",
    stem: "选出偶数",
    options: [
      { label: "A", text: "2" },
      { label: "B", text: "7" },
    ],
    answer: "A",
    score: 3,
  },
  {
    kind: "judge",
    stem: "三是奇数",
    options: [
      { label: "A", text: "正确" },
      { label: "B", text: "错误" },
    ],
    answer: "A",
    score: 2,
  },
];
const q = (search = "") => new URLSearchParams(search);
const list = (filters = "") => readArchive(1, q(filters));
function api(id: number, query: string, body?: object, foreign = false) {
  const role = userRoles[id - 1],
    username = "user-" + id;
  const cookie = "oj_session=" + createSessionToken({ id, username, role, sessionVersion: 0 });
  const req = new NextRequest("http://oj.local/api/learning-archive?studentId=1&" + query, {
    headers: { cookie, origin: foreign ? "http://other.local" : "http://oj.local" },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  return body ? POST(req) : GET(req);
}
beforeAll(async () => {
  await prisma.user.createMany({
    data: userRoles.map((role, i) => ({
      id: i + 1,
      username: "user-" + (i + 1),
      role,
      passwordHash: "fixture",
    })),
  });
  for (const id of [1, 2, 3, 4, 5]) {
    await prisma.problem.create({
      data: {
        id,
        title: "一级测试" + id,
        category: "循环枚举",
        difficulty: "入门",
        description: "",
        inputDescription: "",
        outputDescription: "",
        sampleInput: "",
        sampleOutput: "",
        ...(id === 3
          ? { problemType: "objective", objectiveItems: JSON.stringify(items) }
          : { testCases: { create: { input: "secret-in", output: "secret-out" } } }),
        archivedAt: id === 2 ? new Date() : null,
      },
    });
  }
  await prisma.$executeRaw`INSERT INTO StudentLearningStage(studentId,level,startDate,endDate,updatedAt) VALUES(1,2,'2026-01-02','2026-01-10',0)`;
  const time = Date.parse("2026-01-01T15:59:59Z");
  for (const [id, problemId, userId, ok] of [
    [1, 1, 1, 1],
    [2, 1, 1, 0],
    [3, 1, 1, 1],
    [4, 2, 1, 0],
    [5, 2, 1, 0],
    [6, 2, 1, 0],
    [7, 1, 3, 0],
    [8, 1, 2, 0],
    [9, 5, 1, 0],
  ]) {
    await prisma.submission.create({
      data: {
        id,
        problemId,
        userId,
        language: "C++",
        submissionType: id === 2 ? "exam" : "practice",
        status: ok ? "Accepted" : id === 6 ? "Time Limit Exceeded" : "Wrong Answer",
        passedCount: ok,
        totalCount: 1,
        code: ok ? "if(x>0){}" : "if(x>=0){}",
        createdAt: new Date(time + (id === 1 || id === 4 ? 0 : 1000)),
        errorMessage: "secret-out",
        caseResults: {
          create: {
            caseIndex: 1,
            status: "Wrong Answer",
            input: "secret-in",
            actualOutput: "private",
            expectedOutput: "secret-out",
          },
        },
      },
    });
  }
  for (const [i, code] of ["\nbad", "1: B\nB", "A\nA"].entries()) {
    const result = judgeObjectiveSubmission({ items, answerText: code });
    await prisma.submission.create({
      data: {
        id: 10 + i,
        userId: 1,
        problemId: 3,
        code,
        language: "Objective",
        createdAt: new Date(time + i * 1000),
        status: result.status,
        totalCount: 2,
        passedCount: result.passedCount,
        caseResults: { create: result.caseResults },
      },
    });
  }
});
afterAll(async () => {
  await prisma.$disconnect();
  const { rmSync } = await import("node:fs");
  rmSync(fixture.dir, { recursive: true, force: true });
});
it("separates first failures, recurrence, corrections, repeated days and Beijing stages", async () => {
  expect((await list()).summary).toMatchObject({
    all: 5,
    ever: 5,
    relapse: 1,
    blank: 1,
    invalid: 1,
    pending: 2,
    across: 1,
  });
  const relapsed = await list("issue=relapse&stage=2&level=1&source=exam&state=fixed");
  expect(relapsed.total).toBe(1);
  expect(relapsed.rows[0]).toMatchObject({
    problemId: 1,
    passed: true,
    firstWrong: false,
    latest: "Accepted",
    scopedErrors: 1,
    attempts: 3,
  });
  expect((await list("issue=first&kind=programming")).total).toBe(2);
  expect((await list("stage=0&issue=unsuccessful")).total).toBe(3);
  expect((await list("stage=0&issue=ever")).total).toBe(1);
  expect((await list("issue=repeat&state=retired")).rows.map((x) => x.problemId)).toEqual([2]);
  expect((await list("issue=repeat&from=2026-01-02")).total).toBe(0);
  expect((await list("issue=first&stage=0")).total).toBe(1);
  expect((await list("issue=first&kind=choice")).rows[0]).toMatchObject({
    item: 1,
    errors: 1,
    blanks: 1,
    firstWrong: true,
  });
  expect((await list("issue=invalid&kind=judge")).rows[0]).toMatchObject({ item: 2, errors: 1, invalid: 1 });
  expect((await list("state=unstable")).total).toBe(0);
  await expect(list("from=2026-02-31")).rejects.toThrow();
  expect((await diagnose(1, q())).some((x) => x.value === "across")).toBe(true);
  expect((await commonGroups(q())).map((x) => x.id).sort()).toEqual([1, 3]);
});
it("limits comparisons to one student, one programming question, never exposes hidden cases", async () => {
  const data = await compareCode(1, 1, 2, 3);
  expect(data.hints.length).toBeGreaterThan(0);
  expect(JSON.stringify(data)).not.toContain("secret");
  await expect(compareCode(1, 1, 2, 7)).rejects.toThrow();
  await expect(compareCode(1, 1, 2, 4)).rejects.toThrow();
  await expect(compareCode(1, 3, 10, 11)).rejects.toThrow();
  const h = await historyFor(1, 1, "s3-0", 1, false);
  expect(JSON.stringify(h)).not.toMatch(/secret|private/);
  expect(h.attempts.map((a) => a.submissionId)).toEqual([3, 2, 1]);
  expect(JSON.stringify(await historyFor(1, 3, "s12-1", 1, false))).not.toMatch(
    /expectedOutput|versionKey|secret|answer":/,
  );
});
it("keeps teacher diagnoses separate from reflections, validates author, item and origin", async () => {
  const note = { submissionId: 2, item: 0, reason: "审题", note: "内部判断" };
  expect((await api(2, "", note, true)).status).toBe(403);
  expect((await api(2, "", note)).status).toBe(200);
  expect((await api(2, "", { ...note, note: "教师订正" })).status).toBe(200);
  expect((await api(1, "", { ...note, note: "学生反思" })).status).toBe(200);
  expect((await api(1, "", { ...note, item: 1 })).status).toBe(404);
  expect((await api(1, "", { ...note, submissionId: 7 })).status).toBe(404);
  expect((await api(2, "", { ...note, submissionId: 3 })).status).toBe(404);
  expect((await api(2, "", { ...note, submissionId: 11, item: 2 })).status).toBe(200);
  expect((await api(3, "action=archive")).status).toBe(404);
  expect((await api(1, "action=choices")).status).toBe(404);
  expect((await api(1, "action=groups")).status).toBe(404);
  const detail = "action=history&problemId=1&anchor=s2-0";
  const staff = await (await api(2, detail)).json();
  expect(staff.attempts[1].notes).toHaveLength(2);
  expect(JSON.stringify(staff)).toContain("教师订正");
  const student = await (await api(1, detail)).text();
  expect(student).not.toContain("教师订正");
  expect(student).toContain("学生反思");
  expect((await list("reason=审题")).total).toBe(2);
  expect((await (await api(1, "action=archive&reason=审题")).json()).total).toBe(5);
});
it("supports original-only, fresh-only, manual search and excludes unfinished and retired problems", async () => {
  const ranked = async (s: string) =>
    (await trainingChoices(1, q(s))).suggested.map((p) => p.problemId).sort();
  expect(await ranked("ratio=100")).toEqual([1, 5]);
  expect(await ranked("ratio=0")).toEqual([4]);
  expect(await ranked("stage=0&ratio=100")).toEqual([]);
  expect(await ranked("issue=relapse&ratio=100")).toEqual([1]);
  expect(await ranked("stage=4&ratio=100")).toEqual([]);
  expect(await ranked("focus=for循环基础练习&ratio=0")).toEqual([4]);
  expect(await ranked("ratio=100&issue=first&stage=2")).toEqual([5]);
  expect(await ranked("source=exam&ratio=100")).toEqual([1]);
  expect((await list("stage=2&first=1")).total).toBe((await list("stage=2&issue=first")).total);
  await expect(historyFor(1, 0, "s3-0", 1, false)).rejects.toThrow();
  await expect(historyFor(0, 1, "s3-0", 1, false)).rejects.toThrow();
  await prisma.learningAssignment.create({
    data: {
      studentId: 1,
      createdById: 2,
      title: "当前任务",
      problems: {
        create: {
          problemId: 1,
          problemTitle: "原题",
          problemDifficulty: "入门",
          problemCategory: "循环枚举",
          order: 1,
        },
      },
    },
  });
  expect(await ranked("ratio=100")).toEqual([5]);
  expect((await trainingChoices(1, q("search=测试1"))).total).toBe(0);
});
it("blocks access during exams and excludes invalid historical audience links across reads and mutations", async () => {
  const exam = await prisma.exam.create({
    data: {
      title: "定向",
      status: "published",
      audience: { create: { restricted: true, members: { create: { studentId: 3 } } } },
    },
  });
  await prisma.submission.update({ where: { id: 2 }, data: { examId: exam.id } });
  expect((await list("issue=relapse")).total).toBe(0);
  expect((await api(2, "action=compare&problemId=1&left=2&right=3")).status).toBe(400);
  expect((await api(1, "", { submissionId: 2, item: 0, reason: "审题", note: "test" })).status).toBe(404);
  await prisma.examRecord.create({ data: { examId: exam.id, userId: 1, status: "in_progress" } });
  expect((await api(1, "action=archive")).status).toBe(403);
  expect((await api(1, "", { submissionId: 4, item: 0, reason: "审题", note: "test" })).status).toBe(403);
});
