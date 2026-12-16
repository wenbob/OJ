CREATE TABLE "ObjectiveExamAnswer" (
  "examRecordId" INTEGER NOT NULL,
  "problemId" INTEGER NOT NULL,
  "code" TEXT NOT NULL,
  "savedAt" DATETIME NOT NULL,
  PRIMARY KEY ("examRecordId", "problemId"),
  CONSTRAINT "ObjectiveExamAnswer_examRecordId_fkey" FOREIGN KEY ("examRecordId") REFERENCES "ExamRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
