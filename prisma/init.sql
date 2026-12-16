PRAGMA foreign_keys=OFF;
DROP TABLE IF EXISTS "LearningObservation";
DROP TABLE IF EXISTS "ObjectivePracticeAttempt";
DROP TABLE IF EXISTS "ObjectivePracticeRecipient";
DROP TABLE IF EXISTS "ObjectivePracticeItem";
DROP TABLE IF EXISTS "ObjectivePractice";
DROP TABLE IF EXISTS "ExamAudienceMember";
DROP TABLE IF EXISTS "ExamAudience";
DROP TABLE IF EXISTS "ProblemLearningLabel";
DROP TABLE IF EXISTS "StudentLearningStage";
DROP TABLE IF EXISTS "StudentPointAdjustment";

DROP TABLE IF EXISTS "AnnouncementRead";
DROP TABLE IF EXISTS "Announcement";

DROP TABLE IF EXISTS "PointReward";
DROP TABLE IF EXISTS "RewardChallenge";
DROP TABLE IF EXISTS "RewardDraw";

DROP TABLE IF EXISTS "FeedbackReply";
DROP TABLE IF EXISTS "FeedbackAttachment";
DROP TABLE IF EXISTS "Feedback";
DROP TABLE IF EXISTS "SubmissionCaseResult";
DROP TABLE IF EXISTS "Submission";
DROP TABLE IF EXISTS "LearningAssignmentProblem";
DROP TABLE IF EXISTS "LearningAssignment";
DROP TABLE IF EXISTS "LearningInsightSnapshot";
DROP TABLE IF EXISTS "ObjectiveAiExplanation";
DROP TABLE IF EXISTS "AiConversationTurn";
DROP TABLE IF EXISTS "AiConversation";
DROP TABLE IF EXISTS "ExamRecordResumeAudit";
DROP TABLE IF EXISTS "ExamArchiveAudit";
DROP TABLE IF EXISTS "ObjectiveExamAnswer";
DROP TABLE IF EXISTS "ExamRecord";
DROP TABLE IF EXISTS "ExamProblem";
DROP TABLE IF EXISTS "Exam";
DROP TABLE IF EXISTS "TestCase";
DROP TABLE IF EXISTS "ProblemCategoryOrder";
DROP TABLE IF EXISTS "Problem";
DROP TABLE IF EXISTS "StudentProfile";
DROP TABLE IF EXISTS "User";
DROP TABLE IF EXISTS "SystemSetting";

CREATE TABLE "User" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "username" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "sessionVersion" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

CREATE TRIGGER "User_keep_last_admin_on_delete"
BEFORE DELETE ON "User"
FOR EACH ROW
WHEN OLD."role" = 'admin'
  AND (SELECT COUNT(*) FROM "User" WHERE "role" = 'admin') <= 1
BEGIN
  SELECT RAISE(ABORT, 'LAST_ADMIN_REQUIRED');
END;

CREATE TRIGGER "User_keep_last_admin_on_role_update"
BEFORE UPDATE OF "role" ON "User"
FOR EACH ROW
WHEN OLD."role" = 'admin'
  AND NEW."role" <> 'admin'
  AND (SELECT COUNT(*) FROM "User" WHERE "role" = 'admin') <= 1
BEGIN
  SELECT RAISE(ABORT, 'LAST_ADMIN_REQUIRED');
END;

CREATE TABLE "StudentProfile" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "userId" INTEGER NOT NULL,
  "customTitle" TEXT,
  "aiAccessEnabled" BOOLEAN NOT NULL DEFAULT false,
  "objectiveAiAccessEnabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "StudentProfile_userId_key" ON "StudentProfile"("userId");

CREATE TABLE "Problem" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "inputDescription" TEXT NOT NULL,
  "outputDescription" TEXT NOT NULL,
  "sampleInput" TEXT NOT NULL,
  "sampleOutput" TEXT NOT NULL,
  "dataRange" TEXT,
  "difficulty" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "problemType" TEXT NOT NULL DEFAULT 'programming',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "objectiveItems" TEXT,
  "archivedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "Problem_problemType_category_idx" ON "Problem"("problemType", "category");
