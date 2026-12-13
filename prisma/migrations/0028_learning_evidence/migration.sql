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
