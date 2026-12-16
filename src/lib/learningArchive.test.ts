import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createSessionToken } from "./auth";
import { judgeObjectiveSubmission, type ObjectiveItem } from "./objectiveProblem";
import { compareCode, trainingChoices } from "./learningTraining";
import { gradePractice, previewOrPublishPractice } from "./objectivePractice";
import { readArchive, historyFor, diagnose, commonGroups } from "./learningArchive";
import { drillFilters, groupTopicValues, pickKey, repeatThreshold } from "./archiveShared";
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
it("keeps earlier error filters when drilling down from an analysis card, including training originals", async () => {
  const filters = { issue: "relapse", kind: "programming" };
  const card = (await diagnose(1, new URLSearchParams(filters))).find((c) => c.value === "wrong")!;
  expect(card.count).toBe(1);
  const drill = { ...filters, ...drillFilters(filters, card) };
  expect(drill).toMatchObject({ issue: "wrong", alsoIssue: "relapse" });
  expect((await readArchive(1, new URLSearchParams(drill))).total).toBe(card.count);
  expect((await list("kind=programming&issue=wrong")).total).toBeGreaterThan(card.count);
  const choices = await trainingChoices(1, new URLSearchParams({ ...drill, ratio: "100" }));
  expect(choices.suggested.map((p) => p.problemId)).toEqual([1]);
  expect((await list("issue=wrong&alsoIssue=repeat,across")).rows.map((r) => r.problemId)).toEqual([2]);
  await expect(list("alsoIssue=unsupported")).rejects.toThrow("筛选条件不合法");
  expect(["", "1", "10", "25.6", "101"].map(repeatThreshold)).toEqual([3, 2, 10, 25, 100]);
});

it("drills into exactly the same tagged / untagged questions as diagnosis and shared groups", async () => {
  const topics = ["条件,判断", "边界"];
  await prisma.$executeRaw`INSERT INTO ProblemLearningLabel(problemId,itemNumber,topics,updatedAt) VALUES(1,0,${JSON.stringify(topics)},0)`;
  try {
    const cards = await diagnose(1, q());
    const category = cards.find((c) => c.value === "循环枚举")!;
    expect(category.count).toBe(4);
    const fromCategory = drillFilters({}, category);
    expect((await readArchive(1, new URLSearchParams(fromCategory))).total).toBe(category.count);
    const tag = cards.find((c) => c.value === topics[0])!;
    const group = (await commonGroups(q())).find((g) => g.topic === tag.value && g.id === 1)!;
    expect(group.count).toBe(tag.count);
    const first = drillFilters({}, tag);
    const pair = drillFilters(first, { key: "topic", value: topics[1] });
    expect(groupTopicValues(pair.groupTopics)).toEqual(topics);
    expect((await readArchive(1, new URLSearchParams(pair))).total).toBe(group.count);
    const disjoint = drillFilters(first, category);
    expect((await readArchive(1, new URLSearchParams(disjoint))).total).toBe(0);
    const uncategorized = drillFilters({}, { key: "topic", value: "" });
    expect(groupTopicValues(uncategorized.groupTopics)).toEqual([""]);
    expect((await readArchive(1, new URLSearchParams(uncategorized))).total).toBe(0);
    await expect(list("groupTopics=invalid")).rejects.toThrow("筛选条件不合法");
  } finally {
    await prisma.$executeRaw`DELETE FROM ProblemLearningLabel WHERE problemId=1 AND itemNumber=0`;
  }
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
  expect((await api(1, "action=individual")).status).toBe(404);
  const individual = await api(2, "action=individual");
  expect(individual.status).toBe(200);
  expect(Object.keys(await individual.json())).toEqual(["suggested"]);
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
  const examRecord = await prisma.examRecord.create({ data: { examId: exam.id, userId: 1, status: "in_progress" } });
  expect((await api(1, "action=archive")).status).toBe(403);
  expect((await api(1, "", { submissionId: 4, item: 0, reason: "审题", note: "test" })).status).toBe(403);
  await prisma.examRecord.update({ where: { id: examRecord.id }, data: { status: "submitted", submittedAt: new Date() } });
});

