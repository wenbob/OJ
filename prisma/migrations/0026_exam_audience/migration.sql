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
