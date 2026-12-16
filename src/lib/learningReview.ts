import { Prisma } from "@prisma/client";
import { accessibleAttempt } from "./archiveAudience";
import { asNumbers, timeMs } from "./learningArchive";
import type { ProblemType } from "./objectiveProblem";
import { buildPaginationMeta, readPaginationFromObject } from "./pagination";
import { prisma } from "./prisma";

const { sql } = Prisma;
type ReviewDb = Pick<Prisma.TransactionClient, "$queryRaw">;
export type LearningReviewStatus = "pending" | "revisit" | "conquered";
type ReviewFilter = {
  category?: string;
  problemType?: ProblemType;
  status?: LearningReviewStatus | "all";
  page?: number;
  pageSize?: number;
};

type ReviewCounts = {
  acceptedProblemCount: number;
  attemptedProblemCount: number;
  conqueredProblemCount: number;
  mistakeProblemCount: number;
  pendingProblemCount: number;
  revisitProblemCount: number;
  totalFailedAttemptCount: number;
};

type CategoryRow = ReviewCounts & {
  category: string;
  problemType: ProblemType;
};

type ReviewRow = {
  problemId: number;
  category: string;
  problemType: ProblemType;
  difficulty: string;
  title: string;
  attemptCount: number;
  failedAttemptCount: number;
  firstAcceptedAt: number | string | null;
  latestStatus: string;
  latestSubmissionId: number;
  latestSubmissionType: string;
  latestSubmittedAt: number;
  resumeSubmissionId: number | string | null;
  status: LearningReviewStatus;
};

// The review book counts whole problems, including objective groups. The
// archive handles individual questions and standalone quizzes separately.
// Use the same clock, tie-breaker and exam audience as the archive.
function reviewFacts(userId: number) {
  return sql`WITH attempts AS (
    SELECT s.problemId, COUNT(*) attemptCount,
      COUNT(*) FILTER (WHERE s.status <> 'Accepted') failedAttemptCount,
      MIN(${timeMs(sql`s.createdAt`)}) FILTER (WHERE s.status = 'Accepted') firstAcceptedAt
    FROM Submission s
    WHERE s.userId = ${userId} AND ${accessibleAttempt}
    GROUP BY s.problemId
  ), facts AS (
    SELECT a.*, p.problemType, COALESCE(NULLIF(TRIM(p.category), ''), '未分类') category,
      latest.id latestSubmissionId, latest.status latestStatus,
      latest.submissionType latestSubmissionType, ${timeMs(sql`latest.createdAt`)} latestSubmittedAt,
      CASE WHEN a.firstAcceptedAt IS NULL THEN 'pending'
           WHEN latest.status <> 'Accepted' THEN 'revisit'
           ELSE 'conquered' END status
    FROM attempts a JOIN Problem p ON p.id = a.problemId
    JOIN Submission latest ON latest.id = (
      SELECT s.id FROM Submission s
      WHERE s.userId = ${userId} AND s.problemId = a.problemId AND ${accessibleAttempt}
      ORDER BY ${timeMs(sql`s.createdAt`)} DESC, s.id DESC LIMIT 1
    )
    WHERE p.archivedAt IS NULL
  )`;
}

const openCounts = sql`
  COUNT(*) FILTER (WHERE status = 'pending') pendingProblemCount,
  COUNT(*) FILTER (WHERE status = 'revisit') revisitProblemCount`;

// 复用同一份可见题目事实。首页只带回两个计数和至多一条日常编程入口，代码留在题目页鉴权后读取。
export async function getStudentLearningReviewSummary(userId: number, db: ReviewDb = prisma) {
  type HomeRow = Pick<ReviewCounts, "pendingProblemCount" | "revisitProblemCount"> & {
    problemId: number | null;
    submissionId: number | null;
    title: string | null;
  };
  const [row] = asNumbers<HomeRow[]>(await db.$queryRaw(sql`${reviewFacts(userId)}, totals AS (
    SELECT ${openCounts} FROM facts
  ), daily AS (
    SELECT f.problemId, f.latestSubmissionId submissionId
    FROM facts f JOIN Submission last ON last.id = f.latestSubmissionId
    WHERE f.problemType = 'programming' AND f.latestStatus <> 'Accepted'
      AND f.latestSubmissionType = 'practice' AND last.examId IS NULL AND last.learningAssignmentId IS NULL
    ORDER BY f.latestSubmittedAt DESC, f.latestSubmissionId DESC LIMIT 1
  )
  SELECT totals.*, daily.problemId, daily.submissionId, p.title
  FROM totals LEFT JOIN daily ON 1 = 1 LEFT JOIN Problem p ON p.id = daily.problemId`));
  const { pendingProblemCount, revisitProblemCount, problemId, submissionId, title } = row;
  return {
    pendingProblemCount, revisitProblemCount,
    resume: problemId !== null && submissionId !== null && title !== null ? { problemId, submissionId, title } : null,
  };
}

export type StudentReviewSummary = Awaited<ReturnType<typeof getStudentLearningReviewSummary>>;

