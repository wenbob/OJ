import { afterAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "oj-history-insight-"));
  const file = path.join(dir, "test.db");
  const db = new DatabaseSync(file);
  db.exec(readFileSync(path.resolve("prisma/init.sql"), "utf8"));
  const start = Date.parse("2026-05-01T00:00:00+08:00");
  db.exec(`INSERT INTO User(id,username,passwordHash,role) VALUES
      (1,'username-secret','fixture','student'), (2,'teacher','fixture','teacher'),
      (3,'admin','fixture','admin'), (4,'other','fixture','student');
    INSERT INTO Problem(id,title,description,inputDescription,outputDescription,sampleInput,sampleOutput,difficulty,category,problemType) VALUES
      (1,'编程题标题','题面内容','','','','','普通','一级真题','programming'),
      (2,'客观题标题','题面内容','','','','','普通','一级真题','objective');
    INSERT INTO Submission(id,userId,problemId,code,language,status,createdAt,errorMessage) VALUES
      (1,1,1,'int main','C++','Wrong Answer',${start-2},'内部错误'),
      (2,1,1,'int main','C++','Accepted',${start-1},''),
      (3,1,1,'int main','C++','Wrong Answer',${start},'内部错误'),
      (4,1,1,'int main','C++','Wrong Answer',${start+1},'内部错误'),
      (5,1,2,'B','objective','Wrong Answer',${start+2},''),
      (6,4,1,'int main','C++','Wrong Answer',${start+3},'内部错误');
    INSERT INTO SubmissionCaseResult(submissionId,caseIndex,status,input,expectedOutput,actualOutput) VALUES
      (5,1,'Wrong Answer','小题题干'||char(10)||'A. 正确'||char(10)||'B. 错误','A','B'),
      (5,2,'Wrong Answer','小题题干','A',''),
      (5,3,'Wrong Answer','小题题干','A','无效');
    INSERT INTO LearningObservation(studentId,authorId,submissionId,itemNumber,kind,reason,note,updatedAt) VALUES
      (1,2,1,0,'diagnosis','审题','内部笔记',1),
      (1,1,3,0,'reflection','思路不清','学生自己的笔记',1),
      (1,2,3,0,'diagnosis','条件判断','内部笔记',1),
      (1,2,4,0,'diagnosis','未审核的自定义错因','内部笔记',1),
      (1,3,5,1,'diagnosis','概念理解','内部笔记',1),
      (1,2,5,1,'diagnosis','概念理解','内部笔记',1),
      (1,1,5,2,'diagnosis','数组下标','越权自填',1),
      (4,2,6,0,'diagnosis','循环边界','无关学生',1);`);
  db.close();
  return { dir, url: `file:${file.replaceAll("\\", "/")}`, now: start + 6 * 86_400_000 };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasources: { db: { url: fixture.url } } }) };
});
import { prisma } from "./prisma";
import { getTeacherHistoryCategories } from "./teacherHistoryInsight";

afterAll(async () => {
  await prisma.$disconnect();
  const { rmSync } = await import("node:fs");
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe("teacher history insight", () => {
  it("separates objective blanks from mistakes, keeps prior AC evidence, and exposes only staff preset counts", async () => {
    const recent = await getTeacherHistoryCategories(1, "7d", prisma, fixture.now);
    expect(recent).toEqual([
      { category: "一级真题", type: "objective", wrong: 1, relapse: 0, repeated: 0, blank: 1,
        diagnoses: [{ reason: "概念理解", count: 2 }] },
      { category: "一级真题", type: "programming", wrong: 1, relapse: 1, repeated: 0, blank: 0,
        diagnoses: [{ reason: "条件判断", count: 1 }] },
    ]);
    const all = await getTeacherHistoryCategories(1, "all", prisma, fixture.now);
    expect(all?.[1]).toMatchObject({ repeated: 1, diagnoses: [{ reason: "审题", count: 1 }, { reason: "条件判断", count: 1 }] });
    expect(await getTeacherHistoryCategories(1, "30d", prisma, fixture.now)).toEqual(all);
  });

  it("skips empty histories and never accepts an unscoped student", async () => {
    expect(await getTeacherHistoryCategories(1, "7d", prisma, fixture.now + 86_400_000)).toBeUndefined();
    expect(await getTeacherHistoryCategories(0, "all", prisma, fixture.now)).toBeUndefined();
  });
});
