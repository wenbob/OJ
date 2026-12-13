import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { inferProblemLevel, inferProblemTopics } from "./learningLabelRules";
import { labelBatchLimit, type LabelReviewRow, type LearningLabelDraft } from "./learningLabelTypes";
import { asRecord, integer, LearningLabelError } from "./learningLabelValidation";
import { parseObjectiveItems } from "./objectiveProblem";
import { buildPaginationMeta } from "./pagination";

type Db = Prisma.TransactionClient;
const fields = {
  id: true, title: true, category: true, difficulty: true, description: true,
  problemType: true, objectiveItems: true,
} as const;
type SourceProblem = Prisma.ProblemGetPayload<{ select: typeof fields }>;
type ReviewIndex = {
  problemId: bigint;
  itemNumber: bigint;
  level: bigint | null;
  topics: string | null;
  revision: bigint | null;
  stale: bigint | null;
  parentLevel: bigint | null;
};

function fingerprint(problem: SourceProblem) {
  return createHash("sha256").update(JSON.stringify([
    problem.id, problem.title, problem.category, problem.difficulty, problem.description,
    problem.problemType, problem.objectiveItems,
  ])).digest("hex");
}

export type LabelFilter = {
  type: "programming" | "objective" | "items";
  state: "pending" | "reviewed" | "all";
  q: string;
  page: number;
};

export function readLabelFilter(params: URLSearchParams): LabelFilter {
  const type = params.get("type");
  const state = params.get("state");
  const page = Number(params.get("page"));
  return {
    type: type === "objective" || type === "items" ? type : "programming",
    state: state === "reviewed" || state === "all" ? state : "pending",
    q: params.get("q")?.trim().slice(0, 100) ?? "",
    page: Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1_000_000) : 1,
  };
}

async function loadSources(db: Db, ids: number[]) {
  const problems = await db.problem.findMany({
    where: { id: { in: [...new Set(ids)] }, archivedAt: null },
    select: fields,
  });
  return new Map(problems.map((p) => [p.id, {
    source: p, fingerprint: fingerprint(p),
    items: p.problemType === "objective" ? parseObjectiveItems(p.objectiveItems) : [],
  }]));
}

export async function listProblemLabels(db: Db, filter: LabelFilter) {
  const pageSize = 20;
  const items = filter.type === "items";
  const itemNumber = items ? Prisma.sql`item.key + 1` : Prisma.sql`0`;
  const expand = items ? Prisma.sql`JOIN json_each(
    CASE WHEN json_valid(p.objectiveItems) AND substr(ltrim(p.objectiveItems), 1, 1) = '['
      THEN p.objectiveItems ELSE '[]' END
  ) item` : Prisma.empty;
  const search = filter.q ? Prisma.sql`AND (
    instr(lower(p.title), lower(${filter.q})) > 0 OR instr(lower(p.category), lower(${filter.q})) > 0
    OR CAST(p.id AS TEXT) = ${filter.q.replace(/^#/, "")}
  )` : Prisma.empty;
  const status = filter.state === "pending" ? Prisma.sql`AND (l.revision IS NULL OR l.stale = 1)`
    : filter.state === "reviewed" ? Prisma.sql`AND l.stale = 0` : Prisma.empty;
  const from = Prisma.sql`FROM Problem p ${expand}
    LEFT JOIN ProblemLearningLabel l ON l.problemId = p.id AND l.itemNumber = ${itemNumber}
    LEFT JOIN ProblemLearningLabel base ON base.problemId = p.id AND base.itemNumber = 0 AND base.stale = 0
    WHERE p.archivedAt IS NULL AND p.problemType = ${filter.type === "programming" ? "programming" : "objective"}
    ${search} ${status}`;
  const [count] = await db.$queryRaw<{ total: bigint }[]>(Prisma.sql`SELECT COUNT(*) AS total ${from}`);
  const total = Number(count.total);
  const page = Math.min(filter.page, Math.max(1, Math.ceil(total / pageSize)));
  const index = await db.$queryRaw<ReviewIndex[]>(Prisma.sql`
    SELECT p.id AS problemId, ${itemNumber} AS itemNumber,
      l.level, l.topics, l.revision, l.stale, base.level AS parentLevel
    ${from} ORDER BY p.id DESC, itemNumber ASC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `);
  const problems = await loadSources(db, index.map((row) => Number(row.problemId)));
  const rows: LabelReviewRow[] = [];
  for (const row of index) {
    const problem = problems.get(Number(row.problemId));
    if (!problem) continue;
    const n = Number(row.itemNumber);
    const item = problem.items[n - 1];
    if (n && !item) continue;
    const p = problem.source;
    const state = !row.revision ? "new" : row.stale ? "stale" : "reviewed";
    const suggestedLevel = (items && row.parentLevel ? Number(row.parentLevel) : inferProblemLevel(p))
      ?? inferProblemLevel({ title: item?.stem ?? p.description });
    const suggestedTopics = inferProblemTopics({
      category: p.category, title: p.title, stem: item?.stem,
      description: items ? undefined : p.description,
    });
    rows.push({
      problemId: p.id, itemNumber: n, revision: Number(row.revision ?? 0), fingerprint: problem.fingerprint,
      title: p.title, category: p.category, preview: (item?.stem ?? p.description).slice(0, 600),
      kind: n ? item.kind : p.problemType === "programming" ? "programming" : "objective",
      state, suggestedLevel, suggestedTopics,
      level: state === "reviewed" ? (row.level ? Number(row.level) : null) : suggestedLevel,
      topics: state === "reviewed" ? JSON.parse(row.topics ?? "[]") : suggestedTopics,
    });
  }
  return { rows, pagination: buildPaginationMeta({ page, pageSize, total }) };
}

