import { PrismaClient } from "@prisma/client";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  getNextAssignmentProblemHref,
  getNextExamProblemHref,
  getNextLibraryProblemHref,
} from "./nextProblem";
import { problemLibraryHref, readProblemListFilters } from "./problemListFilters";

const dir = mkdtempSync(join(tmpdir(), "oj-next-"));
const file = join(dir, "fixture.db");
const init = new DatabaseSync(file);
try {
  init.exec(readFileSync("prisma/init.sql", "utf8"));
} finally {
  init.close();
}
const db = new PrismaClient({ datasources: { db: { url: "file:" + file.replaceAll("\\", "/") } } });
const student = { id: 1, role: "student" } as const;
const current = { id: 10, sortOrder: 50, problemType: "programming" };
const filters = readProblemListFilters({
  problemType: "programming", category: "循环", difficulty: "入门", q: "求和", completion: "unaccepted",
});

beforeAll(async () => {
  await db.user.createMany({
    data: [1, 2].map(id => ({ id, username: "next" + id, role: "student", passwordHash: "fixture" })),
  });
  await db.problem.createMany({
    data: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(id => ({
      id,
      problemType: id === 8 || id === 3 ? "objective" : "programming",
      title: id === 5 ? "乘法" : "求和 " + id,
      sortOrder: id === 1 ? 51 : id === 12 ? 49 : 50,
      category: id === 7 ? "递归" : "循环",
      difficulty: id === 6 ? "进阶" : "入门",
      archivedAt: id === 9 ? new Date() : null,
      description: "", inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
    })),
  });
  await db.submission.createMany({
    data: [[1, 10], [1, 4], [2, 2]].map(([userId, problemId]) => ({
      userId, problemId, status: "Accepted", code: "fixture", language: "C++17", submissionType: "practice",
    })),
  });
});

afterAll(async () => {
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

it("keeps library filters and the source page even after AC removes the current item from unaccepted", async () => {
  const source = problemLibraryHref(filters, { page: 3, pageSize: 1 });
  const next = (id: number, sortOrder = 50) =>
    getNextLibraryProblemHref(student, { ...current, id, sortOrder }, source, db);
  const href = (id: number) => "/student/problems/" + id + "?returnTo=" + encodeURIComponent(source);
  expect(await next(10)).toBe(href(2));
  expect(await next(2)).toBe(href(12));
  expect(await next(12, 49)).toBeUndefined();
});

it("keeps the requester's role and own accepted scope, dropping unrelated URL parameters", async () => {
  for (const role of ["admin", "teacher"] as const) {
    const source = problemLibraryHref({ ...filters, completion: "accepted" }, { basePath: `/${role}/practice` });
    const href = await getNextLibraryProblemHref({ role, id: 2 }, current, source + "&assignment=4&fromSubmission=3", db);
    expect(href).toBe(`/${role}/practice/problems/2?returnTo=${encodeURIComponent(source)}`);
  }
  for (const source of ["/admin/practice?q=test", "//example.org", "/student/problems/10"]) {
    expect(await getNextLibraryProblemHref(student, current, source, db)).toBe("/student/problems/7");
  }
});

it("accepts matching numeric IDs and never switches question types", async () => {
  const source = "/student/problems?q=4";
  expect(await getNextLibraryProblemHref(student, current, source, db))
    .toBe("/student/problems/4?returnTo=" + encodeURIComponent(source));
  const objective = "/student/problems?problemType=objective";
  expect(await getNextLibraryProblemHref(student, current, objective, db)).toBeUndefined();
  const group = { ...current, id: 8, problemType: "objective" };
  expect(await getNextLibraryProblemHref(student, group, objective, db))
    .toBe("/student/problems/3?returnTo=" + encodeURIComponent(objective));
});

const row = (problemId: number, problemType = "programming", archivedAt: Date | null = null) => ({
  problemId, problem: { problemType, archivedAt }, completedAt: null,
});

it("only continues an active assignment, wrapping to earlier unfinished items and skipping removed ones", () => {
  const assignment = {
    id: 42, status: "active", problems: [
      row(7), { ...row(2), completedAt: new Date() }, row(3, "objective"), row(1, "programming", new Date()),
      { problem: null, problemId: null, completedAt: null }, row(5),
    ],
  };
  expect(getNextAssignmentProblemHref(assignment, 7)).toBe("/student/problems/5?assignment=42");
  expect(getNextAssignmentProblemHref(assignment, 5)).toBe("/student/problems/7?assignment=42");
  expect(getNextAssignmentProblemHref({ ...assignment, problems: [row(7)] }, 7)).toBeUndefined();
  const completed = [row(7), row(5)].map(row => ({ ...row, completedAt: new Date() }));
  expect(getNextAssignmentProblemHref({ ...assignment, problems: completed }, 7)).toBeUndefined();
  expect(getNextAssignmentProblemHref({ ...assignment, status: "archived" }, 7)).toBeUndefined();
  expect(getNextAssignmentProblemHref(assignment, 99)).toBeUndefined();
  expect(getNextAssignmentProblemHref(null, 7)).toBeUndefined();
});

it("stays inside the same authorized exam, honoring whole-paper submission and existing problem order", () => {
  const exam = {
    id: 55, examType: "programming",
    problems: [row(2), row(9, "programming", new Date()), row(3, "objective"), row(7)],
  };
  expect(getNextExamProblemHref("student", exam, 2)).toBe("/student/exams/55/take?problemId=7");
  expect(getNextExamProblemHref("student", exam, 7)).toBeUndefined();
  expect(getNextExamProblemHref("student", exam, 99)).toBeUndefined();
  const objective = { ...exam, examType: "objective", problems: [row(6, "objective"), row(2, "objective")] };
  expect(getNextExamProblemHref("student", objective, 6)).toBeUndefined();
  for (const role of ["admin", "teacher"] as const) {
    expect(getNextExamProblemHref(role, exam, 2)).toBe(`/${role}/exams/55/practice?problemId=7`);
    expect(getNextExamProblemHref(role, objective, 6)).toBe(`/${role}/exams/55/practice?problemId=2`);
  }
});
