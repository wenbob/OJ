import { accessibleAttempt } from "./archiveAudience";
import { Prisma } from "@prisma/client";
import { asNumbers } from "@/lib/learningArchive";
import { prisma } from "@/lib/prisma";
import type { StaffUser } from "@/lib/staffAccess";

export type TrackingFilter = "all" | "assignment" | "exam";
export type TrackingPeriod = {
  attempted: number;
  submissions: number;
  firstPassed: number;
  passed: number;
};
type TrackingSource = {
  id: number;
  kind: "assignment" | "exam";
  title: string;
  status: string;
  problemType: "programming" | "objective";
  createdAt: number;
  anchor: number | null;
  dueAt: number | null;
  recordStatus: string | null;
  score: number | null;
  archivedAt: number | null;
  directed: number;
  total: number;
  completed: number;
  maxScore: number | null;
};
export type TrackingItem = TrackingSource & {
  beforeStart: number | null;
  afterEnd: number | null;
  same: { before: TrackingPeriod; after: TrackingPeriod };
  fresh: { before: TrackingPeriod; after: TrackingPeriod };
  categories: string[];
  retestIds: number[];
};
export type TrackingPage = {
  rows: TrackingItem[];
  page: number;
  hasMore: boolean;
  measuredAt: number;
};

const pageSize = 6;
const windowMs = 30 * 86400000;
const { sql, empty } = Prisma;
const timeMs = (value: Prisma.Sql) => sql`CASE WHEN typeof(${value})='integer' THEN ${value}
  ELSE ROUND((julianday(${value})-2440587.5)*86400000) END`;

// Include all student assignments, but only exams the viewer can manage.
// A public exam without a record is not evidence of a personal assignment.
function sources(studentId: number, viewer: StaffUser, kind: TrackingFilter, page: number) {
  return sql`WITH entries AS (
    SELECT a.id,'assignment' kind,a.title,a.status,'programming' problemType,
      ${timeMs(sql`a.createdAt`)} createdAt,${timeMs(sql`a.createdAt`)} anchor,
      ${timeMs(sql`a.dueAt`)} dueAt,NULL recordStatus,NULL score,
      ${timeMs(sql`a.archivedAt`)} archivedAt,0 directed,
      count(ap.id) total,count(ap.completedAt) completed,NULL maxScore
    FROM LearningAssignment a LEFT JOIN LearningAssignmentProblem ap ON ap.assignmentId=a.id
    WHERE a.studentId=${studentId} AND ${kind}!='exam'
    GROUP BY a.id
    UNION ALL
    SELECT e.id,'exam',e.title,e.status,e.examType,
      ${timeMs(sql`e.createdAt`)},${timeMs(sql`r.startedAt`)},
      ${timeMs(sql`r.startedAt`)} + e.durationMin*60000,r.status,r.totalScore,
      ${timeMs(sql`e.archivedAt`)},coalesce(aud.restricted,0),
      count(ep.id),0,sum(coalesce(ep.snapshotScore,ep.score))
    FROM Exam e LEFT JOIN ExamRecord r ON r.examId=e.id AND r.userId=${studentId}
      LEFT JOIN ExamAudience aud ON aud.examId=e.id
      LEFT JOIN ExamAudienceMember m ON m.examId=e.id AND m.studentId=${studentId}
      LEFT JOIN ExamProblem ep ON ep.examId=e.id
    WHERE ${kind}!='assignment' ${viewer.role === "teacher" ? sql`AND e.createdById=${viewer.id}` : empty}
      AND ((r.id IS NOT NULL AND coalesce(aud.restricted,0)=0) OR (aud.restricted=1 AND m.studentId IS NOT NULL))
    GROUP BY e.id
  ) SELECT * FROM entries ORDER BY coalesce(anchor,createdAt) DESC,kind,id DESC
    LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}`;
}

type PeriodRow = TrackingPeriod & {
  kind: TrackingSource["kind"];
  id: number;
  series: "same" | "fresh";
  period: "before" | "after";
  categories: string;
  retestIds: string;
};

