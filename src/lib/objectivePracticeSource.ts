import { accessibleAttempt } from "@/lib/archiveAudience";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  getObjectiveTotalScore,
  getPublicObjectiveItems,
  normalizeObjectiveAnswer,
  parseObjectiveItems,
  validateObjectiveItems,
  type ObjectiveItem,
} from "./objectiveProblem";
import type { IndividualPracticeDraft, PracticeDraft, PracticePreview, PracticeSource, PracticeStudent } from "./objectivePracticeShared";

// 本地未配置会话密钥时使用进程内随机密钥，防止通过可预测的预览摘要反推答案。
const previewSecret = process.env.SESSION_SECRET || randomBytes(32);

export class PracticeError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function validId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || Array.isArray(value) || typeof value !== "object") throw new PracticeError("请求格式不正确");
  return value as Record<string, unknown>;
}

export function parseSource(value: unknown): PracticeSource {
  const { submissionId, caseIndex, problemId, practiceId, position } = record(value);
  if (!validId(caseIndex) || (problemId !== undefined && !validId(problemId))) throw new PracticeError("无效的题目来源");
  if (submissionId === 0 && validId(problemId)) {
    if (practiceId === undefined && position === undefined) return { submissionId, problemId, caseIndex };
    if (validId(practiceId) && validId(position)) return { submissionId, problemId, caseIndex, practiceId, position };
  }
  if (!validId(submissionId) || practiceId !== undefined || position !== undefined) throw new PracticeError("无效的题目来源");
  return { submissionId, caseIndex, problemId };
}

