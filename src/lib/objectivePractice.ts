import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { announcementExamBlocked } from "./announcements";
import { getPublicObjectiveItems, judgeObjectiveSubmission, getObjectiveSubmissionScore, type ObjectiveItem } from "./objectiveProblem";
import { prisma } from "./prisma";
import { parsePracticeDraft, PracticeError, resolvePracticeDraft, validId } from "./objectivePracticeSource";
import type {
  PracticeAttempt, PracticeDetail, PracticeInfo, PracticePreview, PracticeProgress, PracticeReport,
} from "./objectivePracticeShared";
import type { StaffUser } from "./staffAccess";

type Tx = Prisma.TransactionClient;
type Input = Record<string, unknown>;
type Dates<T, K extends keyof T> = Omit<T, K> & { [P in K]: null extends T[P] ? Date | null : Date };
type Header = Dates<PracticeInfo, "createdAt" | "dueAt">;
type Progress = Dates<PracticeProgress, "lastSubmittedAt" | "completedAt">;
type Task = Header & Progress & { note: string };
type SavedItem = { problemTitle: string; itemNumber: number; snapshotObjectiveItem: string; available: number };
type Attempt = { attemptNumber: number; answers: string; correct: string; score: number; correctCount: number; createdAt: Date };
const notFound = () => new PracticeError("任务不存在", 404);

function requestId(value: unknown) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{16,80}$/.test(value)) throw new PracticeError("请求标识无效");
  return value;
}

function info(row: Header): PracticeInfo {
  return {
    id: Number(row.id), mode: row.mode, title: row.title, totalScore: Number(row.totalScore),
    itemCount: Number(row.itemCount), createdAt: row.createdAt.toISOString(), dueAt: row.dueAt?.toISOString() ?? null,
  };
}

function progress(row: Progress): PracticeProgress {
  return {
    attemptCount: Number(row.attemptCount), correctCount: Number(row.correctCount), score: Number(row.score),
    completedAt: row.completedAt?.toISOString() ?? null, lastSubmittedAt: row.lastSubmittedAt?.toISOString() ?? null,
  };
}

function attempt(row: Attempt): PracticeAttempt {
  return {
    attemptNumber: Number(row.attemptNumber), answers: JSON.parse(row.answers), correct: JSON.parse(row.correct),
    score: Number(row.score), correctCount: Number(row.correctCount), createdAt: row.createdAt.toISOString(),
  };
}

async function requireStudent(tx: Tx, id: number) {
  const user = await tx.user.findFirst({ where: { id, role: "student" }, select: { id: true } });
  if (!user) throw notFound();
  if (await announcementExamBlocked(id, tx)) throw new PracticeError("正在参加正式考试，交卷后再来复习。", 403);
}

type Publication =
  | { preview: PracticePreview; id?: never; previews?: never; revision?: never; ids?: never }
  | { preview?: never; id: number; previews?: never; revision?: never; ids?: never }
  | { preview?: never; id?: never; previews: PracticePreview[]; revision: string; ids?: never }
  | { preview?: never; id?: never; previews?: never; revision?: never; ids: number[] };

