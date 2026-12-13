-- 独立客观题任务，既不产生 Submission，也不参加考试和奖励结算。
CREATE TABLE "ObjectivePractice" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "createdById" INTEGER,
  "createdByName" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "mode" TEXT NOT NULL CHECK ("mode" IN ('review', 'quiz')),
  "itemCount" INTEGER NOT NULL CHECK ("itemCount" BETWEEN 1 AND 100),
  "totalScore" INTEGER NOT NULL CHECK ("totalScore" > 0),
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueAt" DATETIME,
  "requestId" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "ObjectivePractice_creator_idx" ON "ObjectivePractice"("createdById", "id");

-- 题目版本在下发时冻结，学生接口只选出公开题面和本人的逐题结果。
CREATE TABLE "ObjectivePracticeItem" (
  "practiceId" INTEGER NOT NULL,
  "position" INTEGER NOT NULL CHECK ("position" BETWEEN 1 AND 100),
  "problemId" INTEGER,
  "problemTitle" TEXT NOT NULL,
  "itemNumber" INTEGER NOT NULL,
  "sourceSubmissionId" INTEGER,
  "sourceCaseIndex" INTEGER,
  "fingerprint" TEXT NOT NULL,
  "snapshotObjectiveItem" TEXT NOT NULL,
  PRIMARY KEY ("practiceId", "position"),
  FOREIGN KEY ("practiceId") REFERENCES "ObjectivePractice"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY ("sourceSubmissionId") REFERENCES "Submission"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "ObjectivePracticeItem_problem_idx" ON "ObjectivePracticeItem"("problemId");
CREATE INDEX "ObjectivePracticeItem_source_idx" ON "ObjectivePracticeItem"("sourceSubmissionId");

CREATE TABLE "ObjectivePracticeRecipient" (
  "practiceId" INTEGER NOT NULL,
  "studentId" INTEGER NOT NULL,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "correctCount" INTEGER NOT NULL DEFAULT 0,
  "score" INTEGER NOT NULL DEFAULT 0,
  "lastSubmittedAt" DATETIME,
  "completedAt" DATETIME,
  PRIMARY KEY ("practiceId", "studentId"),
  FOREIGN KEY ("practiceId") REFERENCES "ObjectivePractice"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ObjectivePracticeRecipient_student_idx" ON "ObjectivePracticeRecipient"("studentId", "completedAt", "practiceId");

CREATE TABLE "ObjectivePracticeAttempt" (
  "practiceId" INTEGER NOT NULL,
  "studentId" INTEGER NOT NULL,
  "attemptNumber" INTEGER NOT NULL CHECK ("attemptNumber" > 0),
  "requestId" TEXT NOT NULL,
  "answers" TEXT NOT NULL,
  "correct" TEXT NOT NULL,
  "correctCount" INTEGER NOT NULL,
  "score" INTEGER NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("practiceId", "studentId", "attemptNumber"),
  FOREIGN KEY ("practiceId", "studentId") REFERENCES "ObjectivePracticeRecipient"("practiceId", "studentId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ObjectivePractice_requestId_key" ON "ObjectivePractice"("requestId");
CREATE UNIQUE INDEX "ObjectivePracticeItem_practiceId_fingerprint_key" ON "ObjectivePracticeItem"("practiceId","fingerprint");
CREATE UNIQUE INDEX "ObjectivePracticeAttempt_practiceId_studentId_requestId_key" ON "ObjectivePracticeAttempt"("practiceId","studentId","requestId");