function isDeadline(value: unknown): value is string {
  if (typeof value !== "string" ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return false;
  const day = value.slice(0, 10);
  return new Date(day + "T00:00:00Z").toISOString().slice(0, 10) === day;
}

export function parsePracticeDraft(value: unknown): PracticeDraft | IndividualPracticeDraft {
  const { title, mode, note = "", dueAt = null, studentId, studentIds, items, individual } = record(value);
  if (typeof title !== "string" || !title.trim() || [...title.trim()].length > 100) throw new PracticeError("标题须为 1～100 字");
  if (typeof note !== "string" || [...note.trim()].length > 1000) throw new PracticeError("说明最多 1000 字");
  if (mode !== "review" && mode !== "quiz") throw new PracticeError("请选择复习单或小测");
  if (dueAt !== null && !isDeadline(dueAt)) {
    throw new PracticeError("请填写有效的截止时间");
  }
  if (!validId(studentId) || !Array.isArray(studentIds) || !studentIds.every(validId) ||
      !studentIds.includes(studentId) || studentIds.length > 100 || new Set(studentIds).size !== studentIds.length) {
    throw new PracticeError("请选择当前学生及其他接收人，最多 100 人且不可重复");
  }
  const header: Omit<PracticeDraft, "items"> = {
    title: title.trim(), note: note.trim(), mode, studentId, studentIds: [...studentIds].sort((a, b) => a - b),
    dueAt: dueAt === null ? null : new Date(dueAt).toISOString(),
  };
  if (individual === undefined) {
    if (!Array.isArray(items) || !items.length || items.length > 100) throw new PracticeError("请选择 1～100 道小题");
    return { ...header, items: items.map(parseSource) };
  }
  if (items !== undefined || !Array.isArray(individual) || studentIds.length < 2 || individual.length !== studentIds.length) {
    throw new PracticeError("分别组题需选择 2～100 名学生，每人仅一份独立题单");
  }
  const remaining = new Set(studentIds);
  const plans = individual.map((entry, index) => {
    const { studentId: id, items: list } = record(entry);
    if (!validId(id) || !remaining.delete(id)) throw new PracticeError("第 " + (index + 1) + " 份题单的接收人重复或不在名单中");
    if (!Array.isArray(list) || !list.length || list.length > 10) {
      throw new PracticeError("学生 #" + id + " 请选择 1～10 道小题");
    }
    return { studentId: id, items: list.map((item, i) => {
      try { return parseSource(item); } catch (error) {
        if (error instanceof PracticeError) throw new PracticeError("学生 #" + id + " 第 " + (i + 1) + " 项" + error.message);
        throw error;
      }
    }) };
  });
  return { ...header, individual: plans };
}

type SourceRow = {
  submissionId: number; caseIndex: number; problemId: number; input: string; expectedOutput: string;
  examId: number | null; submissionType: string; snapshotObjectiveItem: string | null;
};
type OldPractice = {
  practiceId: number; position: number; itemNumber: number; problemId: number; snapshotObjectiveItem: string;
};
type Selection = {
  problemId: number; problemTitle: string; itemNumber: number; sourceSubmissionId: number | null;
  fingerprint: string; item: ObjectiveItem;
};

function fingerprint({ kind, stem, options }: ObjectiveItem) {
  // 同题不因所在试卷或分值不同而重复。保留代码中的空白，不按题号或标题去重。
  return createHash("sha256").update(JSON.stringify([kind, stem, options])).digest("hex");
}

function matchesHistoricalCase(item: ObjectiveItem, row: SourceRow) {
  // 日常老数据没有结构化快照，必须逐字核对提交时的题干、选项和标准答案。
  const text = [`第 ${row.caseIndex} 小题`, item.stem, ...item.options.map(o => `${o.label}. ${o.text}`)].join("\n");
  if (row.input.replace(/\r\n?/g, "\n") !== text.replace(/\r\n?/g, "\n") ||
      normalizeObjectiveAnswer(row.expectedOutput) !== normalizeObjectiveAnswer(item.answer)) return false;
  if (!row.examId && row.submissionType !== "exam") return true;
  const original = row.snapshotObjectiveItem && parseObjectiveItems("[" + row.snapshotObjectiveItem + "]")[0];
  return original && fingerprint(original) === fingerprint(item) && original.answer === item.answer;
}

// 小测与定向考试共用来源检查。调用方按每批最多 100 项读取，整组考试不按小测规则去重。
export async function resolveObjectiveSources(
  tx: Prisma.TransactionClient,
  draft: Pick<PracticeDraft, "studentId" | "items">,
  offset = 0,
) {
  const history = draft.items.filter(item => item.submissionId > 0);
  const prior = draft.items.filter(item => item.practiceId);
  const cases = history.length ? await tx.$queryRaw<SourceRow[]>(Prisma.sql`
    SELECT c.submissionId, c.caseIndex, c.input, c.expectedOutput, s.problemId, s.examId, s.submissionType,
           CASE WHEN c.caseIndex > 0 AND json_valid(ep.snapshotObjectiveItems)
             THEN json_extract(ep.snapshotObjectiveItems, '$['||(c.caseIndex-1)||']') END AS snapshotObjectiveItem
    FROM SubmissionCaseResult c JOIN Submission s ON s.id=c.submissionId
    LEFT JOIN ExamProblem ep ON ep.examId=s.examId AND ep.problemId=s.problemId
    WHERE ${accessibleAttempt} AND s.userId=${draft.studentId} AND LOWER(s.language)='objective'
      AND (c.submissionId, c.caseIndex) IN (VALUES ${Prisma.join(history.map(i => Prisma.sql`(${i.submissionId},${i.caseIndex})`))})
    LIMIT 101`) : [];
  const old = prior.length ? await tx.$queryRaw<OldPractice[]>(Prisma.sql`
    SELECT i.practiceId,i.position,i.problemId,i.itemNumber,i.snapshotObjectiveItem
    FROM ObjectivePracticeItem i JOIN ObjectivePracticeRecipient r ON r.practiceId=i.practiceId
    WHERE r.studentId=${draft.studentId} AND r.attemptCount>0
      AND (i.practiceId,i.position) IN (VALUES ${Prisma.join(prior.map(i => Prisma.sql`(${i.practiceId},${i.position})`))})`) : [];
  const sources = draft.items.map((ref, index) => {
    const matching = ref.submissionId ? cases.filter(row =>
      Number(row.submissionId) === ref.submissionId && Number(row.caseIndex) === ref.caseIndex) : [];
    const source = matching[0];
    const problemId = source ? Number(source.problemId) : ref.problemId;
    if (!problemId || (ref.problemId && problemId !== ref.problemId) || (ref.submissionId && matching.length !== 1)) {
      throw new PracticeError(`第 ${offset + index + 1} 项来源不可用，请核对学生和小题号`, 409);
    }
    return { ref, source, problemId };
  });
  // 跨卷仅取选中的小题，避免多份长卷的所有小题进入应用内存。
  const problems = await tx.$queryRaw<{ idx: number; title: string; currentItem: string | null }[]>(Prisma.sql`
    WITH selected(idx, pid, item) AS (VALUES
      ${Prisma.join(sources.map(({ problemId, ref }, i) => Prisma.sql`(${i}, ${problemId}, ${ref.caseIndex})`))})
    SELECT s.idx, p.title, CASE WHEN json_valid(p.objectiveItems)
      THEN json_extract(p.objectiveItems, '$['||(s.item-1)||']') END AS currentItem
    FROM selected s JOIN Problem p ON p.id=s.pid WHERE p.archivedAt IS NULL AND p.problemType='objective'`);
  const byIndex = new Map(problems.map(p => [Number(p.idx), p]));
  return sources.map(({ problemId, ref, source }, index): Selection => {
    const problem = byIndex.get(index);
    const item = problem?.currentItem && parseObjectiveItems("[" + problem.currentItem + "]")[0];
    if (!problem || !item || validateObjectiveItems([item]).length ||
        item.options.some(o => !o.text.trim()) || !Number.isSafeInteger(item.score) ||
        (source && !matchesHistoricalCase(item, source))) {
      throw new PracticeError(`第 ${offset + index + 1} 项已下架、配置无效或历史版本与当前题面不符，请重新选题`, 409);
    }
    if (ref.practiceId) {
      const earlier = old.find(row => Number(row.practiceId) === ref.practiceId && Number(row.position) === ref.position);
      const previous = earlier && parseObjectiveItems("[" + earlier.snapshotObjectiveItem + "]")[0];
      if (!earlier || !previous || Number(earlier.problemId) !== problemId || Number(earlier.itemNumber) !== ref.caseIndex ||
          fingerprint(previous) !== fingerprint(item) || previous.answer !== item.answer) {
        throw new PracticeError(`第 ${offset + index + 1} 项复习记录与当前题目不符，请重新选题`, 409);
      }
    }
    return {
      problemId, problemTitle: problem.title, itemNumber: ref.caseIndex, fingerprint: fingerprint(item),
      sourceSubmissionId: ref.submissionId || null, item,
    };
  });
}

async function resolveOne(
  tx: Prisma.TransactionClient, draft: PracticeDraft, operatorId: number, students: PracticeStudent[],
) {
  const unique = new Map<string, Selection>();
  for (const row of await resolveObjectiveSources(tx, draft)) {
    const previous = unique.get(row.fingerprint);
    if (previous && previous.item.answer !== row.item.answer) throw new PracticeError("存在题面相同但答案冲突的小题，请先核实", 409);
    if (!previous) unique.set(row.fingerprint, row);
  }
  const rows = [...unique.values()];
  const serialized = JSON.stringify({ operatorId, draft, students, rows });
  const totalScore = getObjectiveTotalScore(rows.map(r => r.item));
  if (!validId(totalScore)) throw new PracticeError("小题总分超出范围，请核实分值");
  const revision = createHmac("sha256", previewSecret)
    .update(serialized).digest("hex");
  const publicItems = getPublicObjectiveItems(rows.map(r => r.item));
  const preview: PracticePreview = {
    revision, students, totalScore, duplicateCount: draft.items.length - rows.length,
    items: rows.map((r, i) => ({ ...publicItems[i], problemTitle: r.problemTitle, itemNumber: r.itemNumber })),
  };
  return { preview, rows, bytes: Buffer.byteLength(serialized) };
}

export async function resolvePracticeDraft(
  tx: Prisma.TransactionClient, draft: PracticeDraft | IndividualPracticeDraft, operatorId: number,
) {
  if (draft.dueAt && Date.parse(draft.dueAt) <= Date.now()) throw new PracticeError("截止时间需晚于当前时间");
  const students = await tx.user.findMany({
    where: { id: { in: draft.studentIds }, role: "student" },
    select: { id: true, username: true }, orderBy: { id: "asc" },
  });
  const byId = new Map(students.map(s => [s.id, s]));
  const missing = draft.studentIds.find(id => !byId.has(id));
  if (missing) throw new PracticeError("学生 #" + missing + " 不存在或身份已变化", 409);
  const separate = "individual" in draft;
  const plans = separate ? draft.individual.map(({ studentId, items }): PracticeDraft => ({
    title: draft.title, note: draft.note, mode: draft.mode, studentId, studentIds: [studentId], dueAt: draft.dueAt, items,
  })) : [draft];

  // 按接收人分别核验历史来源并去重。顺序读取以限制大批次的内存峰值。
  const resolved = [];
  let totalBytes = 0;
  for (const plan of plans) {
    const student = byId.get(plan.studentId)!;
    try {
      const result = await resolveOne(tx, plan, operatorId, separate ? [student] : students);
      totalBytes += result.bytes;
      if (totalBytes > 2 * 1024 * 1024) throw new PracticeError("题面总量超过 2 MB，请拆分下发");
      resolved.push({ plan, preview: result.preview, rows: result.rows });
    } catch (error) {
      if (separate && error instanceof PracticeError) {
        throw new PracticeError(student.username + "（#" + student.id + "）" + error.message, error.status);
      }
      throw error;
    }
  }
  // 批次签名同时绑定主学生、逐人预览版本和下发顺序。共用题单沿用原签名。
  const revision = separate ? createHmac("sha256", previewSecret)
    .update(JSON.stringify([draft.studentId, resolved.map(r => r.preview.revision)])).digest("hex")
    : resolved[0].preview.revision;
  return { resolved, revision };
}