CREATE INDEX "Problem_archivedAt_problemType_category_idx" ON "Problem"("archivedAt", "problemType", "category");
CREATE INDEX "Problem_archivedAt_problemType_sortOrder_id_idx" ON "Problem"("archivedAt", "problemType", "sortOrder", "id");

CREATE TABLE "ObjectiveAiExplanation" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "problemId" INTEGER NOT NULL,
  "itemIndex" INTEGER NOT NULL,
  "sourceHash" TEXT NOT NULL,
  "providerFingerprint" TEXT NOT NULL,
  "correctAnswer" TEXT NOT NULL,
  "explanationJson" TEXT NOT NULL,
  "model" TEXT,
  "promptTokens" INTEGER,
  "completionTokens" INTEGER,
  "totalTokens" INTEGER,
  "generatedById" INTEGER,
  "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ObjectiveAiExplanation_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ObjectiveAiExplanation_generatedById_fkey" FOREIGN KEY ("generatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ObjectiveAiExplanation_problemId_itemIndex_key" ON "ObjectiveAiExplanation"("problemId", "itemIndex");
CREATE INDEX "ObjectiveAiExplanation_problemId_generatedAt_idx" ON "ObjectiveAiExplanation"("problemId", "generatedAt");
CREATE INDEX "ObjectiveAiExplanation_generatedById_generatedAt_idx" ON "ObjectiveAiExplanation"("generatedById", "generatedAt");

CREATE TABLE "ProblemCategoryOrder" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "problemType" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "ProblemCategoryOrder_problemType_category_key" ON "ProblemCategoryOrder"("problemType", "category");
CREATE INDEX "ProblemCategoryOrder_problemType_sortOrder_idx" ON "ProblemCategoryOrder"("problemType", "sortOrder");

CREATE TABLE "Exam" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "durationMin" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "examType" TEXT NOT NULL DEFAULT 'programming',
  "aiEnabled" BOOLEAN NOT NULL DEFAULT false,
  "createdById" INTEGER,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" DATETIME,
  CONSTRAINT "Exam_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "Exam_examType_status_idx" ON "Exam"("examType", "status");
CREATE INDEX "Exam_createdById_createdAt_idx" ON "Exam"("createdById", "createdAt");

CREATE TABLE "AiConversation" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "studentId" INTEGER NOT NULL,
  "problemId" INTEGER,
  "examId" INTEGER,
  "clientConversationId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "problemTitle" TEXT NOT NULL,
  "examTitle" TEXT,
  "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastMessageAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiConversation_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AiConversation_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AiConversation_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AiConversation_clientConversationId_key" ON "AiConversation"("clientConversationId");
CREATE INDEX "AiConversation_studentId_lastMessageAt_idx" ON "AiConversation"("studentId", "lastMessageAt");
CREATE INDEX "AiConversation_problemId_lastMessageAt_idx" ON "AiConversation"("problemId", "lastMessageAt");
CREATE INDEX "AiConversation_examId_lastMessageAt_idx" ON "AiConversation"("examId", "lastMessageAt");
CREATE INDEX "AiConversation_lastMessageAt_idx" ON "AiConversation"("lastMessageAt");

CREATE TABLE "AiConversationTurn" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "conversationId" INTEGER NOT NULL,
  "requestId" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "aiProfile" TEXT NOT NULL DEFAULT 'programming',
  "objectiveItemIndex" INTEGER,
  "userContent" TEXT NOT NULL,
  "assistantContent" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "errorMessage" TEXT,
  "latencyMs" INTEGER,
  "providerCallCount" INTEGER NOT NULL DEFAULT 0,
  "model" TEXT,
  "promptTokens" INTEGER,
  "completionTokens" INTEGER,
  "totalTokens" INTEGER,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" DATETIME,
  CONSTRAINT "AiConversationTurn_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AiConversationTurn_requestId_key" ON "AiConversationTurn"("requestId");
CREATE INDEX "AiConversationTurn_conversationId_createdAt_idx" ON "AiConversationTurn"("conversationId", "createdAt");
CREATE INDEX "AiConversationTurn_status_createdAt_idx" ON "AiConversationTurn"("status", "createdAt");
CREATE INDEX "AiConversationTurn_createdAt_idx" ON "AiConversationTurn"("createdAt");

CREATE TABLE "TestCase" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "problemId" INTEGER NOT NULL,
  "input" TEXT NOT NULL,
  "output" TEXT NOT NULL,
  "isSample" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TestCase_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ExamProblem" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "examId" INTEGER NOT NULL,
  "problemId" INTEGER NOT NULL,
  "order" INTEGER NOT NULL DEFAULT 0,
  "score" INTEGER NOT NULL DEFAULT 100,
  "snapshotTitle" TEXT,
  "snapshotProblemType" TEXT,
  "snapshotObjectiveItems" TEXT,
  "snapshotScore" INTEGER,
  "snapshotAt" DATETIME,
  CONSTRAINT "ExamProblem_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ExamProblem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ExamProblem_examId_problemId_key" ON "ExamProblem"("examId", "problemId");
CREATE INDEX "ExamProblem_examId_order_idx" ON "ExamProblem"("examId", "order");

CREATE TABLE "LearningAssignment" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "studentId" INTEGER NOT NULL,
  "createdById" INTEGER,
  "title" TEXT NOT NULL,
  "note" TEXT,
  "dueAt" DATETIME,
  "status" TEXT NOT NULL DEFAULT 'active',
  "archivedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningAssignment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LearningAssignment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "LearningAssignment_studentId_status_createdAt_idx" ON "LearningAssignment"("studentId", "status", "createdAt");
CREATE INDEX "LearningAssignment_createdById_createdAt_idx" ON "LearningAssignment"("createdById", "createdAt");

CREATE TABLE "LearningAssignmentProblem" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "assignmentId" INTEGER NOT NULL,
  "problemId" INTEGER,
  "order" INTEGER NOT NULL DEFAULT 0,
  "problemTitle" TEXT NOT NULL,
  "problemCategory" TEXT NOT NULL,
  "problemDifficulty" TEXT NOT NULL,
  "completedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningAssignmentProblem_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "LearningAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LearningAssignmentProblem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LearningAssignmentProblem_assignmentId_problemId_key" ON "LearningAssignmentProblem"("assignmentId", "problemId");
CREATE INDEX "LearningAssignmentProblem_assignmentId_order_idx" ON "LearningAssignmentProblem"("assignmentId", "order");
CREATE INDEX "LearningAssignmentProblem_problemId_idx" ON "LearningAssignmentProblem"("problemId");

CREATE TABLE "LearningInsightSnapshot" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "studentId" INTEGER NOT NULL,
  "window" TEXT NOT NULL,
  "inputHash" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearningInsightSnapshot_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LearningInsightSnapshot_studentId_window_key" ON "LearningInsightSnapshot"("studentId", "window");
CREATE INDEX "LearningInsightSnapshot_studentId_generatedAt_idx" ON "LearningInsightSnapshot"("studentId", "generatedAt");

CREATE TABLE "Submission" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "userId" INTEGER NOT NULL,
  "problemId" INTEGER NOT NULL,
  "examId" INTEGER,
  "learningAssignmentId" INTEGER,
  "submissionType" TEXT NOT NULL DEFAULT 'practice',
  "code" TEXT NOT NULL,
  "language" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "passedCount" INTEGER NOT NULL DEFAULT 0,
  "totalCount" INTEGER NOT NULL DEFAULT 0,
  "runtimeMs" INTEGER NOT NULL DEFAULT 0,
  "errorMessage" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Submission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Submission_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Submission_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Submission_learningAssignmentId_fkey" FOREIGN KEY ("learningAssignmentId") REFERENCES "LearningAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "Submission_userId_createdAt_idx" ON "Submission"("userId", "createdAt");
CREATE INDEX "Submission_userId_problemId_createdAt_idx" ON "Submission"("userId", "problemId", "createdAt");
CREATE INDEX "Submission_problemId_createdAt_idx" ON "Submission"("problemId", "createdAt");
CREATE INDEX "Submission_createdAt_idx" ON "Submission"("createdAt");
CREATE INDEX "Submission_submissionType_userId_createdAt_idx" ON "Submission"("submissionType", "userId", "createdAt");
CREATE INDEX "Submission_status_userId_problemId_idx" ON "Submission"("status", "userId", "problemId");
CREATE INDEX "Submission_submissionType_createdAt_idx" ON "Submission"("submissionType", "createdAt");
CREATE INDEX "Submission_examId_userId_problemId_idx" ON "Submission"("examId", "userId", "problemId");
CREATE INDEX "Submission_learningAssignmentId_userId_problemId_idx" ON "Submission"("learningAssignmentId", "userId", "problemId");

CREATE TABLE "SubmissionCaseResult" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "submissionId" INTEGER NOT NULL,
  "caseIndex" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "input" TEXT NOT NULL,
  "expectedOutput" TEXT NOT NULL,
  "actualOutput" TEXT,
  "runtimeMs" INTEGER,
  "errorMessage" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubmissionCaseResult_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "SubmissionCaseResult_submissionId_caseIndex_idx" ON "SubmissionCaseResult"("submissionId", "caseIndex");

CREATE TABLE "ExamRecord" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "examId" INTEGER NOT NULL,
  "userId" INTEGER NOT NULL,
  "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submittedAt" DATETIME,
  "status" TEXT NOT NULL DEFAULT 'in_progress',
  "totalScore" INTEGER,
  "resumeLoginAllowed" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "ExamRecord_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ExamRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ExamRecord_examId_userId_key" ON "ExamRecord"("examId", "userId");
CREATE INDEX "ExamRecord_userId_status_idx" ON "ExamRecord"("userId", "status");
CREATE INDEX "ExamRecord_examId_status_idx" ON "ExamRecord"("examId", "status");

CREATE TABLE "ObjectiveExamAnswer" (
  "examRecordId" INTEGER NOT NULL,
  "problemId" INTEGER NOT NULL,
  "code" TEXT NOT NULL,
  "savedAt" DATETIME NOT NULL,
  PRIMARY KEY ("examRecordId", "problemId"),
  CONSTRAINT "ObjectiveExamAnswer_examRecordId_fkey" FOREIGN KEY ("examRecordId") REFERENCES "ExamRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ExamRecordResumeAudit" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "examRecordId" INTEGER NOT NULL,
  "operatorId" INTEGER,
  "operatorUsername" TEXT NOT NULL,
  "operatorRole" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExamRecordResumeAudit_examRecordId_fkey" FOREIGN KEY ("examRecordId") REFERENCES "ExamRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ExamRecordResumeAudit_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "ExamRecordResumeAudit_examRecordId_createdAt_idx" ON "ExamRecordResumeAudit"("examRecordId", "createdAt");
CREATE INDEX "ExamRecordResumeAudit_operatorId_createdAt_idx" ON "ExamRecordResumeAudit"("operatorId", "createdAt");

CREATE TABLE "SystemSetting" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "key" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "SystemSetting_key_key" ON "SystemSetting"("key");

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiPracticeEnabled', 'false', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveExplanationEnabled', 'false', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiProvider', 'deepseek', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiBaseUrl', 'https://api.deepseek.com', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiModel', 'deepseek-v4-pro', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiThinkingMode', 'enabled', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiCustomThinkingProtocol', 'none', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveProvider', 'deepseek', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveBaseUrl', 'https://api.deepseek.com', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveModel', 'deepseek-v4-pro', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveThinkingMode', 'enabled', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveCustomThinkingProtocol', 'none', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiProgrammingStudentCooldownSeconds', '20', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiProgrammingTeacherCooldownSeconds', '30', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiProgrammingAdminCooldownSeconds', '30', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveTeacherCooldownSeconds', '30', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveAdminCooldownSeconds', '30', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveStudentCooldownSeconds', '30', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiStudentObjectiveExplanationEnabled', 'false', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiStaffProgrammingAssistEnabled', 'false', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiProgrammingOverviewPrompt', '帮助学生理解这道题，不读取或猜测学生代码。

请按三个部分回答：
题目分析：用 2 到 4 句讲清楚输入是什么、要找到什么、最后输出什么。
解题步骤：根据题目难度决定 3 到 6 步，每一步用“第一步、第二步……”开头，讲清楚具体要想什么、比较什么、记录什么。
小提醒：最后只提醒一个最容易错的地方。', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiProgrammingNextStepPrompt', '根据当前题目和学生已经写好的代码，只告诉学生现在最应该完成的一个小步骤。

先用一句话说学生已经做到哪里，再用 2 到 4 句说明下一步要检查、比较、记录或补充什么。不要继续讲后面的完整解法。', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiProgrammingCodeReviewPrompt', '检查学生当前代码。

最多指出三个真正影响结果的问题。每个问题必须说清楚“第几行、哪里不对、为什么会出问题、学生应该检查什么”。只允许说行号和自然语言问题，不要复述该行源码、变量表达式或正确写法。如果暂时看不出错误，就说明已经完成了什么，并只给下一项检查方向。', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiProgrammingQuestionPrompt', '先判断学生本次问题是否与当前题目、当前代码或当前解法直接相关。

如果无关，只能原样返回系统规定的无关问题回复。如果相关，就结合当前代码和历史对话回答学生现在问的这一小点。只回答当前这一问，不扩展成完整解法。', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiObjectiveExplanationPrompt', '请使用简短、清楚、适合学生阅读的中文解释这道选择判断题。

先说明整体判断思路，再按原顺序解释每个选项：正确项说明为什么正确，错误项逐一指出错在哪里。最后用一句容易记住的话总结知识点。专业术语首次出现时要顺手解释。允许少量 Markdown、行内代码和 LaTeX，但不要使用表格。', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('browserTitle', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('browserIcon', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('icpRecordNumber', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('publicSecurityRecordNumber', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('publicSecurityRecordIcon', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
VALUES ('aiConversationRetentionDays', '180', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

CREATE TABLE "Feedback" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "authorId" INTEGER,
  "authorUsername" TEXT NOT NULL,
  "authorRole" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Feedback_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "FeedbackAttachment" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "feedbackId" INTEGER NOT NULL,
  "position" INTEGER NOT NULL,
  "mimeType" TEXT NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "data" BLOB NOT NULL,
  CONSTRAINT "FeedbackAttachment_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "FeedbackReply" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "feedbackId" INTEGER NOT NULL,
  "administratorId" INTEGER,
  "administratorUsername" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeedbackReply_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "Feedback" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FeedbackReply_administratorId_fkey" FOREIGN KEY ("administratorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "Feedback_authorId_createdAt_id_idx" ON "Feedback"("authorId", "createdAt", "id");
CREATE INDEX "Feedback_status_createdAt_id_idx" ON "Feedback"("status", "createdAt", "id");
CREATE UNIQUE INDEX "FeedbackAttachment_feedbackId_position_key" ON "FeedbackAttachment"("feedbackId", "position");
CREATE INDEX "FeedbackReply_feedbackId_createdAt_id_idx" ON "FeedbackReply"("feedbackId", "createdAt", "id");
CREATE INDEX "FeedbackReply_administratorId_idx" ON "FeedbackReply"("administratorId");

CREATE TABLE "RewardDraw" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "userId" INTEGER NOT NULL,
  "sourceProblemId" INTEGER NOT NULL,
  "sourceSubmissionId" INTEGER NOT NULL,
  "problemTitle" TEXT NOT NULL,
  "problemType" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "minPoints" INTEGER NOT NULL CHECK ("minPoints" > 0),
  "maxPoints" INTEGER NOT NULL CHECK ("maxPoints" >= "minPoints"),
  "amount" INTEGER CHECK ("amount" >= "minPoints" AND "amount" <= "maxPoints"),
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "drawnAt" DATETIME,
  "offerExpiresAt" DATETIME,
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RewardDraw_sourceSubmissionId_key" ON "RewardDraw"("sourceSubmissionId");
CREATE UNIQUE INDEX "RewardDraw_userId_sourceProblemId_key" ON "RewardDraw"("userId", "sourceProblemId");
CREATE INDEX "RewardDraw_userId_createdAt_id_idx" ON "RewardDraw"("userId", "createdAt", "id");
CREATE TABLE "RewardChallenge" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "userId" INTEGER NOT NULL,
  "rewardId" INTEGER NOT NULL,
  "targetProblemId" INTEGER NOT NULL,
  "targetTitle" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active' CHECK ("status" IN ('active','expired','cancelled','completed')),
  "acceptedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" DATETIME NOT NULL,
  "completedAt" DATETIME,
  "completedSubmissionId" INTEGER,
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("rewardId") REFERENCES "RewardDraw"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RewardChallenge_one_active_per_user" ON "RewardChallenge"("userId") WHERE "status" = 'active';
CREATE INDEX "RewardChallenge_userId_targetProblemId_status_idx" ON "RewardChallenge"("userId", "targetProblemId", "status");
CREATE INDEX "RewardChallenge_rewardId_id_idx" ON "RewardChallenge"("rewardId", "id");
CREATE TABLE "PointReward" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "userId" INTEGER NOT NULL,
  "rewardId" INTEGER NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('draw','double')),
  "amount" INTEGER NOT NULL CHECK ("amount" > 0),
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("rewardId") REFERENCES "RewardDraw"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PointReward_rewardId_kind_key" ON "PointReward"("rewardId", "kind");
CREATE INDEX "PointReward_userId_idx" ON "PointReward"("userId");
INSERT OR IGNORE INTO "SystemSetting" ("key", "value") VALUES ('rewardsEnabled', 'true'), ('rewardMinPoints', '1'), ('rewardMaxPoints', '10');

CREATE TABLE "Announcement" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "title" TEXT NOT NULL CHECK(length("title") BETWEEN 1 AND 100),
  "body" TEXT NOT NULL CHECK(length("body") BETWEEN 1 AND 5000),
  "publishedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "withdrawnAt" DATETIME,
  "publisherId" INTEGER,
  "publisherName" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  CONSTRAINT "Announcement_publisherId_fkey" FOREIGN KEY ("publisherId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Announcement_requestId_key" ON "Announcement"("requestId");
CREATE INDEX "Announcement_withdrawnAt_publishedAt_id_idx" ON "Announcement"("withdrawnAt", "publishedAt", "id");
CREATE TABLE "AnnouncementRead" (
  "announcementId" INTEGER NOT NULL,
  "userId" INTEGER NOT NULL,
  "readAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("announcementId", "userId"),
  CONSTRAINT "AnnouncementRead_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AnnouncementRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AnnouncementRead_userId_idx" ON "AnnouncementRead"("userId");

CREATE TABLE "StudentPointAdjustment" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "studentId" INTEGER,
  "studentIdSnapshot" INTEGER NOT NULL,
  "studentUsername" TEXT NOT NULL,
  "administratorId" INTEGER,
  "administratorIdSnapshot" INTEGER NOT NULL,
  "administratorUsername" TEXT NOT NULL,
  "mode" TEXT NOT NULL CHECK ("mode" IN ('add', 'deduct', 'set')),
  "inputPoints" INTEGER NOT NULL CHECK ("inputPoints" >= 0 AND ("mode" = 'set' OR "inputPoints" > 0)),
  "amount" INTEGER NOT NULL CHECK ("amount" != 0),
  "beforePoints" INTEGER NOT NULL CHECK ("beforePoints" >= 0),
  "afterPoints" INTEGER NOT NULL CHECK ("afterPoints" >= 0 AND "afterPoints" = "beforePoints" + "amount"),
  "reason" TEXT NOT NULL CHECK (length(trim("reason")) BETWEEN 1 AND 200),
  "requestId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentPointAdjustment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "StudentPointAdjustment_administratorId_fkey" FOREIGN KEY ("administratorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StudentPointAdjustment_requestId_key" ON "StudentPointAdjustment"("requestId");
CREATE INDEX "StudentPointAdjustment_studentId_idx" ON "StudentPointAdjustment"("studentId");
CREATE INDEX "StudentPointAdjustment_createdAt_id_idx" ON "StudentPointAdjustment"("createdAt", "id");
CREATE INDEX "StudentPointAdjustment_studentIdSnapshot_createdAt_id_idx" ON "StudentPointAdjustment"("studentIdSnapshot", "createdAt", "id");
CREATE INDEX "StudentPointAdjustment_mode_createdAt_id_idx" ON "StudentPointAdjustment"("mode", "createdAt", "id");
INSERT OR IGNORE INTO "SystemSetting" ("key", "value") VALUES ('__ladderTierConfig', '{"revision":"0","minPoints":[0,65,130,260,455,715,1040,1560]}');
CREATE INDEX "Exam_archivedAt_status_createdAt_idx" ON "Exam"("archivedAt", "status", "createdAt");

CREATE TABLE "ExamArchiveAudit" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "examId" INTEGER NOT NULL,
  "action" TEXT NOT NULL CHECK ("action" IN ('archive', 'restore')),
  "operatorId" INTEGER,
  "operatorUsername" TEXT NOT NULL,
  "operatorRole" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "ExamArchiveAudit_examId_createdAt_id_idx" ON "ExamArchiveAudit"("examId", "createdAt", "id");

-- Keep historical records and submission links even if another caller bypasses the API.
CREATE TRIGGER "Exam_delete_history_guard"
BEFORE DELETE ON "Exam"
WHEN OLD."status" <> 'draft' OR OLD."archivedAt" IS NOT NULL
  OR EXISTS (SELECT 1 FROM "ExamRecord" WHERE "examId" = OLD."id")
  OR EXISTS (SELECT 1 FROM "Submission" WHERE "examId" = OLD."id")
  OR EXISTS (SELECT 1 FROM "AiConversation" WHERE "examId" = OLD."id")
  OR EXISTS (SELECT 1 FROM "ExamArchiveAudit" WHERE "examId" = OLD."id")
BEGIN
  SELECT RAISE(ABORT, 'EXAM_HISTORY_REQUIRED');
END;

CREATE TRIGGER "Exam_archive_state_guard"
BEFORE UPDATE OF "archivedAt", "status" ON "Exam"
WHEN NEW."archivedAt" IS NOT NULL AND NEW."status" <> 'ended'
BEGIN
  SELECT RAISE(ABORT, 'EXAM_ARCHIVE_REQUIRES_ENDED');
END;

CREATE TRIGGER "Exam_ended_state_guard"
BEFORE UPDATE OF "status" ON "Exam"
WHEN OLD."status" = 'ended' AND NEW."status" <> 'ended'
BEGIN
  SELECT RAISE(ABORT, 'EXAM_ENDED_IMMUTABLE');
END;

-- Dates are inclusive calendar days in Asia/Shanghai. An open end covers future days.
CREATE TABLE "StudentLearningStage" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "studentId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "level" INTEGER NOT NULL CHECK ("level" BETWEEN 1 AND 8),
  "startDate" TEXT NOT NULL CHECK (date("startDate", '+0 days') IS "startDate"),
  "endDate" TEXT CHECK ("endDate" IS NULL OR (date("endDate", '+0 days') IS "endDate" AND "startDate" <= "endDate")),
  "createdById" INTEGER REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" BIGINT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX "StudentLearningStage_studentId_startDate_idx" ON "StudentLearningStage"("studentId","startDate");

CREATE TRIGGER "StudentLearningStage_insert_guard"
BEFORE INSERT ON "StudentLearningStage"
WHEN EXISTS (
  SELECT 1 FROM "StudentLearningStage" s WHERE s."studentId" = NEW."studentId"
    AND (s."endDate" IS NULL OR s."endDate" >= NEW."startDate")
    AND (NEW."endDate" IS NULL OR NEW."endDate" >= s."startDate")
)
BEGIN
  SELECT RAISE(ABORT, 'LEARNING_STAGE_OVERLAP');
END;

CREATE TRIGGER "StudentLearningStage_update_guard"
BEFORE UPDATE OF "studentId", "startDate", "endDate" ON "StudentLearningStage"
WHEN EXISTS (
  SELECT 1 FROM "StudentLearningStage" s WHERE s."studentId" = NEW."studentId" AND s."id" <> OLD."id"
    AND (s."endDate" IS NULL OR s."endDate" >= NEW."startDate")
    AND (NEW."endDate" IS NULL OR NEW."endDate" >= s."startDate")
)
BEGIN
  SELECT RAISE(ABORT, 'LEARNING_STAGE_OVERLAP');
END;

-- itemNumber=0 labels the whole problem. Objective items are numbered from one.
CREATE TABLE "ProblemLearningLabel" (
  "problemId" INTEGER NOT NULL REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "itemNumber" INTEGER NOT NULL CHECK ("itemNumber" >= 0),
  "level" INTEGER CHECK ("level" BETWEEN 1 AND 8),
  "topics" TEXT NOT NULL DEFAULT '[]' CHECK (json_valid("topics") AND json_type("topics") = 'array'),
  "createdById" INTEGER REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "updatedAt" BIGINT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "stale" INTEGER NOT NULL DEFAULT 0 CHECK ("stale" IN (0,1)),
  PRIMARY KEY ("problemId", "itemNumber")
);

-- A previously reviewed item must not follow a new question at the same index.
CREATE TRIGGER "ProblemLearningLabel_content_guard"
AFTER UPDATE OF "title", "description", "problemType", "category", "difficulty", "objectiveItems" ON "Problem"
WHEN NEW."title" IS NOT OLD."title" OR NEW."description" IS NOT OLD."description"
  OR NEW."problemType" IS NOT OLD."problemType" OR NEW."category" IS NOT OLD."category"
  OR NEW."difficulty" IS NOT OLD."difficulty" OR NEW."objectiveItems" IS NOT OLD."objectiveItems"
BEGIN
  UPDATE "ProblemLearningLabel" SET "stale" = 1, "revision" = "revision" + 1 WHERE "problemId" = NEW."id";
END;

-- Existing exams without a row remain open to all students. Never infer
-- "all" from an empty roster: account removal may delete the last member.
CREATE TABLE "ExamAudience" (
    "examId" INTEGER NOT NULL PRIMARY KEY,
    "restricted" BOOLEAN NOT NULL DEFAULT true,
    "revision" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "ExamAudience_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ExamAudienceMember" (
    "examId" INTEGER NOT NULL,
    "studentId" INTEGER NOT NULL,
    PRIMARY KEY ("examId", "studentId"),
    CONSTRAINT "ExamAudienceMember_examId_fkey" FOREIGN KEY ("examId") REFERENCES "ExamAudience" ("examId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamAudienceMember_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ExamAudienceMember_studentId_examId_idx" ON "ExamAudienceMember"("studentId", "examId");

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

-- Each note belongs to one exact attempt. A student can read only their own reflection.
CREATE TABLE "LearningObservation" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "studentId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "authorId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "submissionId" INTEGER NOT NULL REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "itemNumber" INTEGER NOT NULL DEFAULT 0 CHECK ("itemNumber" >= 0),
  "kind" TEXT NOT NULL CHECK ("kind" IN ('reflection','diagnosis')),
  "reason" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "updatedAt" BIGINT NOT NULL
);
CREATE INDEX "LearningObservation_student_idx" ON "LearningObservation"("studentId", "submissionId", "itemNumber");
CREATE UNIQUE INDEX "LearningObservation_submissionId_itemNumber_authorId_kind_key" ON "LearningObservation"("submissionId","itemNumber","authorId","kind");

PRAGMA foreign_keys=ON;
