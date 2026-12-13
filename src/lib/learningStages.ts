import { accessibleAttempt } from "./archiveAudience";
import { Prisma } from "@prisma/client";
import type { StaffUser } from "./staffAccess";
import { inferProblemLevelSql } from "./learningLabelRules";
import { integer, LearningLabelError } from "./learningLabelValidation";
import type { LearningStageData, StageSuggestion } from "./learningLabelTypes";

type Db = Prisma.TransactionClient;

function parseDate(value: unknown) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(value + "T00:00:00Z");
    if (Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value) return value;
  }
  throw new LearningLabelError("请选择有效日期。");
}

async function requireStudent(db: Db, studentId: number) {
  const student = await db.user.findFirst({ where: { id: studentId, role: "student" }, select: { id: true } });
  if (!student) throw new LearningLabelError("学生不存在", 404);
}

type StageRow = {
  id: bigint;
  startDate: string;
  endDate: string | null;
  level: bigint;
  revision: bigint;
  createdById: bigint | null;
  creator: string | null;
};
type DayCount = { day: string; level: bigint | null; count: bigint; total: bigint };

// One vote per problem and Beijing day. Repeated failures on a single problem
// must not determine a student's stage. Split gaps rather than guessing holidays.
function suggestStages(days: DayCount[], stages: StageRow[]) {
  const suggestions: StageSuggestion[] = [];
  let active: StageSuggestion | undefined;
  for (const row of days) {
    if (!row.level || Number(row.count) * 2 <= Number(row.total)) {
      active = undefined;
      continue;
    }
    const previous = active?.endDate;
    if (!active || !previous || active.level !== Number(row.level)
        || Date.parse(row.day) - Date.parse(previous) > 14 * 86_400_000
        || stages.some((s) => s.startDate > previous && s.startDate <= row.day)) {
      active = { startDate: row.day, endDate: row.day, level: Number(row.level), count: 0, total: 0 };
      suggestions.push(active);
    }
    active.endDate = row.day;
    active.count += Number(row.count);
    active.total += Number(row.total);
  }
  return suggestions.reverse();
}

export async function getLearningStages(db: Db, user: StaffUser, studentId: number): Promise<LearningStageData> {
  await requireStudent(db, integer(studentId, "学生编号"));
  const stages = await db.$queryRaw<StageRow[]>`
    SELECT s.id, s.startDate, s.endDate, s.level, s.revision, s.createdById, u.username AS creator
    FROM StudentLearningStage s LEFT JOIN User u ON u.id = s.createdById
    WHERE s.studentId = ${studentId} ORDER BY s.startDate DESC`;
  const days = await db.$queryRaw<DayCount[]>(Prisma.sql`
    WITH entries AS (
      SELECT problemId, createdAt FROM Submission s WHERE ${accessibleAttempt} AND userId = ${studentId}
      UNION ALL
      SELECT i.problemId, a.createdAt FROM ObjectivePracticeAttempt a
      JOIN ObjectivePracticeItem i ON i.practiceId = a.practiceId
      WHERE a.studentId = ${studentId} AND i.problemId IS NOT NULL
    ), attempts AS (
      SELECT DISTINCT s.problemId,
        date(CASE WHEN typeof(s.createdAt) IN ('integer','real') THEN datetime(s.createdAt / 1000.0, 'unixepoch')
                  ELSE s.createdAt END, '+8 hours') AS day
      FROM entries s
    ), scores AS (
      SELECT a.day, COALESCE(l.level, ${inferProblemLevelSql()}) AS level, COUNT(*) AS votes
      FROM attempts a JOIN Problem p ON p.id = a.problemId
      LEFT JOIN ProblemLearningLabel l ON l.problemId = p.id AND l.itemNumber = 0 AND l.stale = 0
      WHERE a.day IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM StudentLearningStage st WHERE st.studentId = ${studentId}
          AND a.day >= st.startDate AND (st.endDate IS NULL OR a.day <= st.endDate)
      )
      GROUP BY a.day, 2
    ), ranked AS (
      SELECT day, level, votes AS count, SUM(votes) OVER (PARTITION BY day) AS total,
        ROW_NUMBER() OVER (PARTITION BY day ORDER BY votes DESC, level) AS pos
      FROM scores
    )
    SELECT day, level, count, total FROM ranked WHERE pos = 1 ORDER BY day
  `);
  return {
    stages: stages.map((row) => ({
      id: Number(row.id), level: Number(row.level), revision: Number(row.revision),
      startDate: row.startDate, endDate: row.endDate, creator: row.creator,
      canEdit: user.role === "admin" || Number(row.createdById) === user.id,
    })),
    unmarkedDays: days.length,
    suggestions: suggestStages(days, stages),
    today: new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10),
  };
}

export async function changeLearningStage(
  tx: Db, user: StaffUser, body: Record<string, unknown>, remove = false,
) {
  const studentId = integer(body.studentId, "学生编号");
  await requireStudent(tx, studentId);
  const id = remove || body.id !== undefined ? integer(body.id, "阶段编号") : null;
  const revision = id ? integer(body.revision, "记录版本") : null;
  const owned = user.role === "admin" ? Prisma.empty : Prisma.sql`AND createdById = ${user.id}`;
  const target = Prisma.sql`id = ${id} AND studentId = ${studentId} ${owned}`;
  const stale = new LearningLabelError("阶段已被修改，请刷新后再调整。", 409);
  if (id) {
    const [row] = await tx.$queryRaw<{ revision: bigint }[]>(Prisma.sql`
      SELECT revision FROM StudentLearningStage WHERE ${target}`);
    if (!row) throw new LearningLabelError("未找到可维护的学习阶段。", 404);
    if (Number(row.revision) !== revision) throw stale;
    if (remove) {
      if (await tx.$executeRaw(Prisma.sql`DELETE FROM StudentLearningStage WHERE ${target} AND revision = ${revision}`) !== 1) throw stale;
      return;
    }
  }
  const level = integer(body.level, "级别", 1, 8);
  const startDate = parseDate(body.startDate);
  const endDate = body.endDate === null ? null : parseDate(body.endDate);
  if (endDate && endDate < startDate) throw new LearningLabelError("结束日不能早于开始日。");
  const conflict = await tx.$queryRaw<{ id: bigint }[]>`
    SELECT id FROM StudentLearningStage
    WHERE studentId = ${studentId} AND id <> ${id ?? -1}
      AND (endDate IS NULL OR endDate >= ${startDate}) AND startDate <= ${endDate ?? "9999-12-31"} LIMIT 1`;
  if (conflict.length) throw new LearningLabelError("日期与已有阶段重叠，请先调整该阶段的起止日期。", 409);
  if (id) {
    const changed = await tx.$executeRaw(Prisma.sql`
      UPDATE StudentLearningStage SET level = ${level}, startDate = ${startDate}, endDate = ${endDate},
        updatedAt = ${Date.now()}, revision = revision + 1 WHERE ${target} AND revision = ${revision}`);
    if (changed !== 1) throw stale;
  } else {
    await tx.$executeRaw`
      INSERT INTO StudentLearningStage (studentId, level, startDate, endDate, createdById, updatedAt)
      VALUES (${studentId}, ${level}, ${startDate}, ${endDate}, ${user.id}, ${Date.now()})`;
  }
}