function metrics(studentId: number, viewer: StaffUser, page: TrackingSource[], measuredAt: number) {
  // Scope the joins to the current six cards. The query reads no source code,
  // answer keys or test data, and returns at most four summaries per card.
  const cards = JSON.stringify(page.map(({ kind, id, anchor, problemType }) => ({ kind, id, anchor, problemType })));
  return sql`WITH cards AS (
    SELECT json_extract(value,'$.kind') kind,json_extract(value,'$.id') id,
      json_extract(value,'$.anchor') anchor,json_extract(value,'$.problemType') problemType
    FROM json_each(${cards})
  ), targets AS (
    SELECT c.kind,c.id,ap.problemId pid,trim(ap.problemCategory) category,ap."order" pos
    FROM cards c JOIN LearningAssignmentProblem ap ON c.kind='assignment' AND ap.assignmentId=c.id
    UNION ALL
    SELECT c.kind,c.id,ep.problemId pid,trim(p.category),ep."order"
    FROM cards c JOIN ExamProblem ep ON c.kind='exam' AND ep.examId=c.id
      JOIN Problem p ON p.id=ep.problemId
  ), history AS (
    SELECT s.id sid,s.problemId pid,s.status,${timeMs(sql`s.createdAt`)} stamp,trim(p.category) category,
      CASE WHEN lower(s.language)='objective' THEN 'objective' ELSE 'programming' END problemType,
      s.examId,e.createdById
    FROM Submission s JOIN Problem p ON p.id=s.problemId LEFT JOIN Exam e ON e.id=s.examId
    WHERE ${accessibleAttempt} AND s.userId=${studentId}
  ), facts AS (
    SELECT h.*,min(stamp) OVER (PARTITION BY pid,problemType) firstAt FROM history h
  ), scoped AS (
    SELECT c.kind,c.id,f.pid,f.status,f.stamp,f.sid,
      CASE WHEN t.pid IS NOT NULL THEN 'same' ELSE 'fresh' END series,
      CASE WHEN f.stamp<c.anchor THEN 'before' ELSE 'after' END period
    FROM cards c JOIN facts f ON f.problemType=c.problemType
      AND f.stamp>=c.anchor-${windowMs} AND f.stamp<c.anchor+${windowMs} AND f.stamp<=${measuredAt}
      LEFT JOIN targets t ON t.kind=c.kind AND t.id=c.id AND t.pid=f.pid
    WHERE c.anchor IS NOT NULL
      ${viewer.role === "teacher" ? sql`AND (f.examId IS NULL OR f.createdById=${viewer.id})` : empty}
      AND (t.pid IS NOT NULL OR (
        f.category!='' AND f.firstAt>=c.anchor-${windowMs}
        AND ((f.stamp<c.anchor AND f.firstAt<c.anchor) OR f.firstAt>=c.anchor)
        AND EXISTS (SELECT 1 FROM targets x WHERE x.kind=c.kind AND x.id=c.id AND x.category=f.category)
      ))
  ), ordered AS (
    SELECT *,row_number() OVER (PARTITION BY kind,id,series,period,pid ORDER BY stamp,sid) attempt
    FROM scoped
  ), questions AS (
    SELECT kind,id,series,period,pid,count(*) submissions,
      max(attempt=1 AND status='Accepted') firstPassed,max(status='Accepted') passed
    FROM ordered GROUP BY kind,id,series,period,pid
  ), totals AS (
    SELECT kind,id,series,period,count(*) attempted,sum(submissions) submissions,
      sum(firstPassed) firstPassed,sum(passed) passed
    FROM questions GROUP BY kind,id,series,period
  ), eligible AS (
    SELECT t.kind,t.id,t.pid,
      row_number() OVER (PARTITION BY t.kind,t.id ORDER BY
        CASE WHEN q.passed=0 THEN 0 WHEN q.pid IS NULL THEN 1 ELSE 2 END,t.pos,t.pid) priority
    FROM targets t JOIN cards c ON c.id=t.id AND c.kind=t.kind
      JOIN Problem p ON p.id=t.pid
      LEFT JOIN questions q ON q.id=t.id AND q.kind=t.kind AND q.pid=t.pid AND q.series='same' AND q.period='after'
    WHERE c.anchor IS NOT NULL AND c.problemType='programming' AND p.archivedAt IS NULL
      AND p.problemType='programming' AND EXISTS(SELECT 1 FROM TestCase tc WHERE tc.problemId=t.pid)
      AND NOT EXISTS (
        SELECT 1 FROM LearningAssignmentProblem ap JOIN LearningAssignment a ON a.id=ap.assignmentId
        WHERE ap.problemId=t.pid AND ap.completedAt IS NULL AND a.status='active' AND a.studentId=${studentId}
      )
  ), options AS (
    SELECT c.kind,c.id,
      (SELECT json_group_array(DISTINCT t.category) FROM targets t
        WHERE t.kind=c.kind AND t.id=c.id AND t.category!='') categories,
      (SELECT json_group_array(pid) FROM (SELECT pid FROM eligible x
        WHERE x.kind=c.kind AND x.id=c.id AND x.priority<=10 ORDER BY priority)) retestIds
    FROM cards c
  )
  SELECT o.kind,o.id,o.categories,o.retestIds,v.series,v.period,
    v.attempted,v.submissions,v.firstPassed,v.passed
  FROM options o LEFT JOIN totals v ON v.id=o.id AND v.kind=o.kind`;
}

function blank(): TrackingPeriod {
  return { attempted: 0, submissions: 0, passed: 0, firstPassed: 0 };
}

export async function getLearningTracking(
  studentId: number,
  viewer: StaffUser,
  kind: TrackingFilter,
  page: number,
  measuredAt = Date.now(),
): Promise<TrackingPage | null> {
  return prisma.$transaction(async (tx) => {
    const student = await tx.user.findFirst({ where: { id: studentId, role: "student" }, select: { id: true } });
    if (!student) return null;
    const items = asNumbers<TrackingSource[]>(await tx.$queryRaw(sources(studentId, viewer, kind, page)));
    const visible = items.slice(0, pageSize);
    const periods = visible.length
      ? asNumbers<PeriodRow[]>(await tx.$queryRaw(metrics(studentId, viewer, visible, measuredAt)))
      : [];
    const rows = visible.map((entry) => {
      const result: TrackingItem = {
        ...entry,
        beforeStart: entry.anchor === null ? null : entry.anchor - windowMs,
        afterEnd: entry.anchor === null ? null : Math.min(measuredAt, entry.anchor + windowMs),
        same: { before: blank(), after: blank() },
        fresh: { before: blank(), after: blank() },
        categories: [],
        retestIds: [],
      };
      for (const row of periods) {
        if (entry.id !== row.id || entry.kind !== row.kind) continue;
        result.categories = JSON.parse(row.categories);
        result.retestIds = JSON.parse(row.retestIds);
        if (row.series && row.period) {
          const { attempted, submissions, firstPassed, passed } = row;
          result[row.series][row.period] = { attempted, submissions, firstPassed, passed };
        }
      }
      return result;
    });
    return { rows, page, measuredAt, hasMore: items.length > pageSize };
  });
}
