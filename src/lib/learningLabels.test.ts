import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync, readFileSync, readdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "oj-labels-"));
  const file = path.join(dir, "labels.db");
  const db = new DatabaseSync(file);
  const migrations = path.resolve("prisma/migrations");
  for (const name of readdirSync(migrations).filter((n) => /^\d/.test(n) && n < "0025").sort()) {
    db.exec(readFileSync(path.join(migrations, name, "migration.sql"), "utf8"));
  }
  db.exec(`INSERT INTO User(id,username,passwordHash,role) VALUES
      (1,'student','fixture','student'), (2,'teacher','fixture','teacher'),
      (3,'other','fixture','teacher'), (4,'admin','fixture','admin');
    INSERT INTO Problem(id,title,description,inputDescription,outputDescription,sampleInput,sampleOutput,difficulty,category) VALUES
      (1,'统计','用循环完成','','','','','普通','一级真题'),
      (2,'取余','整除枚举','','','','','基础','二级模拟'),
      (3,'选择判断','请作答','','','','','基础','GESP 三级'),
      (4,'抛物线','求出零点','','','','','基础','数学');
    INSERT INTO Submission(userId,problemId,code,language,status,createdAt) VALUES
      (1,1,'','C++','Wrong Answer',${Date.parse("2026-02-01T15:59:59Z")}),
      (1,2,'','C++','Wrong Answer',${Date.parse("2026-02-01T16:00:00Z")}),
      (1,2,'','C++','Wrong Answer',${Date.parse("2026-02-01T17:00:00Z")}),
      (1,1,'','C++','Accepted',${Date.parse("2026-02-03T06:00:00Z")}),
      (1,2,'','C++','Accepted',${Date.parse("2026-02-03T07:00:00Z")}),
      (1,4,'','C++','Wrong Answer',${Date.parse("2026-02-04T07:00:00Z")});`);
  db.exec(readFileSync(path.join(migrations, "0025_learning_labels/migration.sql"), "utf8"));
  db.exec(readFileSync(path.join(migrations, "0026_exam_audience/migration.sql"), "utf8"));
  db.exec(readFileSync(path.join(migrations, "0027_objective_practice/migration.sql"), "utf8"));
  db.close();
  return { dir, url: `file:${file.replaceAll("\\", "/")}` };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasources: { db: { url: fixture.url } } }) };
});

import { createSessionToken } from "./auth";
import { prisma } from "./prisma";
import { inferProblemLevel, inferProblemLevelSql, inferProblemTopics } from "./learningLabelRules";
import { GET as timeline, POST as save, DELETE as remove } from "@/app/api/admin/learning/stages/route";
import { GET as labels, POST as review } from "@/app/api/admin/problem-labels/route";
import type { LabelReviewRow } from "./learningLabelTypes";