export async function previewOrPublishPractice(staff: StaffUser, input: Input): Promise<Publication> {
  const draft = parsePracticeDraft(input);
  const isPreview = input.action === "preview";
  const key = isPreview ? null : requestId(input.requestId);
  if (!isPreview && (input.action !== "publish" || typeof input.revision !== "string" || input.revision.length !== 64)) {
    throw new PracticeError("请先预览题目和接收学生");
  }
  return prisma.$transaction(async tx => {
    const user = await tx.user.findFirst({
      where: { id: staff.id, role: staff.role }, select: { username: true, id: true },
    });
    if (!user) throw new PracticeError("身份已变化，请重新登录", 403);
    const individual = "individual" in draft;
    // 首份沿用请求标识，其余用客户端不允许的分隔符派生。全批共用一个内容摘要。
    const keys = !key ? [] : individual
      ? draft.individual.map((_, i) => i === 0 ? key : key + ":" + i) : [key];
    const requestHash = createHash("sha256").update(JSON.stringify([staff.id, draft, input.revision])).digest("hex");
    const sent = (ids: number[]) => individual ? { ids } : { id: ids[0] };
    if (key) {
      const existing = await tx.$queryRaw<{ id: number; requestId: string; requestHash: string }[]>(Prisma.sql`
        SELECT id, requestId, requestHash FROM ObjectivePractice WHERE requestId IN (${Prisma.join(keys)})`);
      if (existing.length) {
        if (existing.length !== keys.length || existing.some(item => item.requestHash !== requestHash)) {
          throw new PracticeError("同一请求包含不同内容，请重新预览", 409);
        }
        const ids = new Map(existing.map(item => [item.requestId, Number(item.id)]));
        return sent(keys.map(k => ids.get(k)!));
      }
    }
    const { resolved, revision } = await resolvePracticeDraft(tx, draft, user.id);
    if (!key) return individual ? { previews: resolved.map(r => r.preview), revision } : { preview: resolved[0].preview };
    if (revision !== input.revision) throw new PracticeError("题目、任务或学生有变化，请重新预览", 409);
    const now = new Date();
    const dueAt = draft.dueAt ? new Date(draft.dueAt) : null;
    if (dueAt && dueAt <= now) throw new PracticeError("任务已经截止", 409);
    const ids = [];
    for (const [index, { plan, rows, preview }] of resolved.entries()) {
      const [saved] = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO ObjectivePractice
          (createdById, createdByName, title, note, mode, itemCount, totalScore, dueAt, createdAt, requestId, requestHash)
        VALUES (${staff.id}, ${user.username}, ${plan.title}, ${plan.note}, ${plan.mode}, ${rows.length},
                ${preview.totalScore}, ${dueAt}, ${now}, ${keys[index]}, ${requestHash}) RETURNING id`;
      const id = Number(saved.id);
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO ObjectivePracticeItem
          (practiceId, position, problemId, problemTitle, itemNumber, sourceSubmissionId, sourceCaseIndex, fingerprint, snapshotObjectiveItem)
        VALUES ${Prisma.join(rows.map((r, index) => Prisma.sql`
          (${id}, ${index + 1}, ${r.problemId}, ${r.problemTitle}, ${r.itemNumber}, ${r.sourceSubmissionId},
           ${r.sourceSubmissionId ? r.itemNumber : null}, ${r.fingerprint}, ${JSON.stringify(r.item)})`))}`);
      await tx.$executeRaw(Prisma.sql`INSERT INTO ObjectivePracticeRecipient (practiceId, studentId) VALUES
        ${Prisma.join(plan.studentIds.map(studentId => Prisma.sql`(${id}, ${studentId})`))}`);
      ids.push(id);
    }
    return sent(ids);
  }, { timeout: "individual" in draft ? 30000 : 10000 });
}

const cols = Prisma.sql`p.id, p.title, p.mode, p.createdAt, p.dueAt, p.itemCount, p.totalScore`;
const counts = Prisma.sql`r.attemptCount, r.correctCount, r.score, r.completedAt, r.lastSubmittedAt`;

const pausedPractice = Prisma.sql`EXISTS (
  SELECT 1 FROM ObjectivePracticeItem i LEFT JOIN Problem b ON b.id=i.problemId
  WHERE i.practiceId=p.id AND (b.id IS NULL OR b.archivedAt IS NOT NULL OR b.problemType!='objective')
)`;

type PendingPractice = Pick<Header, "id" | "mode" | "title" | "dueAt" | "itemCount"> & {
  attemptCount: number;
  correctCount: number;
  pendingCount: number;
  correctionCount: number;
};

// Count the full inbox, returning only the closest deadline in each mode.
// Keep this independent of the history page size, and never read student answers or item snapshots.
export async function pendingPracticeSummary(studentId: number, now: Date) {
  return prisma.$transaction(async tx => {
    if (await announcementExamBlocked(studentId, tx)) return null;
    const rows = await tx.$queryRaw<PendingPractice[]>(Prisma.sql`
      WITH pending AS (
        SELECT p.id, p.mode, p.title, p.dueAt, p.itemCount, r.attemptCount, r.correctCount,
          COUNT(*) OVER (PARTITION BY p.mode) AS pendingCount,
          SUM(CASE WHEN r.attemptCount>0 THEN 1 ELSE 0 END) OVER (PARTITION BY p.mode) AS correctionCount,
          ROW_NUMBER() OVER (PARTITION BY p.mode ORDER BY p.dueAt IS NULL, p.dueAt, p.id DESC) AS position
        FROM ObjectivePracticeRecipient r
        JOIN ObjectivePractice p ON r.practiceId=p.id
        JOIN User u ON r.studentId=u.id
        WHERE r.studentId=${studentId} AND u.role='student' AND r.completedAt IS NULL
          AND (p.dueAt IS NULL OR p.dueAt > ${now}) AND NOT ${pausedPractice}
      )
      SELECT id, mode, title, dueAt, itemCount, attemptCount, correctCount, pendingCount, correctionCount
      FROM pending WHERE position=1`);
    return rows.map(row => ({
      id: Number(row.id), mode: row.mode, title: row.title, dueAt: row.dueAt, itemCount: Number(row.itemCount),
      attemptCount: Number(row.attemptCount), correctCount: Number(row.correctCount),
      pendingCount: Number(row.pendingCount), correctionCount: Number(row.correctionCount),
    }));
  });
}