export function parseLabelBatch(value: unknown): LearningLabelDraft[] {
  if (!Array.isArray(value) || !value.length || value.length > labelBatchLimit) {
    throw new LearningLabelError(`每次请审核 1–${labelBatchLimit} 个标签。`);
  }
  const seen = new Set<string>();
  return value.map((item) => {
    const row = asRecord(item);
    const problemId = integer(row.problemId, "题目编号");
    const itemNumber = integer(row.itemNumber, "小题编号", 0);
    const key = problemId + ":" + itemNumber;
    if (seen.has(key)) throw new LearningLabelError("同一题目或小题不能重复审核。");
    seen.add(key);
    const revision = integer(row.revision, "标签版本", 0);
    const level = row.level === null ? null : integer(row.level, "级别", 1, 8);
    if (typeof row.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(row.fingerprint)) {
      throw new LearningLabelError("题面版本缺失，请刷新。");
    }
    if (!Array.isArray(row.topics) || row.topics.length > 8) throw new LearningLabelError("每题最多 8 个知识点。");
    const topics = Array.from(new Set(row.topics.map((text) => {
      if (typeof text !== "string" || !text.trim() || text.trim().length > 24 || /[,，、;；\r\n]/.test(text)) {
        throw new LearningLabelError("每个知识点需要 1–24 个字符。");
      }
      return text.trim();
    })));
    if (!topics.length && level === null) throw new LearningLabelError("请至少选择级别或填写一个知识点。");
    return { problemId, itemNumber, revision, level, topics, fingerprint: row.fingerprint };
  });
}

export async function saveProblemLabels(tx: Db, adminId: number, drafts: LearningLabelDraft[]) {
  const problems = await loadSources(tx, drafts.map((row) => row.problemId));
  const timestamp = Date.now();
  for (const row of drafts) {
    const { problemId, itemNumber, revision, level } = row;
    const p = problems.get(problemId);
    if (!p || p.fingerprint !== row.fingerprint || itemNumber > p.items.length) {
      throw new LearningLabelError(`题目 #${problemId} 已变化或已下架，本批未保存，请刷新后重新审核。`, 409);
    }
    const topics = JSON.stringify(row.topics);
    const changed = revision === 0
      ? await tx.$executeRaw`
        INSERT INTO ProblemLearningLabel (problemId, itemNumber, level, topics, createdById, updatedAt)
        VALUES (${problemId}, ${itemNumber}, ${level}, ${topics}, ${adminId}, ${timestamp})
        ON CONFLICT (problemId, itemNumber) DO NOTHING`
      : await tx.$executeRaw`
        UPDATE ProblemLearningLabel SET level = ${level}, topics = ${topics}, updatedAt = ${timestamp},
          revision = revision + 1, stale = 0
        WHERE problemId = ${problemId} AND itemNumber = ${itemNumber} AND revision = ${revision}`;
    if (changed !== 1) throw new LearningLabelError(`题目 #${problemId} 的标签已被修改，本批未保存，请刷新后再试。`, 409);
  }
}

