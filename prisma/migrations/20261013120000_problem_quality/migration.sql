-- CreateTable
CREATE TABLE "ProblemImportBatch" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "requestId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "administratorId" INTEGER,
    "administratorIdSnapshot" INTEGER NOT NULL,
    "administratorName" TEXT NOT NULL,
    "resultJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProblemImportBatch_administratorId_fkey" FOREIGN KEY ("administratorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ProblemChangeAudit" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "problemId" INTEGER NOT NULL,
    "administratorId" INTEGER,
    "administratorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "contentVersion" INTEGER NOT NULL,
    "beforeJson" TEXT,
    "afterJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProblemChangeAudit_administratorId_fkey" FOREIGN KEY ("administratorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ProblemChangeAudit_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ProblemQualityCheck" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "problemId" INTEGER NOT NULL,
    "administratorId" INTEGER,
    "administratorName" TEXT NOT NULL,
    "contentVersion" INTEGER NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "referenceHash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "passedCount" INTEGER NOT NULL,
    "totalCount" INTEGER NOT NULL,
    "runtimeMs" INTEGER NOT NULL,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProblemQualityCheck_administratorId_fkey" FOREIGN KEY ("administratorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ProblemQualityCheck_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Add nullable/defaulted metadata without rebuilding Problem or losing triggers.
ALTER TABLE "Problem" ADD COLUMN "source" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Problem" ADD COLUMN "contentFingerprint" TEXT;
ALTER TABLE "Problem" ADD COLUMN "contentVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Problem" ADD COLUMN "importBatchId" INTEGER REFERENCES "ProblemImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Problem_contentFingerprint_idx" ON "Problem"("contentFingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "ProblemImportBatch_requestId_key" ON "ProblemImportBatch"("requestId");

-- CreateIndex
CREATE INDEX "ProblemChangeAudit_problemId_createdAt_id_idx" ON "ProblemChangeAudit"("problemId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ProblemQualityCheck_problemId_createdAt_id_idx" ON "ProblemQualityCheck"("problemId", "createdAt", "id");
