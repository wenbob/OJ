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
