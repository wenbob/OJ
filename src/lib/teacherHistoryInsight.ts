import { Prisma } from "@prisma/client";
import { localDay, reasonOptions } from "./archiveShared";
import type { LearningWindow } from "./learningAnalytics";
import { groupSql, type ArchiveDb } from "./learningArchive";
import { prisma } from "./prisma";

export type HistoryCategory = {
  category: string;
  type: "programming" | "objective";
  wrong: number;
  relapse: number;
  repeated: number;
  blank: number;
  diagnoses: { reason: string; count: number }[];
};

type CategoryRow = {
  category: string;
  isProgram: bigint;
  wrong: bigint;
  relapse: bigint;
  repeated: bigint;
  blank: bigint;
  reason: string | null;
  occurrences: bigint | null;
};

// The archive uses inclusive Beijing calendar dates. A prior AC outside the
// selected range can still establish that a new error is a relapse.
export async function getTeacherHistoryCategories(
  studentId: number, window: LearningWindow, db: ArchiveDb = prisma, now = Date.now(),
): Promise<HistoryCategory[] | undefined> {
  if (!Number.isSafeInteger(studentId) || studentId < 1) return;
  const filters = new URLSearchParams();
  if (window !== "all") {
    filters.set("from", localDay(now - (window === "7d" ? 6 : 29) * 86_400_000));
    filters.set("to", localDay(now));
  }
  // Only aggregate fields leave SQLite. Never select diagnosis notes,
  // student reflections or unrecognized reason strings into the AI input.
  const rows = await db.$queryRaw<CategoryRow[]>(Prisma.sql`${groupSql(studentId, filters)},
    totals AS (
      SELECT coalesce(nullif(trim(category),''),'未分类') category, kind='programming' isProgram,
        sum(scopeErrors > 0) wrong, sum(scopeRelapse) relapse,
        sum(scopeErrors >= 3) repeated, sum(scopeBlanks > 0) blank
      FROM filtered WHERE scopeErrors > 0 OR scopeBlanks > 0
      GROUP BY 1,2 ORDER BY count(*) DESC, 1,2 LIMIT 25
    ), diagnoses AS (
      SELECT coalesce(nullif(trim(p.category),''),'未分类') category, r.kind='programming' isProgram,
        d.reason, count(*) occurrences
      FROM ranked r JOIN Problem p ON p.id=r.pid
      JOIN LearningObservation d ON d.studentId=r.uid AND d.submissionId=r.sid AND d.itemNumber=r.item
      JOIN User reviewer ON reviewer.id=d.authorId AND reviewer.role IN ('teacher','admin')
      WHERE r.inScope AND (r.failed OR r.result='blank') AND d.kind='diagnosis'
        AND d.reason IN (${Prisma.join(reasonOptions)})
      GROUP BY 1,2,3
    )
    SELECT t.category,t.isProgram,t.wrong,t.relapse,t.repeated,t.blank,d.reason,d.occurrences
    FROM totals t LEFT JOIN diagnoses d ON t.category=d.category AND t.isProgram=d.isProgram
    ORDER BY t.category,t.isProgram,d.reason`);
  const categories: HistoryCategory[] = [];
  for (const row of rows) {
    const type = row.isProgram ? "programming" : "objective";
    let current = categories.at(-1);
    if (!current || current.category !== row.category || current.type !== type) {
      current = { category: row.category, type, wrong: Number(row.wrong), relapse: Number(row.relapse),
        repeated: Number(row.repeated), blank: Number(row.blank), diagnoses: [] };
      categories.push(current);
    }
    if (row.reason && reasonOptions.includes(row.reason)) {
      current.diagnoses.push({ reason: row.reason, count: Number(row.occurrences) });
    }
  }
  return categories.length ? categories : undefined;
}