export async function practiceList(studentId: number, requestedPage: number, staff?: StaffUser) {
  if (!validId(studentId) || !validId(requestedPage)) throw new PracticeError("学生或页码不正确");
  return prisma.$transaction(async tx => {
    if (!staff) await requireStudent(tx, studentId);
    const where = Prisma.sql`FROM ObjectivePracticeRecipient r JOIN ObjectivePractice p ON r.practiceId=p.id
      JOIN User u ON r.studentId=u.id WHERE r.studentId=${studentId} AND u.role='student'
      ${staff?.role === "teacher" ? Prisma.sql`AND p.createdById=${staff.id}` : Prisma.empty}`;
    const [count] = await tx.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT COUNT(*) AS total ${where}`);
    const total = Number(count.total);
    const pageSize = staff ? 6 : 20;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const rows = await tx.$queryRaw<(Task & { closed: number; paused: number })[]>(Prisma.sql`
      SELECT ${cols}, ${counts}, CASE WHEN r.completedAt IS NOT NULL OR p.dueAt<=${new Date()} THEN 1 ELSE 0 END AS closed,
        ${pausedPractice} AS paused
      ${where} ORDER BY ${staff ? Prisma.empty : Prisma.sql`closed, paused, p.dueAt IS NULL, p.dueAt,`}
      p.id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`);
    return { page, total, totalPages, pageSize, tasks: rows.map(row => ({
      ...info(row), ...progress(row), closed: Boolean(Number(row.closed)), paused: Boolean(Number(row.paused)),
    })) };
  });
}

async function savedItems(tx: Tx, id: number) {
  const rows = await tx.$queryRaw<SavedItem[]>`
    SELECT i.problemTitle, i.itemNumber, i.snapshotObjectiveItem,
      CASE WHEN p.archivedAt IS NULL AND p.problemType='objective' THEN 1 ELSE 0 END AS available
    FROM ObjectivePracticeItem i LEFT JOIN Problem p ON i.problemId=p.id
    WHERE i.practiceId=${id} ORDER BY i.position`;
  const items = rows.map(r => JSON.parse(r.snapshotObjectiveItem) as ObjectiveItem);
  return { rows, items, paused: rows.some(r => !Number(r.available)) };
}

export async function practiceReport(staff: StaffUser, id: number): Promise<PracticeReport> {
  if (!validId(id)) throw notFound();
  return prisma.$transaction(async tx => {
    const [header] = await tx.$queryRaw<Header[]>(Prisma.sql`SELECT ${cols} FROM ObjectivePractice p WHERE p.id=${id}
      ${staff.role === "teacher" ? Prisma.sql`AND p.createdById=${staff.id}` : Prisma.empty}`);
    if (!header) throw notFound();
    const { rows, items } = await savedItems(tx, id);
    const results = await tx.$queryRaw<(Progress & Attempt & { username: string; studentId: number })[]>(Prisma.sql`
      SELECT ${counts}, r.studentId, u.username, a.attemptNumber,a.answers,a.correct,a.createdAt
      FROM ObjectivePracticeRecipient r JOIN User u ON u.id=r.studentId
      LEFT JOIN ObjectivePracticeAttempt a ON r.practiceId=a.practiceId AND r.studentId=a.studentId AND r.attemptCount=a.attemptNumber
      WHERE r.practiceId=${id} AND u.role='student' ORDER BY r.completedAt IS NOT NULL, u.username, r.studentId`);
    return {
      ...info(header),
      items: getPublicObjectiveItems(items).map((item, i) => ({
        ...item, problemTitle: rows[i].problemTitle, itemNumber: Number(rows[i].itemNumber),
      })),
      students: results.map(r => ({ id: Number(r.studentId), username: r.username, ...progress(r), latest: r.attemptNumber ? attempt(r) : null })),
    };
  });
}

async function assigned(tx: Tx, id: number, studentId: number) {
  if (!validId(id)) throw notFound();
  await requireStudent(tx, studentId);
  const [task] = await tx.$queryRaw<Task[]>(Prisma.sql`
    SELECT ${cols}, p.note, ${counts} FROM ObjectivePractice p JOIN ObjectivePracticeRecipient r ON p.id=r.practiceId
    WHERE p.id=${id} AND r.studentId=${studentId}`);
  if (!task) throw notFound();
  return task;
}

export async function practiceDetail(studentId: number, id: number): Promise<PracticeDetail> {
  return prisma.$transaction(async tx => {
    const task = await assigned(tx, id, studentId);
    const { items, paused } = await savedItems(tx, id);
    const attempts = await tx.$queryRaw<Attempt[]>`
      SELECT attemptNumber,answers,correct,score,correctCount,createdAt FROM ObjectivePracticeAttempt
      WHERE studentId=${studentId} AND practiceId=${id} ORDER BY attemptNumber DESC LIMIT 10`;
    return {
      ...info(task), ...progress(task), note: task.note,
      items: paused && !attempts.length ? [] : getPublicObjectiveItems(items), attempts: attempts.map(attempt),
      paused, overdue: Boolean(task.dueAt && task.dueAt.getTime() <= Date.now()),
    };
  });
}

export async function gradePractice(studentId: number, id: number, input: Input) {
  // 同一浏览器切换账号后，旧标签页不得将原学生的草稿写入另一位接收人。
  if (input.studentId !== undefined && input.studentId !== studentId) throw new PracticeError("账号已切换，请重新打开任务", 409);
  const key = requestId(input.requestId);
  const answers = input.answers;
  if (!Array.isArray(answers) || !answers.length || answers.length > 100 ||
      !answers.every(value => typeof value === "string" && /^[A-D]$/.test(value))) {
    throw new PracticeError("请按顺序答完每道小题");
  }
  const serialized = JSON.stringify(answers);
  const at = new Date();
  return prisma.$transaction(async tx => {
    const task = await assigned(tx, id, studentId);
    const [existing] = await tx.$queryRaw<Attempt[]>`
      SELECT attemptNumber,answers,correct,score,correctCount,createdAt FROM ObjectivePracticeAttempt
      WHERE studentId=${studentId} AND practiceId=${id} AND requestId=${key}`;
    if (existing) {
      if (existing.answers !== serialized || Number(existing.attemptNumber) - 1 !== input.attemptCount) {
        throw new PracticeError("同一请求答案或作答轮次不一致，请刷新查看结果", 409);
      }
      return attempt(existing);
    }
    if (task.completedAt || (task.dueAt && at >= task.dueAt)) throw new PracticeError("任务已完成或已截止，请刷新查看结果", 409);
    const version = Number(task.attemptCount);
    if (version !== input.attemptCount) throw new PracticeError("已有新提交，请刷新查看", 409);
    const { items, paused } = await savedItems(tx, id);
    if (paused) throw new PracticeError("任务中有题目已下架，暂时不能提交", 409);
    if (items.length !== answers.length || !items.every((item, i) => item.options.some(o => o.label === answers[i]))) {
      throw new PracticeError("答案数量或选项不正确，请检查每道小题");
    }
    const result = judgeObjectiveSubmission({ items, answerText: answers.join("\n") });
    const correct = result.caseResults.map(row => row.status === "Accepted");
    const score = getObjectiveSubmissionScore({ items, caseResults: result.caseResults });
    const completedAt = task.mode === "quiz" || result.passedCount === items.length ? at : null;
    const updated = await tx.$executeRaw`UPDATE ObjectivePracticeRecipient
      SET attemptCount=attemptCount+1, correctCount=${result.passedCount}, score=${score}, completedAt=${completedAt}, lastSubmittedAt=${at}
      WHERE practiceId=${id} AND studentId=${studentId} AND attemptCount=${version} AND completedAt IS NULL`;
    if (updated !== 1) throw new PracticeError("已有新提交，请刷新查看", 409);
    await tx.$executeRaw`INSERT INTO ObjectivePracticeAttempt
      (practiceId,studentId,attemptNumber,requestId,answers,correct,correctCount,score,createdAt)
      VALUES (${id},${studentId},${version + 1},${key},${serialized},${JSON.stringify(correct)},${result.passedCount},${score},${at})`;
    return { attemptNumber: version + 1, answers, correct, correctCount: result.passedCount, score, createdAt: at.toISOString() };
  });
}