function request(id: number, body?: unknown, query = "", origin = "http://oj.local", method = body ? "POST" : "GET") {
  const role = id === 1 ? "student" : id === 4 ? "admin" : "teacher";
  const token = createSessionToken({ id, username: "fixture", role, sessionVersion: 0 });
  return new NextRequest("http://oj.local/api/admin/learning/stages?studentId=1&" + query, {
    method, headers: { origin, cookie: "oj_session=" + token, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const stage = { studentId: 1, level: 1, startDate: "2026-02-01", endDate: "2026-02-01" };
const objective = [
  { stem: "数组下标", answer: "A", kind: "choice", score: 5 },
  { stem: "遍历与枚举", answer: "B", kind: "judge", score: 5 },
];
async function rows(query = "type=items") {
  const response = await labels(request(4, undefined, query));
  expect(response.status).toBe(200);
  return (await response.json()).rows as LabelReviewRow[];
}

beforeEach(async () => {
  await prisma.$executeRaw`DELETE FROM ObjectivePractice`;
  await prisma.$executeRaw`DELETE FROM ProblemLearningLabel`;
  await prisma.$executeRaw`DELETE FROM StudentLearningStage`;
  await prisma.$executeRaw`UPDATE Problem SET problemType='objective', objectiveItems=${JSON.stringify(objective)} WHERE id=3`;
  await prisma.$executeRaw`UPDATE Problem SET archivedAt=NULL WHERE id=4`;
});

afterAll(async () => {
  await prisma.$disconnect();
  const { rmSync } = await import("node:fs");
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("stage evidence and reviewed labels", () => {
  it("matches SQLite and JS level inference with a fixed topic vocabulary", async () => {
    const sources = await prisma.$queryRaw<{ category: string; level: bigint | null }[]>`
      SELECT p.category, ${inferProblemLevelSql("p")} AS level FROM Problem p ORDER BY id`;
    expect(sources.map((s) => Number(s.level))).toEqual([1, 2, 3, 0]);
    expect(sources.map((s) => inferProblemLevel(s))).toEqual([1, 2, 3, null]);
    expect(inferProblemTopics({ category: "一级模拟·整除枚举与周期规律类" })).toEqual(["整除与取余", "循环枚举", "周期规律"]);
    expect(() => inferProblemLevelSql("p;")).toThrow();
    for (const [title, level] of [["GESP 202603", null], ["GESP 202603 C++ 三级", 3], ["GESP 4", 4], ["6.21一级训练", 1]] as const) {
      const [row] = await prisma.$queryRaw<{ guessed: bigint | null }[]>`
        SELECT ${inferProblemLevelSql()} guessed FROM (SELECT ${title} AS title, '' category, '' difficulty) p`;
      expect(Number(row.guessed)).toBe(Number(level));
      expect(inferProblemLevel({ title })).toBe(level);
    }
  });

  it("suggests separate Beijing days without auto-tagging, skips tied and unknown days, counts each problem once", async () => {
    const response = await timeline(request(2));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      stages: [], unmarkedDays: 4,
      suggestions: [
        { startDate: "2026-02-02", endDate: "2026-02-02", level: 2, count: 1, total: 1 },
        { startDate: "2026-02-01", endDate: "2026-02-01", level: 1, count: 1, total: 1 },
      ],
    });
    expect((await save(request(2, stage))).status).toBe(200);
    const after = await (await timeline(request(3))).json();
    expect(after.stages[0]).toMatchObject({ canEdit: false, creator: "teacher" });
    expect(after.suggestions).toHaveLength(1);
    expect(after.unmarkedDays).toBe(3);
    expect(await prisma.submission.count()).toBe(6);
  });

  it("includes days with only practice or quiz answers, without counting retries twice", async () => {
    await prisma.$executeRaw`INSERT INTO ObjectivePractice(id,createdByName,title,mode,itemCount,totalScore,requestId,requestHash)
      VALUES(1,'teacher','练习','review',1,5,'one','hash')`;
    await prisma.$executeRaw`INSERT INTO ObjectivePracticeItem(practiceId,position,problemId,problemTitle,itemNumber,fingerprint,snapshotObjectiveItem)
      VALUES(1,1,3,'选择判断',1,'test','{}')`;
    await prisma.$executeRaw`INSERT INTO ObjectivePracticeRecipient(practiceId,studentId) VALUES(1,1)`;
    await prisma.$executeRaw`INSERT INTO ObjectivePracticeAttempt(practiceId,studentId,attemptNumber,requestId,answers,correct,correctCount,score,createdAt)
      VALUES(1,1,1,'one','[]','[]',0,0,'2026-02-09 16:00:00'),(1,1,2,'two','[]','[]',0,0,'2026-02-09 17:00:00')`;
    const data = await (await timeline(request(2))).json();
    expect(data.unmarkedDays).toBe(5);
    expect(data.suggestions[0]).toMatchObject({ startDate: "2026-02-10", endDate: "2026-02-10", level: 3, count: 1 });
  });

  it("protects dates and ownership, rejects stale edits and keeps history when a stage is removed", async () => {
    expect((await save(request(2, { ...stage, endDate: "2026-02-30" }))).status).toBe(400);
    expect((await save(request(2, { ...stage, studentId: 2 }))).status).toBe(404);
    expect((await save(request(2, stage))).status).toBe(200);
    const { id, revision } = (await (await timeline(request(2))).json()).stages[0];
    const edit = { ...stage, id, revision, level: 2 };
    expect((await save(request(3, edit))).status).toBe(404);
    expect((await remove(request(3, edit, "", undefined, "DELETE"))).status).toBe(404);
    expect((await save(request(4, edit))).status).toBe(200);
    expect((await save(request(2, edit))).status).toBe(409);
    expect((await save(request(2, { ...edit, revision: 2 }))).status).toBe(200);
    expect((await remove(request(2, { ...edit, revision: 3 }, "", undefined, "DELETE"))).status).toBe(200);
    expect(await prisma.submission.count()).toBe(6);
  });

  it("guards inclusive endpoints and open ranges in both the API and SQLite", async () => {
    expect((await save(request(2, { ...stage, startDate: "2026-02-02", endDate: null }))).status).toBe(200);
    expect((await save(request(2, { ...stage, endDate: "2026-02-02" }))).status).toBe(409);
    expect((await save(request(2, stage))).status).toBe(200);
    await expect(prisma.$executeRaw`INSERT INTO StudentLearningStage(studentId,level,startDate,updatedAt) VALUES (1,3,'2026-03-01',0)`).rejects.toThrow("LEARNING_STAGE_OVERLAP");
    await expect(prisma.$executeRaw`UPDATE StudentLearningStage SET endDate='2026-02-02' WHERE startDate='2026-02-01'`).rejects.toThrow("LEARNING_STAGE_OVERLAP");
  });

  it("rejects non-staff, non-admin, and cross-origin writes", async () => {
    expect((await timeline(request(1))).status).toBe(403);
    expect((await save(request(1, stage))).status).toBe(403);
    expect((await labels(request(2))).status).toBe(403);
    expect((await review(request(2, { labels: [] }))).status).toBe(403);
    expect((await save(request(4, stage, "", "http://unrelated.test"))).status).toBe(403);
    expect((await review(request(4, {}, "", "http://unrelated.test"))).status).toBe(403);
  });

  it("lists whole and individual tags without answers and supports manual overrides", async () => {
    const [group] = await rows("type=objective&q=3");
    expect(group).toMatchObject({ itemNumber: 0, level: 3, state: "new" });
    expect((await review(request(4, { labels: [{ ...group, level: 4, topics: ["循环"] }] }))).status).toBe(200);
    const items = await rows();
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ itemNumber: 1, suggestedLevel: 4, suggestedTopics: ["数组"] });
    expect(items[1]).toMatchObject({ kind: "judge", itemNumber: 2, level: 4 });
    expect(JSON.stringify(items)).not.toContain("answer");
    expect((await review(request(4, { labels: items }))).status).toBe(200);
    expect(await rows()).toHaveLength(0);
    const [current] = await rows("type=items&state=reviewed");
    expect((await review(request(4, { labels: [{ ...current, level: 6, topics: [" 取余 ", "取余"] }] }))).status).toBe(200);
    expect((await rows("type=items&state=reviewed"))[0]).toMatchObject({ level: 6, topics: ["取余"], revision: 2 });
  });

  it("invalidates reordered items and rolls back duplicate or stale batches", async () => {
    const [a, b] = await rows();
    expect((await review(request(4, { labels: [a, a] }))).status).toBe(400);
    expect((await review(request(4, { labels: [{ ...a, itemNumber: 3 }] }))).status).toBe(409);
    expect((await review(request(4, { labels: [a] }))).status).toBe(200);
    expect((await review(request(4, { labels: [b, a] }))).status).toBe(409);
    expect(await rows()).toHaveLength(1);
    await prisma.$executeRaw`UPDATE Problem SET objectiveItems=${JSON.stringify([...objective].reverse())} WHERE id=3`;
    expect((await review(request(4, { labels: [b] }))).status).toBe(409);
    expect(await rows("type=items&state=reviewed")).toHaveLength(0);
    const stale = (await rows())[0];
    expect(stale).toMatchObject({ state: "stale", kind: "judge" });
    expect((await review(request(4, { labels: [stale] }))).status).toBe(200);
  });

  it("guards against archived problems, empty labels, and programming subitem forgery", async () => {
    const [p] = await rows("type=programming&q=4");
    expect((await review(request(4, { labels: [p] }))).status).toBe(400);
    const marked = { ...p, level: 2, topics: ["数学"] };
    expect((await review(request(4, { labels: [{ ...marked, itemNumber: 1 }] }))).status).toBe(409);
    await prisma.$executeRaw`UPDATE Problem SET archivedAt=0 WHERE id=4`;
    expect(await rows("type=programming&q=4")).toHaveLength(0);
    expect((await review(request(4, { labels: [marked] }))).status).toBe(409);
  });
});
