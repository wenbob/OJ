import { checkExamAttempt, ExamAnswerError, finalizeObjectiveExamAnswers, type ExamAnswer } from "@/lib/objectiveExamAnswers";
import type { Prisma } from "@prisma/client";
import {
  getObjectiveSubmissionScore,
  getObjectiveTotalScore,
  parseObjectiveItems,
} from "@/lib/objectiveProblem";
import { studentExamAccess } from "@/lib/examAudience";
import { prisma } from "@/lib/prisma";
import { getExamEndAt, isExamExpired } from "@/lib/examClock";
export { getExamEndAt, isExamExpired, isExamSubmissionOnTime } from "@/lib/examClock";
import { runExamRecordSerialized } from "@/lib/examStartLock";

type DbClient = typeof prisma | Prisma.TransactionClient;

export type ExamProblemScore = {
  problemId: number;
  title: string;
  score: number;
  maxScore: number;
  bestStatus: string;
  submissionCount: number;
  reviewSubmissionId: number | null;
};

export type ExamScoreResult = {
  totalScore: number;
  problemResults: ExamProblemScore[];
};

export function selectBestObjectiveSubmission({
  items,
  submissions,
}: {
  items: ReturnType<typeof parseObjectiveItems>;
  submissions: Array<{
    id: number;
    createdAt: Date;
    caseResults: Array<{ caseIndex: number; status: string }>;
  }>;
}) {
  return submissions.reduce<{
    createdAt: Date;
    score: number;
    submissionId: number;
  } | null>((best, submission) => {
    const score = getObjectiveSubmissionScore({
      caseResults: submission.caseResults,
      items,
    });
    if (!best) {
      return {
        createdAt: submission.createdAt,
        score,
        submissionId: submission.id,
      };
    }

    const newer =
      submission.createdAt.getTime() > best.createdAt.getTime() ||
      (submission.createdAt.getTime() === best.createdAt.getTime() &&
        submission.id > best.submissionId);
    if (score > best.score || (score === best.score && newer)) {
      return {
        createdAt: submission.createdAt,
        score,
        submissionId: submission.id,
      };
    }

    return best;
  }, null);
}

