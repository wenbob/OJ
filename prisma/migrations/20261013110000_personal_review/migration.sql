-- CreateTable
CREATE TABLE "ReviewPlan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" INTEGER NOT NULL,
    "problemId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "dueDate" TEXT NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 0,
    "roundVersion" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',
    "lastReceivedAt" DATETIME,
    "lastSubmissionId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReviewPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReviewPlan_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReviewAttempt" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "planId" INTEGER NOT NULL,
    "roundVersion" INTEGER NOT NULL,
    "submissionId" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewAttempt_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ReviewPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReviewAttempt_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ReviewPlan_userId_status_dueDate_id_idx" ON "ReviewPlan"("userId", "status", "dueDate", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewPlan_userId_problemId_key" ON "ReviewPlan"("userId", "problemId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewAttempt_submissionId_key" ON "ReviewAttempt"("submissionId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewAttempt_planId_roundVersion_key" ON "ReviewAttempt"("planId", "roundVersion");

-- Only the current latest failed result creates a suggestion, across both types
-- and exams. Previously solved historical failures are not all added.
WITH latest AS (
  SELECT s.userId,s.problemId,s.id,s.createdAt,s.status,
    ROW_NUMBER() OVER (PARTITION BY s.userId,s.problemId ORDER BY s.createdAt DESC,s.id DESC) AS position
  FROM Submission s JOIN User u ON u.id=s.userId AND u.role='student'
  JOIN Problem p ON p.id=s.problemId AND p.archivedAt IS NULL
)
INSERT INTO ReviewPlan (userId,problemId,dueDate,lastReceivedAt,lastSubmissionId,updatedAt)
SELECT userId,problemId,date('now','+8 hours'),createdAt,id,CURRENT_TIMESTAMP FROM latest
WHERE position=1 AND status!='Accepted';