it("validates the optional exclusion list for changing suggestions", async () => {
  for (const omit of ["not json", "{}", "[1]", '["1-2-3"]', JSON.stringify(Array(201).fill("1-0"))]) {
    await expect(trainingChoices(3, new URLSearchParams({ omit }))).rejects.toThrow("换题范围无效");
  }
});

it("rotates programming homework by actual deliveries before truncating, keeping manual pages stable", async () => {
  const studentId = 3;
  const testIds = Array.from({ length: 17 }, (_, i) => 201 + i);
  for (const id of testIds) {
    await prisma.problem.create({ data: {
      id, title: "编程轮换" + id, category: "数组下标", difficulty: "入门", description: "",
      inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
      testCases: { create: { input: "in", output: "out" } },
    } });
    await prisma.submission.create({ data: {
      problemId: id, userId: studentId, language: "C++", code: "local", status: "Wrong Answer",
    } });
  }
  const choices = (page = 1) => trainingChoices(studentId, q("ratio=100&search=编程轮换&size=6&page=" + page));
  const manual = await choices();
  const replace = (omit: string[]) => trainingChoices(studentId,
    new URLSearchParams({ ratio: "100", search: "编程轮换", size: "6", omit: JSON.stringify(omit) }));
  const omitted = manual.suggested.map(pickKey);
  const second = await replace(omitted);
  expect(second.rows).toEqual(manual.rows);
  expect(second.suggested).toHaveLength(6);
  expect(second.suggested.every((p) => !omitted.includes(pickKey(p)) && p.sentCount === 0)).toBe(true);
  const last = await replace([...omitted, ...second.suggested.map(pickKey)]);
  expect(last.suggested).toHaveLength(5);
  expect(last.unsent).toBe(5);
  expect((await replace(testIds.map(id => id + "-0"))).suggested).toEqual([]);
  expect(await choices()).toEqual(manual);
  const seen = new Map(testIds.map(id => [id, 0]));
  for (let index = 0; index < 6; index++) {
    const data = await choices(index % 2 + 1);
    expect(data.suggested).toEqual((await choices()).suggested);
    expect(data.unsent).toBe([6, 6, 5, 0, 0, 0][index]);
    expect(data.suggested).toHaveLength(6);
    const sentAt = new Date(1750000000000 + index * 1000);
    const selected = data.suggested.map(p => p.problemId);
    if (index === 2) expect(selected.at(-1)).toBe(testIds[0]);
    await prisma.learningAssignment.create({ data: {
      title: "已完成作业", studentId, createdById: 2, status: "archived", archivedAt: sentAt,
      problems: { create: selected.map(problemId => ({
        problemId, problemTitle: "原题", problemCategory: "数组下标", problemDifficulty: "入门",
        completedAt: sentAt, createdAt: sentAt,
      })) },
    } });
    if (!index) {
      expect((await choices()).rows[0]).toMatchObject({
        sentCount: 1, lastSent: sentAt.getTime(), lastResult: "passed",
      });
    }
    for (const id of selected) seen.set(id, seen.get(id)! + 1);
    expect(Math.max(...seen.values()) - Math.min(...seen.values())).toBeLessThanOrEqual(1);
  }
  expect((await choices()).rows.map(p => p.problemId)).toEqual(manual.rows.map(p => p.problemId));
  expect((await choices(2)).rows).toHaveLength(5);
  expect((await trainingChoices(1, q("ratio=0&search=编程轮换&size=6"))).unsent).toBe(6);
});

