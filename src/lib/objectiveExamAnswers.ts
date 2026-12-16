import type { ExamRecord, Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { studentExamAccess } from "@/lib/examAudience";
import { getExamEndAt, isExamExpired } from "@/lib/examClock";
import { runExamRecordSerialized } from "@/lib/examStartLock";
import { judgeObjectiveSubmission, parseObjectiveItems, validateObjectiveItems } from "@/lib/objectiveProblem";
import { prisma } from "@/lib/prisma";
import { ensureTextWithinByteLimit, PayloadTooLargeError, readJsonWithLimit, REQUEST_LIMITS } from "@/lib/requestLimits";

type Tx = Prisma.TransactionClient;
export type ExamAnswer = { problemId: number; code: string };

export class ExamAnswerError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function examAnswerErrorResponse(error: unknown) {
  if (error instanceof ExamAnswerError || error instanceof PayloadTooLargeError) {
    return NextResponse.json({ error: error.message }, { status: error instanceof ExamAnswerError ? error.status : 413 });
  }
  throw error;
}

// A shared browser cookie may change accounts while an old tab is still open.
// A resume also invalidates outstanding requests from the previous sitting.
export async function checkExamAttempt(tx: Tx, recordId: number, attempt?: string) {
  if (attempt === undefined) return;
  const revision = await tx.examRecordResumeAudit.count({ where: { examRecordId: recordId } });
  if (attempt !== recordId + ":" + revision) {
    throw new ExamAnswerError(409, "考试记录已变化，已阻止旧页面操作。请在当前账号的考试页继续。");
  }
}

export async function readExamAnswers(request: Request): Promise<{ answers: ExamAnswer[]; attempt?: string }> {
  const body = await readJsonWithLimit(request, REQUEST_LIMITS.problemPayloadJsonBytes).catch(error => {
    if (error instanceof SyntaxError) throw new ExamAnswerError(400, "答案格式不正确");
    throw error;
  });
  // Existing clients, automatic exits and programming papers may send an empty POST.
  if (body === null || (typeof body === "object" && !Array.isArray(body) && !Object.keys(body).length)) {
    return { answers: [] };
  }
  if (body.attempt !== undefined && typeof body.attempt !== "string") {
    throw new ExamAnswerError(400, "考试记录标识不正确");
  }
  if (!Array.isArray(body?.answers)) throw new ExamAnswerError(400, "需要提供各题组的答案");
  const seen = new Set<number>();
  const answers = body.answers.map((row: ExamAnswer) => {
    if (!Number.isSafeInteger(row?.problemId) || row.problemId <= 0 ||
        typeof row.code !== "string" || seen.has(row.problemId)) {
      throw new ExamAnswerError(400, "题组编号重复或答案格式不正确");
    }
    seen.add(row.problemId);
    ensureTextWithinByteLimit(row.code, 16 * 1024, "每组答案");
    return { problemId: row.problemId, code: row.code };
  });
  return { answers, attempt: body.attempt };
}

async function validGroups(tx: Tx, examId: number, problemIds: number[]) {
  const groups = await tx.examProblem.findMany({
    where: { examId, problemId: { in: problemIds } },
    select: {
      problemId: true, snapshotProblemType: true, snapshotObjectiveItems: true,
      problem: { select: { problemType: true, objectiveItems: true, archivedAt: true } },
    },
  });
  if (groups.length !== problemIds.length) throw new ExamAnswerError(400, "答案包含不属于这场考试的题组");
  return new Map(groups.map(group => {
    const items = parseObjectiveItems(group.snapshotObjectiveItems ?? group.problem.objectiveItems);
    if ((group.snapshotProblemType ?? group.problem.problemType) !== "objective" || validateObjectiveItems(items).length) {
      throw new ExamAnswerError(409, "考试题组配置有误，请联系老师");
    }
    return [group.problemId, { items, archivedAt: group.problem.archivedAt }];
  }));
}

export async function saveObjectiveExamAnswers(
  examId: number, userId: number, answers: ExamAnswer[], receivedAt: Date, attempt?: string,
) {
  if (!answers.length) throw new ExamAnswerError(400, "未指定要保存的题组");
  return runExamRecordSerialized(userId, () => prisma.$transaction(async tx => {
    const record = await tx.examRecord.findUnique({
      where: { examId_userId: { examId, userId }, exam: studentExamAccess(userId) },
      include: { exam: { select: { examType: true, archivedAt: true, status: true, durationMin: true } } },
    });
    if (!record) throw new ExamAnswerError(404, "请先开始考试");
    await checkExamAttempt(tx, record.id, attempt);
    const { exam } = record;
    if (exam.examType !== "objective" || exam.archivedAt || exam.status !== "published" ||
        record.status !== "in_progress" || isExamExpired({ ...exam, startedAt: record.startedAt, now: receivedAt })) {
      throw new ExamAnswerError(409, "本场考试当前不可保存答案");
    }
    const groups = await validGroups(tx, examId, answers.map(row => row.problemId));
    for (const { problemId, code } of answers) {
      if (groups.get(problemId)?.archivedAt) throw new ExamAnswerError(409, "题目已下架，不能保存");
      const key = { examRecordId: record.id, problemId };
      // A cleared group is a real edit. Keep it until settlement, including its timestamp.
      await tx.objectiveExamAnswer.upsert({
        where: { examRecordId_problemId: key },
        create: { ...key, code, savedAt: receivedAt },
        update: { code, savedAt: receivedAt },
      });
    }
  }));
}

// Called inside the transaction that computes the score and closes the record.
// Only the server receipt time may qualify an answer for a timed paper.
export async function finalizeObjectiveExamAnswers(
  tx: Tx, record: ExamRecord, durationMin: number | null, answers: ExamAnswer[], receivedAt: Date,
) {
  const deadline = getExamEndAt(record.startedAt, durationMin);
  const saved = await tx.objectiveExamAnswer.findMany({
    where: { examRecordId: record.id, ...(deadline && { savedAt: { lt: deadline } }) },
  });
  const merged = new Map(saved.map(row => [row.problemId, { code: row.code, savedAt: row.savedAt }]));
  for (const { problemId, code } of answers) merged.set(problemId, { code, savedAt: receivedAt });
  if (merged.size) {
    const groups = await validGroups(tx, record.examId, [...merged.keys()]);
    for (const [problemId, { code, savedAt }] of merged) {
      const group = groups.get(problemId)!;
      if (group.archivedAt && savedAt >= group.archivedAt) throw new ExamAnswerError(409, "题目已下架，不能提交");
      if (!code.trim()) continue;
      const result = judgeObjectiveSubmission({ items: group.items, answerText: code });
      await tx.submission.create({
        data: {
          examId: record.examId, userId: record.userId, problemId,
          submissionType: "exam", language: "Objective", code, createdAt: savedAt,
          status: result.status, passedCount: result.passedCount, totalCount: result.totalCount,
          errorMessage: result.errorMessage, runtimeMs: result.runtimeMs,
          caseResults: { create: result.caseResults },
        },
      });
    }
  }
  await tx.objectiveExamAnswer.deleteMany({ where: { examRecordId: record.id } });
}