export async function calculateExamScore({
  db = prisma,
  examId,
  submittedBefore,
  userId,
}: {
  db?: DbClient;
  examId: number;
  submittedBefore?: Date | null;
  userId: number;
}): Promise<ExamScoreResult> {
  const examProblems = await db.examProblem.findMany({
    where: { examId },
    include: {
      problem: {
        select: {
          id: true,
          title: true,
          problemType: true,
          objectiveItems: true,
        },
      },
    },
    orderBy: [{ order: "asc" }, { id: "asc" }],
  });

  const problemIds = examProblems.map((item) => item.problemId);
  const submissions = problemIds.length
    ? await db.submission.findMany({
        where: {
          examId,
          problemId: { in: problemIds },
          submissionType: "exam",
          userId,
          ...(submittedBefore ? { createdAt: { lt: submittedBefore } } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          createdAt: true,
          id: true,
          problemId: true,
          status: true,
          caseResults: {
            select: {
              caseIndex: true,
              status: true,
            },
          },
        },
      })
    : [];

  const submissionsByProblem = new Map<number, typeof submissions>();
  for (const submission of submissions) {
    const current = submissionsByProblem.get(submission.problemId) ?? [];
    current.push(submission);
    submissionsByProblem.set(submission.problemId, current);
  }

  const problemResults = examProblems.map((examProblem) => {
    const problemSubmissions =
      submissionsByProblem.get(examProblem.problemId) ?? [];
    const problemType =
      examProblem.snapshotProblemType ?? examProblem.problem.problemType;
    const isObjective = problemType === "objective";
    const objectiveItems = isObjective
      ? parseObjectiveItems(
          examProblem.snapshotObjectiveItems ??
            examProblem.problem.objectiveItems,
        )
      : [];
    const maxScore =
      examProblem.snapshotScore ??
      (isObjective
        ? getObjectiveTotalScore(objectiveItems)
        : examProblem.score);
    const bestObjectiveSubmission = isObjective
      ? selectBestObjectiveSubmission({
          items: objectiveItems,
          submissions: problemSubmissions,
        })
      : null;
    const score = isObjective
      ? Math.min(bestObjectiveSubmission?.score ?? 0, maxScore)
      : problemSubmissions.some(
            (submission) => submission.status === "Accepted",
          )
        ? maxScore
        : 0;
    const accepted =
      problemSubmissions.some(
        (submission) => submission.status === "Accepted",
      ) ||
      (isObjective && maxScore > 0 && score === maxScore);

    return {
      problemId: examProblem.problemId,
      title: examProblem.snapshotTitle ?? examProblem.problem.title,
      score,
      maxScore,
      bestStatus: accepted
        ? "Accepted"
        : (problemSubmissions[0]?.status ?? "未提交"),
      submissionCount: problemSubmissions.length,
      reviewSubmissionId: bestObjectiveSubmission?.submissionId ?? null,
    };
  });

  return {
    totalScore: problemResults.reduce((sum, item) => sum + item.score, 0),
    problemResults,
  };
}

export async function finishExamRecord({
  answers = [],
  attempt,
  receivedAt = new Date(),
  examId,
  status,
  userId,
}: {
  examId: number;
  answers?: ExamAnswer[];
  attempt?: string;
  receivedAt?: Date;
  status: "submitted" | "expired";
  userId: number;
}) {
  return runExamRecordSerialized(userId, () =>
    prisma.$transaction(async (tx) => {
      const record = await tx.examRecord.findUnique({
        where: {
          examId_userId: {
            examId,
            userId,
          },
        },
      });

      if (!record) {
        throw new Error("考试记录不存在");
      }

      await checkExamAttempt(tx, record.id, attempt);
      if (record.status !== "in_progress") return record;

      const exam = await tx.exam.findUnique({
        where: { id: examId },
        select: { durationMin: true, examType: true, status: true, archivedAt: true },
      });

      if (answers.length && exam?.examType !== "objective") {
        throw new ExamAnswerError(400, "只能为选择判断考试提交题组答案");
      }
      if (exam?.examType === "objective") {
        const expired = status === "expired" || exam.status !== "published" || exam.archivedAt ||
          isExamExpired({ startedAt: record.startedAt, durationMin: exam.durationMin, now: receivedAt });
        if (expired) status = "expired";
        if (answers.length && !expired && !await tx.exam.findFirst({
          where: { id: examId, ...studentExamAccess(userId) }, select: { id: true },
        })) throw new ExamAnswerError(404, "考试不可用");
        await finalizeObjectiveExamAnswers(tx, record, exam.durationMin, expired ? [] : answers, receivedAt);
      }

      const score = await calculateExamScore({
        db: tx,
        examId,
        submittedBefore: getExamEndAt(
          record.startedAt,
          exam?.durationMin ?? null,
        ),
        userId,
      });
      return tx.examRecord.update({
        where: { id: record.id },
        data: {
          resumeLoginAllowed: false,
          status,
          submittedAt: new Date(),
          totalScore: score.totalScore,
        },
      });
    }),
  );
}

export async function settleStudentExamsForLoginAndRotateSession(
  userId: number,
) {
  return runExamRecordSerialized(userId, () =>
    prisma.$transaction(async (tx) => {
      const records = await tx.examRecord.findMany({
        where: { status: "in_progress", userId },
        include: { exam: { select: { durationMin: true, status: true, examType: true } } },
        orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      });
      const resumableRecords = records.filter(
        (record) =>
          record.resumeLoginAllowed &&
          record.exam.status === "published" &&
          !isExamExpired({
            durationMin: record.exam.durationMin,
            startedAt: record.startedAt,
          }),
      );
      const resumableRecordId =
        resumableRecords.length === 1 ? resumableRecords[0].id : null;
      let consumedResumeLogin = false;

      for (const record of records) {
        const canResumeAfterLogin =
          !consumedResumeLogin && record.id === resumableRecordId;

        if (canResumeAfterLogin) {
          consumedResumeLogin = true;
          await tx.examRecord.update({
            where: { id: record.id },
            data: { resumeLoginAllowed: false },
          });
          continue;
        }

        if (record.exam.examType === "objective") {
          await finalizeObjectiveExamAnswers(tx, record, record.exam.durationMin, [], new Date());
        }
        const score = await calculateExamScore({
          db: tx,
          examId: record.examId,
          submittedBefore: getExamEndAt(
            record.startedAt,
            record.exam.durationMin,
          ),
          userId,
        });
        await tx.examRecord.update({
          where: { id: record.id },
          data: {
            resumeLoginAllowed: false,
            status:
              record.exam.status === "published" &&
              !isExamExpired({
                durationMin: record.exam.durationMin,
                startedAt: record.startedAt,
              })
                ? "submitted"
                : "expired",
            submittedAt: new Date(),
            totalScore: score.totalScore,
          },
        });
      }

      return tx.user.update({
        where: { id: userId },
        data: { sessionVersion: { increment: 1 } },
        select: {
          id: true,
          role: true,
          sessionVersion: true,
          username: true,
        },
      });
    }),
  );
}

export async function refreshFinishedExamScore({
  db = prisma,
  examId,
  userId,
}: {
  db?: typeof prisma;
  examId: number;
  userId: number;
}) {
  return runExamRecordSerialized(userId, () =>
    db.$transaction(async (tx) => {
      const record = await tx.examRecord.findUnique({
        where: {
          examId_userId: {
            examId,
            userId,
          },
        },
        include: {
          exam: { select: { durationMin: true } },
        },
      });

      if (!record || record.status === "in_progress") return record;

      const score = await calculateExamScore({
        db: tx,
        examId,
        submittedBefore: getExamEndAt(
          record.startedAt,
          record.exam.durationMin,
        ),
        userId,
      });
      const updated = await tx.examRecord.updateMany({
        where: { id: record.id, status: { not: "in_progress" } },
        data: { totalScore: score.totalScore },
      });
      if (updated.count !== 1) {
        return tx.examRecord.findUnique({ where: { id: record.id } });
      }
      return tx.examRecord.findUnique({ where: { id: record.id } });
    }),
  );
}

export async function expireExamRecordIfNeeded({
  examId,
  userId,
}: {
  examId: number;
  userId: number;
}) {
  const record = await prisma.examRecord.findUnique({
    where: {
      exam: studentExamAccess(userId),
      examId_userId: {
        examId,
        userId,
      },
    },
    include: {
      exam: {
        select: {
          durationMin: true,
          status: true,
        },
      },
    },
  });

  if (!record || record.status !== "in_progress") {
    return record;
  }

  const expiredByTime = isExamExpired({
    durationMin: record.exam.durationMin,
    startedAt: record.startedAt,
  });
  const expiredByExamStatus = record.exam.status !== "published";

  if (!expiredByTime && !expiredByExamStatus) {
    return record;
  }

  return finishExamRecord({ examId, status: "expired", userId });
}