function reviewCondition(filter: ReviewFilter) {
  const conditions = [sql`failedAttemptCount > 0`];
  if (filter.category) conditions.push(sql`category = ${filter.category}`);
  if (filter.problemType) conditions.push(sql`problemType = ${filter.problemType}`);
  if (filter.status && filter.status !== "all") conditions.push(sql`status = ${filter.status}`);
  return Prisma.join(conditions, " AND ");
}

const counts = sql`${openCounts},
  COUNT(*) attemptedProblemCount,
  COUNT(*) FILTER (WHERE firstAcceptedAt IS NOT NULL) acceptedProblemCount,
  COUNT(*) FILTER (WHERE failedAttemptCount > 0) mistakeProblemCount,
  COUNT(*) FILTER (WHERE failedAttemptCount > 0 AND status = 'conquered') conqueredProblemCount,
  COALESCE(SUM(failedAttemptCount), 0) totalFailedAttemptCount`;

function countsOf(row: ReviewCounts): ReviewCounts {
  return {
    attemptedProblemCount: row.attemptedProblemCount,
    acceptedProblemCount: row.acceptedProblemCount,
    mistakeProblemCount: row.mistakeProblemCount,
    pendingProblemCount: row.pendingProblemCount,
    revisitProblemCount: row.revisitProblemCount,
    conqueredProblemCount: row.conqueredProblemCount,
    totalFailedAttemptCount: row.totalFailedAttemptCount,
  };
}

// The unfiltered summary and per-category statistics share a single scan
// of attempts. Categories include first-try passes in the denominator.
async function readStats(db: ReviewDb, userId: number, condition: Prisma.Sql) {
  const [overall, ...categories] = asNumbers<[ReviewCounts & { total: number }, ...CategoryRow[]]>(
    await db.$queryRaw(sql`${reviewFacts(userId)}
      SELECT NULL category, NULL problemType, ${counts}, COUNT(*) FILTER (WHERE ${condition}) total
      FROM facts
      UNION ALL
      SELECT category, problemType, ${counts}, NULL total
      FROM facts GROUP BY category, problemType HAVING SUM(failedAttemptCount) > 0`),
  );
  const weakCategories = categories.map((row) => ({
    ...countsOf(row),
    category: row.category,
    problemType: row.problemType,
    passRatePercent: Math.round(100 * row.acceptedProblemCount / row.attemptedProblemCount),
  })).sort((a, b) =>
    b.pendingProblemCount - a.pendingProblemCount ||
    b.revisitProblemCount - a.revisitProblemCount ||
    a.passRatePercent - b.passRatePercent ||
    b.totalFailedAttemptCount - a.totalFailedAttemptCount ||
    a.category.localeCompare(b.category, "zh-Hans-CN") || a.problemType.localeCompare(b.problemType),
  );
  return { summary: countsOf(overall), total: overall.total, weakCategories };
}

export async function getStudentLearningReview(
  userId: number,
  filter: ReviewFilter = {},
  db: typeof prisma = prisma,
) {
  const requested = readPaginationFromObject({
    page: filter.page?.toString(),
    pageSize: filter.pageSize?.toString(),
  });
  const condition = reviewCondition(filter);

  // Count, filters and page observe one SQLite snapshot even on a concurrent submit.
  return db.$transaction(async (tx) => {
    const { summary, total, weakCategories } = await readStats(tx, userId, condition);
    const page = Math.min(requested.page, Math.max(1, Math.ceil(total / requested.pageSize)));
    const pagination = buildPaginationMeta({ page, pageSize: requested.pageSize, total });
    const rows = total === 0 ? [] : asNumbers<ReviewRow[]>(
      await tx.$queryRaw(sql`${reviewFacts(userId)}, visible AS (
        SELECT * FROM facts WHERE ${condition}
        ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'revisit' THEN 1 ELSE 2 END,
          latestSubmittedAt DESC, latestSubmissionId DESC
        LIMIT ${pagination.pageSize} OFFSET ${(page - 1) * pagination.pageSize}
      )
      SELECT v.*, p.title, p.difficulty, (
        SELECT s.id FROM Submission s
        WHERE s.userId = ${userId} AND s.problemId = v.problemId
          AND s.submissionType = 'practice' AND s.examId IS NULL
        ORDER BY ${timeMs(sql`s.createdAt`)} DESC, s.id DESC LIMIT 1
      ) resumeSubmissionId
      FROM visible v JOIN Problem p ON p.id = v.problemId
      ORDER BY CASE v.status WHEN 'pending' THEN 0 WHEN 'revisit' THEN 1 ELSE 2 END,
        v.latestSubmittedAt DESC, v.latestSubmissionId DESC`),
    );
    const entries = rows.map((row) => ({
      ...row,
      // Prisma may decode a nullable SQLite expression as numeric text when the first row is NULL.
      resumeSubmissionId: row.resumeSubmissionId === null ? null : Number(row.resumeSubmissionId),
      firstAcceptedAt: row.firstAcceptedAt === null ? null : new Date(Number(row.firstAcceptedAt)),
      latestSubmittedAt: new Date(row.latestSubmittedAt),
    }));
    return { entries, pagination, summary, weakCategories };
  });
}
