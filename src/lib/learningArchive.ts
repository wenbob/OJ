import { accessibleAttempt } from "@/lib/archiveAudience";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { inferProblemLevelSql, inferProblemTopics } from "./learningLabelRules";
import { groupTopicValues, repeatThreshold } from "./archiveShared";
import type {
  ArchiveList,
  ArchiveRow,
  ArchiveAttempt,
  ArchiveNote,
  HistoryResult,
  Diagnostic,
} from "./archiveShared";

export type ArchiveDb = Pick<Prisma.TransactionClient, "$queryRaw">;
const sql = Prisma.sql;
const nil = Prisma.empty;
export function pageNumber(q: URLSearchParams) {
  const n = Number(q.get("page"));
  return Number.isInteger(n) && n >= 1 && n <= 1000000 ? n : 1;
}
export class ArchiveError extends Error {}
export function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
}
const groupLabels = sql`CASE WHEN json_array_length(topics)>0 THEN topics ELSE json_array(category) END`;
function day(value: string | null) {
  if (!value) return "";
  if (
    !/^\d{4}-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new ArchiveError("请选择有效日期");
  return value;
}
// Only parameters are bound into these queries. Keep test-case text out of the
// programming branch entirely: a programming case is not an attempted question.
export const timeMs = (field: Prisma.Sql) =>
  sql`CASE WHEN typeof(${field})='integer' THEN ${field} ELSE ROUND((julianday(${field})-2440587.5)*86400000) END`;
const publicText = (field: Prisma.Sql) => sql`json_extract(${field},'$.stem')||char(10)||
  (SELECT group_concat(json_extract(opt.value,'$.label')||'. '||json_extract(opt.value,'$.text'),char(10))
    FROM json_each(${field},'$.options') opt)`;
const safeItems = (field: Prisma.Sql) => sql`CASE WHEN json_valid(${field}) THEN ${field} ELSE '[]' END`;
const currentItem = sql`json_extract(${safeItems(sql`p.objectiveItems`)},'$['||(a.item-1)||']')`;
function eventSql(studentId: number | null, problemId?: number) {
  if ((studentId !== null && !positiveId(studentId)) || (problemId !== undefined && !positiveId(problemId)))
    throw new ArchiveError("无效的学生或题目");
  const student = studentId ? sql` AND s.userId=${studentId}` : nil;
  const problem = problemId ? sql` AND s.problemId=${problemId}` : nil;
  const original = sql`json_extract(${safeItems(sql`ep.snapshotObjectiveItems`)},'$['||(c.caseIndex-1)||']')`;
  // Version identity includes the historical prompt, options and server verdict key.
  // No answer key or identity material ever leaves this CTE.
  return sql`WITH attempts AS (
    SELECT 's'||s.id||'-'||coalesce(c.caseIndex,0) anchor,s.id sid, s.userId uid, s.problemId pid,
      ${timeMs(sql`s.createdAt`)} stamp,
      CASE WHEN s.submissionType='exam' THEN 'exam' WHEN s.learningAssignmentId IS NOT NULL THEN 'assignment' ELSE 'daily' END source,
      s.examId, NULL practiceId,NULL position,0 num,coalesce(c.caseIndex,0) item,
      CASE WHEN lower(s.language)='objective' THEN 1 ELSE 0 END objective,
      CASE WHEN lower(s.language)='objective' AND c.id IS NULL THEN 'missing'
        WHEN c.id IS NOT NULL AND trim(coalesce(c.actualOutput,''))='' THEN 'blank'
        ELSE coalesce(c.status,s.status) END verdict,
      c.actualOutput response, c.expectedOutput secret,
      CASE WHEN c.id IS NOT NULL THEN replace(c.input,char(13)||char(10),char(10)) END prompt,
      CASE WHEN c.id IS NOT NULL AND s.examId IS NOT NULL THEN ${original} END snapshot,
      ep.snapshotTitle savedTitle,s.passedCount,s.totalCount
    FROM Submission s JOIN User u ON u.id=s.userId AND u.role='student'
    LEFT JOIN SubmissionCaseResult c ON lower(s.language)='objective' AND c.submissionId=s.id AND c.caseIndex>0
    LEFT JOIN ExamProblem ep ON ep.examId=s.examId AND ep.problemId=s.problemId
    WHERE ${accessibleAttempt} ${student} ${problem}
    UNION ALL
    SELECT 'r'||t.practiceId||'-'||t.attemptNumber||'-'||i.position,0,t.studentId,i.problemId,${timeMs(sql`t.createdAt`)},
      o.mode,NULL,t.practiceId,i.position,t.attemptNumber,i.itemNumber,1,
      CASE WHEN coalesce(json_extract(t.answers,'$['||(i.position-1)||']'),'')='' THEN 'blank'
        WHEN json_extract(t.correct,'$['||(i.position-1)||']') THEN 'Accepted' ELSE 'Wrong Answer' END,
      json_extract(t.answers,'$['||(i.position-1)||']'),json_extract(i.snapshotObjectiveItem,'$.answer'),
      '第 '||i.itemNumber||' 小题'||char(10)||${publicText(sql`i.snapshotObjectiveItem`)},
      i.snapshotObjectiveItem,i.problemTitle,t.correctCount,o.itemCount
    FROM ObjectivePracticeAttempt t JOIN ObjectivePracticeItem i ON i.practiceId=t.practiceId
    JOIN ObjectivePractice o ON o.id=t.practiceId JOIN User u ON t.studentId=u.id AND u.role='student'
    WHERE i.problemId IS NOT NULL ${studentId ? sql`AND t.studentId=${studentId}` : nil}
      ${problemId ? sql`AND i.problemId=${problemId}` : nil}
  ), versions AS (
    SELECT a.*,date(stamp/1000.0,'unixepoch','+8 hours') day,
      CASE WHEN objective=0 THEN 'programming'
        WHEN item=0 OR coalesce(prompt,'')='' THEN anchor
        ELSE json_array(prompt,secret) END versionKey,
      CASE WHEN item>0 THEN ${currentItem} END curr
    FROM attempts a JOIN Problem p ON p.id=a.pid
  ), cleaned AS (
    SELECT *,replace(replace(replace(replace(replace(response,' ',''),char(9),''),char(10),''),char(13),''),'　','') compact FROM versions
  ), matched AS (
    SELECT v.*,CASE WHEN objective=0 THEN 1 WHEN item>0 AND curr IS NOT NULL
      AND prompt=replace('第 '||item||' 小题'||char(10)||${publicText(sql`curr`)},char(13)||char(10),char(10))
      AND upper(trim(secret))=upper(trim(json_extract(curr,'$.answer')))
      AND (source<>'exam' OR snapshot IS NOT NULL)
      AND (snapshot IS NULL OR (json_extract(snapshot,'$.kind')=json_extract(curr,'$.kind')
        AND json_extract(snapshot,'$.stem')=json_extract(curr,'$.stem')
        AND json_extract(snapshot,'$.options')=json_extract(curr,'$.options')
        AND json_extract(snapshot,'$.answer')=json_extract(curr,'$.answer')))
      THEN 1 ELSE 0 END matched,
      CASE WHEN instr(response,'：')>0 OR instr(response,':')>0 OR instr(response,'.')>0 OR instr(response,'、')>0
        THEN substr(compact,-1) ELSE compact END normalized
    FROM cleaned v
  ), events AS (
    SELECT a.*,st.level stage,
      CASE WHEN objective=0 THEN 'programming'
        ELSE coalesce(json_extract(snapshot,'$.kind'),CASE WHEN matched THEN json_extract(curr,'$.kind') END,'unknown') END kind,
      CASE WHEN objective=1 AND verdict='Wrong Answer' AND NOT (
          length(normalized)=1 AND instr(prompt,char(10)||upper(normalized)||'. ')>0
          AND (length(compact)=1 OR (substr(compact,-2,1) IN ('：',':','.','、')
            AND substr(compact,1,length(compact)-2)<>'' AND substr(compact,1,length(compact)-2) NOT GLOB '*[^0-9]*')))
        THEN 'invalid' ELSE verdict END result
    FROM matched a LEFT JOIN StudentLearningStage st ON st.studentId=a.uid
      AND a.day>=st.startDate AND (st.endDate IS NULL OR a.day<=st.endDate)
  )`;
}

export function groupSql(studentId: number | null, q: URLSearchParams) {
  const start = day(q.get("from")),
    end = day(q.get("to")),
    source = q.get("source"),
    stage = q.get("stage");
  if (start && end && end < start) throw new ArchiveError("结束日期不能早于开始日期");
  const scope = sql`1=1 ${start ? sql`AND day>=${start}` : nil} ${end ? sql`AND day<=${end}` : nil}
      ${source ? sql`AND source=${source}` : nil} ${stage ? sql`AND coalesce(stage,0)=${Number(stage) || 0}` : nil}`;
  const issue = q.get("issue"),
    state = q.get("state"),
    kind = q.get("kind"),
    level = q.get("level"),
    reason = q.get("reason");
  const search = q.get("q")?.trim().slice(0, 100),
    topic = q.get("topic")?.trim().slice(0, 60);
  const threshold = repeatThreshold(q.get("min"));
  const issues = [...new Set((q.get("alsoIssue") || "").split(",").filter(Boolean))];
  const groups = groupTopicValues(q.get("groupTopics"));
  const scopedIssue: Record<string, Prisma.Sql> = {
    ever: sql`scopeErrors>0`,
    unsuccessful: sql`scopeErrors+scopeBlanks+scopeInvalid>0`,
    first: sql`firstWrong=1 AND firstInScope=1`,
    repeat: sql`scopeErrors>=${threshold}`,
    relapse: sql`scopeRelapse=1`,
    across: sql`scopeDays>=2`,
    blank: sql`scopeBlanks>0`,
    invalid: sql`scopeInvalid>0`,
    compile: sql`compiles>0`,
    wrong: sql`wrong>0`,
    runtime: sql`crashes>0`,
    timeout: sql`timeouts>0`,
  };
  const states: Record<string, Prisma.Sql> = {
    pending: sql`passed=0 AND errors>0`,
    passed: sql`passed=1`,
    fixed: sql`latest='Accepted' AND errors>0`,
    unstable: sql`passed=1 AND latest NOT IN ('Accepted','blank','invalid','missing')`,
    stale: sql`lastTime<${Date.now() - 30 * 86400000}`,
    retired: sql`archived=1`,
    live: sql`usable=1`,
  };
  if ((issue && !Object.hasOwn(scopedIssue, issue)) || (state && !Object.hasOwn(states, state)) ||
      issues.some((k) => !Object.hasOwn(scopedIssue, k)) || (q.get("groupTopics") && !groups.length))
    throw new ArchiveError("筛选条件不合法");
  return sql`${eventSql(studentId)}, ranked AS (
    SELECT e.*,CASE WHEN ${scope} THEN 1 ELSE 0 END inScope,
      result NOT IN ('Accepted','blank','invalid','missing') failed,
      row_number() OVER chronology seq, row_number() OVER backwards lastSeq,
      sum(result='Accepted') OVER (chronology ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) passSoFar,
      sum(result NOT IN ('blank','invalid','missing')) OVER (chronology ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) answered
    FROM events e WINDOW chronology AS (PARTITION BY uid,pid,item,versionKey ORDER BY stamp,sid,practiceId,num,position),
      backwards AS (PARTITION BY uid,pid,item,versionKey ORDER BY stamp DESC,sid DESC,practiceId DESC,num DESC,position DESC)
  ), grouped AS (
    SELECT uid,pid,item,versionKey,count(*) attempts,sum(failed) errors,count(distinct CASE WHEN failed THEN day END) errorDays,
      max(CASE WHEN inScope THEN assigned.reason END) reason,
      max(CASE WHEN lastSeq=1 THEN anchor END) anchor, max(CASE WHEN lastSeq=1 THEN sid END) sid,
      max(CASE WHEN lastSeq=1 THEN practiceId END) practiceId, max(CASE WHEN lastSeq=1 THEN position END) position,
      max(CASE WHEN lastSeq=1 THEN source END) source,max(CASE WHEN lastSeq=1 THEN stage END) stage,
      max(CASE WHEN lastSeq=1 THEN result END) latest,max(stamp) lastTime,
      max(CASE WHEN lastSeq=1 THEN savedTitle END) savedTitle, max(CASE WHEN lastSeq=1 THEN kind END) kind,
      max(CASE WHEN lastSeq=1 THEN matched END) matched, max(prompt) stem, max(CASE WHEN inScope THEN stamp END) scopeLast,
      max(result='Accepted') passed, max(answered=1 AND failed) firstWrong,
      max(answered=1 AND failed AND inScope) firstInScope, max(passSoFar>0 AND failed) relapse,
      sum(result='blank') blanks,sum(result='invalid') invalid, sum(inScope) scopeCount,
      sum(inScope AND failed) scopeErrors, count(distinct CASE WHEN inScope AND failed THEN day END) scopeDays,
      max(inScope AND passSoFar>0 AND failed) scopeRelapse,
      sum(inScope AND result='blank') scopeBlanks,sum(inScope AND result='invalid') scopeInvalid,
      sum(inScope AND result='Compile Error') compiles,sum(inScope AND result='Wrong Answer') wrong,
      sum(inScope AND result='Runtime Error') crashes,sum(inScope AND result='Time Limit Exceeded') timeouts
    FROM ranked r LEFT JOIN (
      SELECT submissionId,itemNumber,max(reason) reason FROM LearningObservation
      WHERE kind='diagnosis' ${studentId ? sql`AND studentId=${studentId}` : nil}
      ${reason ? sql`AND reason=${reason}` : nil} GROUP BY submissionId,itemNumber
    ) assigned ON assigned.submissionId=r.sid AND assigned.itemNumber=r.item
    GROUP BY uid,pid,item,versionKey
  ), enriched AS (
    SELECT g.*,coalesce(g.savedTitle,p.title) title,p.category,p.difficulty,(p.archivedAt IS NOT NULL) archived,
      (p.archivedAt IS NULL AND matched AND ((g.kind='programming')=(p.problemType='programming'))) usable,
      coalesce(l.level,w.level,${inferProblemLevelSql()}) level, (coalesce(l.level,w.level) IS NULL) inferredLevel,
      CASE WHEN json_array_length(l.topics)>0 THEN l.topics ELSE coalesce(w.topics,'[]') END topics
    FROM grouped g JOIN Problem p ON p.id=g.pid LEFT JOIN ProblemLearningLabel w ON w.problemId=p.id AND w.itemNumber=0 AND w.stale=0
    LEFT JOIN ProblemLearningLabel l ON l.problemId=p.id AND l.itemNumber=g.item AND l.stale=0 AND g.matched
  ), scopeRows AS (
    SELECT * FROM enriched WHERE scopeCount>0
    ${kind ? sql`AND kind=${kind}` : nil} ${level ? sql`AND coalesce(level,0)=${Number(level) || 0}` : nil}
    ${reason ? sql`AND reason IS NOT NULL` : nil}
    ${issues.length ? sql`AND (${Prisma.join(issues.map((key) => scopedIssue[key]), ") AND (")})` : nil}
    ${groups.length ? sql`AND NOT EXISTS (
      SELECT value FROM json_each(${JSON.stringify(groups)}) EXCEPT SELECT value FROM json_each(${groupLabels})
    )` : nil}
    ${topic ? sql`AND (category=${topic} OR EXISTS (SELECT 1 FROM json_each(topics) t WHERE t.value=${topic}))` : nil}
    ${search ? sql`AND (instr(lower(title||category||topics||coalesce(stem,'')),lower(${search}))>0 OR pid=${Number(search.replace(/^#/, "")) || 0})` : nil}
  ), filtered AS (
    SELECT * FROM scopeRows WHERE 1=1 ${q.get("withError") === "1" ? sql`AND scopeErrors>0` : nil} ${issue ? sql`AND (${scopedIssue[issue]})` : nil}
    ${state ? sql`AND (${states[state]})` : nil}
    ${q.get("first") === "1" ? sql`AND firstWrong=1 AND firstInScope=1` : nil}
    ${q.get("multiple") === "1" ? sql`AND scopeErrors>=${threshold}` : nil}
  )`;
}

export function asNumbers<T>(rows: unknown): T {
  return JSON.parse(JSON.stringify(rows, (_, v) => (typeof v === "bigint" ? Number(v) : v)));
}
export async function readArchive(
  studentId: number,
  q: URLSearchParams,
  db: ArchiveDb = prisma,
): Promise<ArchiveList> {
  if (!positiveId(studentId)) throw new ArchiveError("无效的学生");
  const groups = groupSql(studentId, q),
    size = 15;
  const [summary] = asNumbers<(ArchiveList["summary"] & { total: number })[]>(
    await db.$queryRaw(sql`${groups}
    SELECT count(*) "all",count(*) FILTER (WHERE scopeErrors>0) ever,
      count(*) FILTER (WHERE passed=0 AND errors>0) pending,
      count(*) FILTER (WHERE scopeRelapse=1) relapse,count(*) FILTER (WHERE scopeDays>=2) across,
      count(*) FILTER (WHERE scopeBlanks>0) blank,count(*) FILTER (WHERE scopeInvalid>0) invalid,
      (SELECT count(*) FROM filtered) total FROM scopeRows`),
  );
  const pages = Math.max(1, Math.ceil(summary.total / size)),
    page = Math.min(pageNumber(q), pages);
  const order = q.get("sort") === "errors" ? sql`scopeErrors DESC, errorDays DESC,` : nil;
  const data = asNumbers<(ArchiveRow & { topicsJson: string })[]>(
    await db.$queryRaw(sql`${groups}
    SELECT anchor,pid problemId,item,title,category,difficulty,kind,source,level,stage,topics topicsJson,inferredLevel,
      archived,usable,attempts,errors,errorDays,firstWrong,relapse,passed,latest,lastTime "at",
      blanks,invalid,scopeErrors scopedErrors,scopeCount,substr(coalesce(stem,''),1,240) stem,sid submissionId,practiceId,position
    FROM filtered ORDER BY ${order} scopeLast DESC,lastTime DESC,sid DESC,pid,item,anchor LIMIT ${size} OFFSET ${(page - 1) * size}`),
  );
  const rows = data.map(({ topicsJson, ...row }) => {
    const labels = JSON.parse(topicsJson) as string[];
    return {
      ...row,
      inferredTopics: !labels.length,
      topics: labels.length ? labels : inferProblemTopics(row),
      archived: !!row.archived,
      usable: !!row.usable,
      inferredLevel: !!row.inferredLevel,
      firstWrong: !!row.firstWrong,
      relapse: !!row.relapse,
      passed: !!row.passed,
      practiceId: row.practiceId ?? undefined,
      position: row.position ?? undefined,
    };
  });
  return { rows, summary, total: summary.total, pages, page };
}

export async function historyFor(
  studentId: number,
  problemId: number,
  anchor: string,
  page: number,
  staff: boolean,
  db: ArchiveDb = prisma,
  viewer = studentId,
): Promise<HistoryResult> {
  if (!positiveId(studentId) || !positiveId(problemId)) throw new ArchiveError("无效的学生或题目");
  const events = sql`${eventSql(studentId, problemId)}, relevant AS (
    SELECT * FROM events WHERE (item,versionKey) IN (SELECT item,versionKey FROM events WHERE anchor=${anchor})
  )`;
  const [stats] = asNumbers<(Omit<HistoryResult, "attempts" | "page"> & { item: number })[]>(
    await db.$queryRaw(sql`${events}
    SELECT count(*) count,max(item) item,max(prompt) stem,
      (SELECT sid FROM relevant ORDER BY stamp,sid LIMIT 1) firstId,
      (SELECT sid FROM relevant WHERE result NOT IN ('Accepted','blank','missing','invalid') ORDER BY stamp DESC,sid DESC LIMIT 1) failedId,
      (SELECT sid FROM relevant WHERE result='Accepted' ORDER BY stamp DESC,sid DESC LIMIT 1) acceptedId,
      (SELECT sid FROM relevant ORDER BY stamp DESC,sid DESC LIMIT 1) latestId FROM relevant`),
  );
  if (!stats?.count) throw new ArchiveError("没有找到这条作答记录");
  const attempts = asNumbers<ArchiveAttempt[]>(
    await db.$queryRaw(sql`${events} SELECT anchor,stamp "at",result status,source,stage,
    sid submissionId,passedCount passed,totalCount total,response
    FROM relevant ORDER BY stamp DESC,sid DESC,practiceId DESC,num DESC LIMIT 20 OFFSET ${(page - 1) * 20}`),
  );
  const ids = attempts.map((x) => x.submissionId).filter(Boolean);
  const notes = ids.length
    ? asNumbers<(ArchiveNote & { submissionId: number })[]>(
        await db.$queryRaw(sql`
    SELECT submissionId,kind,reason,note,CAST(updatedAt AS BIGINT) updatedAt,authorId=${viewer} mine FROM LearningObservation WHERE studentId=${studentId}
    AND submissionId IN (${Prisma.join(ids)}) AND itemNumber=${stats.item}
    ${staff ? nil : sql`AND authorId=${studentId} AND kind='reflection'`} ORDER BY updatedAt DESC`),
      )
    : [];
  return {
    ...stats,
    stem: stats.stem ?? "",
    page,
    attempts: attempts.map((a) => ({
      ...a,
      notes: notes.filter((n) => n.submissionId === a.submissionId).map((n) => ({ ...n, mine: !!n.mine })),
    })),
  };
}

export async function diagnose(studentId: number, q: URLSearchParams, db: ArchiveDb = prisma) {
  if (!positiveId(studentId)) throw new ArchiveError("无效的学生");
  const rows = asNumbers<{ name: string; count: number; errors: number; days: number }[]>(
    await db.$queryRaw(sql`${groupSql(studentId, q)},
    facts AS (SELECT *,${groupLabels} labels FROM filtered WHERE scopeErrors>0)
    SELECT t.value name,count(*) count,sum(scopeErrors) errors,sum(scopeDays>=2) days FROM facts JOIN json_each(facts.labels) t
    GROUP BY t.value ORDER BY days DESC,count DESC,errors DESC,t.value LIMIT 8`),
  );
  const cards: Diagnostic[] = rows.map((x) => ({
    key: "topic",
    value: x.name,
    label: x.name || "未分类",
    topic: x.name,
    count: x.count,
    description: `${x.count} 道题共错 ${x.errors} 次，其中 ${x.days} 道跨天出错`,
    action: x.days
      ? "隔几天用同类新题复测，检查能否独立完成。"
      : x.count > 1
        ? "先讲解共同思路，再安排一道原题和一道变式。"
        : "先对照一次作答过程，暂不判断为长期薄弱点。",
  }));
  const [counts] = asNumbers<Record<string, number>[]>(
    await db.$queryRaw(sql`${groupSql(studentId, q)}
    SELECT sum(scopeRelapse) relapse,sum(scopeDays>=2) across,sum(scopeErrors>=${repeatThreshold(q.get("min"))}) repeat,
    sum(compiles>0) compile,sum(wrong>0) wrong,sum(crashes>0) runtime,sum(timeouts>0) timeout,
    sum(scopeBlanks>0) blank,sum(scopeInvalid>0) invalid,sum(firstWrong AND firstInScope) first
    FROM filtered`),
  );
  const rules = [
    ["relapse", "通过后再错", "复测时换一道相似题，检查能否独立完成。"],
    ["across", "多天出错", "对照不同日期的提交，找出重复的步骤。"],
    ["repeat", `至少 ${repeatThreshold(q.get("min"))} 次做错`, "先拆分问题，复述思路后再写代码或答题。"],
    ["first", "首次做错", "区分第一次没理解和后来仍未掌握的题目。"],
    ["compile", "未通过编译", "先读第一条编译提示，检查类型、符号和声明。"],
    ["wrong", "答案错误", "对照实际作答检查题意和边界，单凭结果无法确定错因。"],
    ["runtime", "运行异常", "检查数组范围、零除和递归终止条件。"],
    ["timeout", "运行超时", "估算输入规模和循环次数，检查复杂度。"],
    ["blank", "存在漏答", "了解时间分配和答题格式，漏答单列。"],
    ["invalid", "答案格式待核", "核对原始输入行和选项，暂不推断知识薄弱。"],
  ];
  return [
    ...rules
      .filter(([k]) => counts[k])
      .map(([value, label, action]) => ({
        key: "issue",
        value,
        label,
        action,
        description: `${counts[value]} 道题有此记录`,
        count: counts[value],
      })),
    ...cards,
  ];
}
export async function commonGroups(q: URLSearchParams, db: ArchiveDb = prisma) {
  return asNumbers<{ topic: string; id: number; username: string; count: number }[]>(
    await db.$queryRaw(sql`${groupSql(null, q)},
    groupedTopics AS (SELECT uid,${groupLabels} labels FROM filtered WHERE scopeErrors>0),
    hits AS (SELECT t.value topic,uid,count(*) count FROM groupedTopics g JOIN json_each(g.labels) t GROUP BY t.value,uid),
    shared AS (SELECT topic FROM hits GROUP BY topic HAVING count(*)>=2 ORDER BY count(*) DESC,topic LIMIT 50)
    SELECT h.topic,u.id,u.username,h.count FROM hits h JOIN shared ON shared.topic=h.topic JOIN User u ON u.id=h.uid
    ORDER BY h.topic,h.count DESC,u.id LIMIT 2000`),
  );
}