it("rotates objective mistakes across papers, quiz/review and recipients without counting previews or replays", async () => {
  const teacher = { id: 2, role: "teacher", username: "user-2" } as const;
  const paper = Array.from({ length: 13 }, (_, i) => ({ ...items[i % 2], stem: "x".repeat(301) + i }));
  const make = async (id: number, values: ObjectiveItem[]) => {
    await prisma.problem.create({ data: {
      id, title: "客观轮换" + id, category: "混合", difficulty: "入门", description: "",
      inputDescription: "", outputDescription: "", sampleInput: "", sampleOutput: "",
      problemType: "objective", objectiveItems: JSON.stringify(values),
    } });
    const code = values.map(() => "B").join("\n");
    const result = judgeObjectiveSubmission({ items: values, answerText: code });
    await prisma.submission.create({ data: {
      userId: 3, problemId: id, code, language: "Objective", status: result.status, passedCount: 0,
      totalCount: values.length, caseResults: { create: result.caseResults },
    } });
  };
  await make(300, paper);
  await make(301, paper.slice(0, 6).map(x => ({ ...x, score: 5 })));
  const choices = (id = 3, search = "客观轮换", ratio = 100) =>
    trainingChoices(id, new URLSearchParams({ type: "objective", size: "6", search, ratio: String(ratio) }));
  const before = await choices();
  const changed = await trainingChoices(3, new URLSearchParams({
    type: "objective", size: "10", search: "客观轮换300", ratio: "100",
    omit: JSON.stringify([1, 2, 3, 4, 5, 6].map(i => "301-" + i)),
  }));
  expect(changed.suggested.map(p => p.caseIndex)).toEqual([7, 8, 9, 10, 11, 12, 13]);
  expect(before.suggested.every(p => p.sentCount === 0 && !p.lastSent && !p.lastResult)).toBe(true);
  const expected = [6, 6, 1, 0, 0];
  const counts = paper.map(() => 0);
  for (const [round, unsent] of expected.entries()) {
    const data = await choices();
    expect(data.total).toBe(19);
    expect(data.unsent).toBe(unsent);
    expect(data.suggested).toHaveLength(6);
    expect(data.suggested.every(x => x.problemId === 300)).toBe(true);
    const input = {
      studentId: 3, studentIds: round ? [3] : [3, 1], title: "轮换", mode: round % 2 ? "quiz" : "review",
      items: data.suggested, action: "preview",
    };
    const { preview } = await previewOrPublishPractice(teacher, input);
    expect(preview?.duplicateCount).toBe(0);
    expect((await choices()).suggested).toEqual(data.suggested);
    const send = { ...input, action: "publish", revision: preview!.revision, requestId: "rotation-coverage-" + round };
    const saved = await previewOrPublishPractice(teacher, send);
    expect(await previewOrPublishPractice(teacher, send)).toEqual(saved);
    for (const { caseIndex } of data.suggested) counts[caseIndex - 1]++;
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    if (!round) {
      expect((await choices(3, "客观轮换301")).unsent).toBe(0);
      expect((await choices(1, "客观轮换301", 0)).unsent).toBe(0);
      expect((await choices(1, "客观轮换300", 0)).unsent).toBe(6);
      const pending = (await choices(3, "客观轮换301")).suggested[0];
      expect(pending).toMatchObject({ sentCount: 1, lastResult: "pending", lastSent: expect.any(Number) });
      await gradePractice(1, saved.id!, {
        requestId: "rotation-results", attemptCount: 0, answers: ["A", "B", "B", "A", "A", "A"],
      });
      const graded = (await choices(1, "客观轮换301")).rows;
      expect(graded.find(x => x.caseIndex === 1)).toMatchObject({
        sentCount: 1, lastSent: pending.lastSent, lastResult: "passed",
      });
      expect(graded.find(x => x.caseIndex === 2)?.lastResult).toBe("incorrect");
      expect((await choices(3, "客观轮换301")).suggested[0]).toEqual(pending);
    }
  }
  expect((await choices(1, "客观轮换301")).rows.filter(x => x.reason.includes("已发 1 次"))).toHaveLength(6);
  await prisma.problem.update({ where: { id: 301 }, data: {
    objectiveItems: JSON.stringify([{ ...paper[0], stem: "同一位置的全新题干" }]),
  } });
  expect((await choices(3, "客观轮换301", 0)).unsent).toBe(1);
  expect((await choices(3, "客观轮换301")).suggested).toHaveLength(0);
});
