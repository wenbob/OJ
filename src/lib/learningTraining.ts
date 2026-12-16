import { accessibleAttempt } from "@/lib/archiveAudience";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ArchiveError, asNumbers, groupSql, pageNumber, positiveId, timeMs, type ArchiveDb } from "./learningArchive";
import { inferProblemLevelSql, inferProblemTopics } from "./learningLabelRules";
import { pickKey, trainingGoals, type Pick as TaskPick } from "./archiveShared";

const { sql, empty } = Prisma;
// Legacy categories can disappear when a new set of papers is imported.
// Use the same training concepts to find replacements, never relabel the old problem.
const termsByTopic: Record<string, string[]> = {
  基础运算: ["基础运算", "算术", "费用计算", "四则运算", "公式转换"],
  循环枚举: ["循环", "枚举", "遍历"],
  序列统计: ["统计", "计数", "累加", "频次"],
  条件判断: ["条件判断", "分支", "分段决策"],
  周期规律: ["周期", "规律", "日期", "日历", "星期", "闰年"],
  整除与取余: ["整除", "取余", "取模", "余数", "倍数"],
  数位处理: ["数位", "个位", "十位", "百位", "数字和", "数字处理"],
  输入输出: ["输入输出", "格式化", "保留小数"],
  数组: ["数组", "矩阵", "下标"],
  进制转换: ["进制"],
  字符串: ["字符串", "字符型"],
  数据类型: ["数据类型", "类型转换", "溢出"],
};
function matchTerms(labels: Set<string>) {
  return JSON.stringify(
    [...labels].flatMap((tag) =>
      (Object.hasOwn(termsByTopic, tag) ? termsByTopic[tag] : [tag]).map((term) => [tag, term]),
    ),
  );
}
type Candidate = Omit<TaskPick, "reason" | "topics" | "lastSent" | "lastResult"> & {
  lastSent: number | null;
  lastResult: TaskPick["lastResult"] | null;
  labels: string;
  stem: string;
  errors: number;
  lastTime: number | null;
  passed: number;
  relapse: number;
  attempts: number;
  matchedErrors: number;
  inFilter: number;
  manualRank: number;
  representative: number;
  sentCount: number;
  total: number;
  selected: number;
  related: number;
  overlap: string | null;
};
// Same identity as objectivePracticeSource.fingerprint. Compare the full prompt
// and ordered options in SQLite, independent of paper, item number and score.
const objectiveKey = (item: Prisma.Sql) => sql`json_array(
  json_extract(${item},'$.kind'),json_extract(${item},'$.stem'),
  (SELECT json_group_array(json_array(
    coalesce(nullif(upper(trim(json_extract(opt.value,'$.label'))),''),char(65+opt.key)),
    json_extract(opt.value,'$.text'))) FROM json_each(${item},'$.options') opt))`;

function homeworkHistory(studentId: number, programming: boolean) {
  // Only delivered tasks have rows here. Repeated attempts and previews don't
  // change counts. Keep all dates, even if the teacher filters a single stage.
  const deliveries = programming
    ? sql`SELECT ap.problemId deliveryKey,ap.id deliveryId,${timeMs(sql`ap.createdAt`)} sentAt,
        CASE WHEN ap.completedAt IS NOT NULL THEN 'passed'
          WHEN EXISTS (SELECT 1 FROM Submission s WHERE s.learningAssignmentId=ap.assignmentId
            AND s.userId=a.studentId AND s.problemId=ap.problemId) THEN 'incorrect'
          ELSE 'pending' END result
      FROM LearningAssignment a JOIN LearningAssignmentProblem ap ON ap.assignmentId=a.id
      WHERE a.studentId=${studentId} AND ap.problemId IS NOT NULL`
    : sql`SELECT ${objectiveKey(sql`pi.snapshotObjectiveItem`)} deliveryKey,op.id deliveryId,
        ${timeMs(sql`op.createdAt`)} sentAt,
        CASE WHEN t.attemptNumber IS NULL THEN 'pending'
          WHEN json_extract(t.correct,'$['||(pi.position-1)||']') THEN 'passed' ELSE 'incorrect' END result
      FROM ObjectivePracticeRecipient r JOIN ObjectivePractice op ON op.id=r.practiceId
        JOIN ObjectivePracticeItem pi ON pi.practiceId=r.practiceId
        LEFT JOIN ObjectivePracticeAttempt t ON t.practiceId=r.practiceId AND t.studentId=r.studentId
          AND t.attemptNumber=r.attemptCount
      WHERE r.studentId=${studentId}`;
  // Resolve ties on the delivery id. A completed quiz can still have incorrect
  // items, so return each item's latest outcome, never the paper's completion.
  return sql`SELECT deliveryKey,sentCount,sentAt lastSent,result lastResult FROM (
    SELECT *,count(*) OVER (PARTITION BY deliveryKey) sentCount,
      row_number() OVER (PARTITION BY deliveryKey ORDER BY sentAt DESC,deliveryId DESC) deliveryRank
    FROM (${deliveries})
  ) WHERE deliveryRank=1`;
}

function omittedKeys(raw: string | null) {
  if (!raw) return [];
  const invalid = new ArchiveError("换题范围无效，请重新选择");
  if (raw.length > 5000) throw invalid;
  let keys: unknown;
  try {
    keys = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (!Array.isArray(keys) || keys.length > 200 ||
      !keys.every((k) => typeof k === "string" && /^[1-9]\d{0,9}-(0|[1-9]\d{0,9})$/.test(k))) throw invalid;
  return [...new Set<string>(keys)];
}

export async function trainingChoices(studentId: number, q: URLSearchParams, db: ArchiveDb = prisma) {
  if (!positiveId(studentId)) throw new ArchiveError("无效的学生");
  const omit = omittedKeys(q.get("omit"));
  const page = pageNumber(q),
    n = Math.max(1, Math.min(10, Math.trunc(Number(q.get("size")) || 6)));
  const goal = Math.max(0, trainingGoals.indexOf(q.get("goal") ?? ""));
  const ratio = Math.min(100, Math.max(0, Number(q.get("ratio") ?? 50) || 0));
  const term = q.get("search")?.trim().slice(0, 100),
    topic = q.get("focus")?.trim().slice(0, 60);
  const kind = q.get("type") || "programming",
    level = q.get("targetLevel");
  const retest = Array.from(
    new Set((q.get("problems") ?? "").split(",").map(Number).filter(positiveId)),
  ).slice(0, 10);
  const criteria = new URLSearchParams(q);
  criteria.delete("page");
  if (!criteria.get("issue") && goal !== 4) criteria.set("issue", "ever");
  const focus = asNumbers<
    {
      category: string;
      topics: string;
      title: string;
      stem: string;
      level: number | null;
      kind: string;
      errors: number;
    }[]
  >(
    await db.$queryRaw(sql`${groupSql(studentId, criteria)}
    SELECT category,topics,title,substr(coalesce(stem,''),1,240) stem,level,kind,scopeErrors errors FROM filtered
    WHERE (kind=${kind} OR (${kind}='objective' AND kind IN ('choice','judge')))
    ORDER BY scopeDays DESC,scopeErrors DESC,lastTime DESC,pid,item LIMIT 30`),
  );
  const topics = new Set<string>(),
    categories = new Set<string>();
  for (const row of focus) {
    categories.add(row.category);
    const tags = JSON.parse(row.topics) as string[];
    for (const tag of tags.length ? tags : inferProblemTopics(row)) topics.add(tag);
  }
  const directions = new Set(topic ? [topic, ...inferProblemTopics({ category: topic })] : topics);
  const reason = criteria.get("reason");
  const targeted: Record<string, string> = {
    循环边界: "循环枚举",
    数组下标: "数组",
    数学计算: "基础运算",
    条件判断: "条件判断",
    数据类型: "数据类型",
    输入输出: "输入输出",
  };
  if (reason && Object.hasOwn(targeted, reason) && !topic) directions.add(targeted[reason]);
  const priority = focus[0]?.level ?? 0;
  const offset = (page - 1) * 12;
  const now = Date.now();
  // Rank fresh, previously attempted and in-scope original questions independently.
  // A lesson in another stage can prevent a question from being fresh, but it
  // cannot qualify as an original mistake for the selected stage.
  const programming = kind === "programming";
  // Exclude the entire content identity before the per-group limit, including
  // copies in other papers. The paginated manual list must remain unchanged.
  const exclude = omit.length ? sql`deliveryKey NOT IN (
    SELECT deliveryKey FROM bank WHERE problemId||'-'||caseIndex IN (SELECT value FROM json_each(${JSON.stringify(omit)}))
  ) AND` : empty;
  const bank = sql`${groupSql(studentId, criteria)}, sent AS (${homeworkHistory(studentId, programming)}), bank AS (
    SELECT p.id problemId,p.title,p.category,p.difficulty,coalesce(i.key+1,0) caseIndex,
      ${programming ? sql`p.id` : objectiveKey(sql`i.value`)} deliveryKey,
      CASE WHEN p.problemType='programming' THEN 'programming' ELSE json_extract(i.value,'$.kind') END kind,
      substr(coalesce(json_extract(i.value,'$.stem'),p.description,''),1,300) stem,
      coalesce(l.level,w.level,${inferProblemLevelSql()}) level,
      CASE WHEN json_array_length(l.topics)>0 THEN l.topics ELSE coalesce(w.topics,'[]') END labels
    FROM Problem p LEFT JOIN json_each(CASE WHEN p.problemType='objective' AND json_valid(p.objectiveItems) THEN p.objectiveItems ELSE '[]' END) i
    LEFT JOIN ProblemLearningLabel w ON w.problemId=p.id AND w.itemNumber=0 AND w.stale=0
    LEFT JOIN ProblemLearningLabel l ON l.problemId=p.id AND l.itemNumber=i.key+1 AND l.stale=0
    WHERE p.archivedAt IS NULL AND p.problemType=${kind === "programming" ? "programming" : "objective"}
      AND ((p.problemType='objective' AND i.key IS NOT NULL) OR (p.problemType='programming'
          AND EXISTS(SELECT 1 FROM TestCase tc WHERE tc.problemId=p.id)
          AND NOT EXISTS(SELECT 1 FROM LearningAssignmentProblem ap JOIN LearningAssignment z ON z.id=ap.assignmentId
            WHERE ap.problemId=p.id AND ap.completedAt IS NULL AND z.studentId=${studentId} AND z.status='active')))
  ), candidates AS (
    SELECT b.*,coalesce(h.sentCount,0) sentCount,h.lastSent,h.lastResult,
      coalesce(f.sid,0) submissionId,f.practiceId,f.position,coalesce(f.errors,0) errors,f.lastTime,
      z.anchor IS NOT NULL inFilter,coalesce(z.scopeErrors,0) matchedErrors,
      EXISTS(SELECT 1 FROM json_each(${JSON.stringify(retest)}) r WHERE r.value=b.problemId) selected,
      (SELECT json_extract(t.value,'$[0]') FROM json_each(${matchTerms(directions)}) t
        WHERE EXISTS(SELECT 1 FROM json_each(b.labels) v WHERE v.value=json_extract(t.value,'$[0]'))
          OR (json_array_length(b.labels)=0 AND instr(b.category||b.title||b.stem,json_extract(t.value,'$[1]'))>0) LIMIT 1) overlap,
      coalesce(f.passed,0) passed,coalesce(f.relapse,0) relapse,coalesce(f.attempts,0) attempts
    FROM bank b LEFT JOIN sent h ON h.deliveryKey=b.deliveryKey
      LEFT JOIN enriched f ON f.pid=b.problemId AND f.item=b.caseIndex AND f.usable=1
      LEFT JOIN filtered z ON z.anchor=f.anchor
    WHERE 1=1 ${kind === "objective" ? empty : sql`AND b.kind=${kind}`}
      ${level ? sql`AND coalesce(b.level,0)=${Number(level) || 0}` : empty}
      ${term ? sql`AND (instr(lower(b.title||b.category||b.stem||b.labels),lower(${term}))>0 OR b.problemId=${Number(term.replace(/^#/, "")) || 0})` : empty}
  ), relatedRows AS (
    SELECT *, (overlap IS NOT NULL OR category IN (SELECT value FROM json_each(${JSON.stringify([...categories])}))
      OR ${topic ? 1 : 0}) related FROM candidates
    ${
      topic
        ? sql`WHERE selected OR overlap IS NOT NULL OR category=${topic} OR instr(title,${topic})>0
        OR EXISTS (SELECT 1 FROM json_each(labels) WHERE value=${topic})
        OR (json_array_length(labels)=0 AND instr(stem,${topic})>0)`
        : empty
    }
  ), scored AS (
    SELECT *, selected*500 + related*100 + inFilter*30 + (overlap IS NOT NULL)*18
      + coalesce((level=${priority})*6,0) + relapse*9 + min(10,matchedErrors) + (attempts=0)*8
      + (matchedErrors>0 AND passed=0)*8 +
      CASE ${goal} WHEN 0 THEN (matchedErrors>0)*24 WHEN 1 THEN (overlap IS NOT NULL)*25
         WHEN 2 THEN coalesce((level=${priority})*12,0) WHEN 3 THEN relapse*20
         WHEN 4 THEN CASE WHEN passed THEN min(90,(${now}-lastTime)/86400000) ELSE 0 END
         ELSE coalesce((level=${priority + 1})*22,0) END weight
    FROM relatedRows
  ), manual AS (
    SELECT *,row_number() OVER (ORDER BY weight DESC,problemId,caseIndex) manualRank,count(*) OVER () total,
      ${exclude} row_number() OVER (PARTITION BY deliveryKey
        ORDER BY (matchedErrors>0) DESC,inFilter DESC,(attempts>0) DESC,weight DESC,problemId,caseIndex)=1 representative
    FROM scored
  ), ordered AS (
    SELECT *,row_number() OVER (PARTITION BY representative,inFilter,matchedErrors>0,attempts=0,related
      ORDER BY sentCount,lastSent,manualRank) groupRank
    FROM manual
  ) SELECT problemId,title,category,difficulty,caseIndex,kind,stem,level,labels,submissionId,practiceId,position,
      errors,lastTime,inFilter,matchedErrors,selected,overlap,passed,relapse,attempts,related,manualRank,total,
      representative,sentCount,lastSent,lastResult
    FROM ordered WHERE selected OR (representative AND groupRank<=${n}) OR manualRank BETWEEN ${offset + 1} AND ${offset + 12}
    ORDER BY sentCount,lastSent,manualRank`;
  const raw = asNumbers<Candidate[]>(await db.$queryRaw(bank));
  const ranked = raw.map((row) => {
    const tags = JSON.parse(row.labels) as string[];
    const labels = tags.length ? tags : inferProblemTopics(row);
    const { selected, overlap, related } = row;
    const old = row.matchedErrors > 0;
    const reason = [
      row.sentCount ? "已发 " + row.sentCount + " 次" : "未发过",
      selected
        ? "跟踪复测"
        : old
          ? "范围内错 " + row.matchedErrors + " 次"
          : row.errors
            ? "其他范围错 " + row.errors + " 次"
            : row.attempts
              ? "已做过"
              : "未尝试",
      row.relapse ? "通过后又错" : "",
      overlap
        ? (tags.length ? "同知识点 · " : "相近内容 · ") + overlap
        : categories.has(row.category)
          ? "同分类"
          : topic
            ? "指定方向"
            : "",
      goal === 4 && row.lastTime
        ? "距上次 " + Math.max(0, Math.floor((now - row.lastTime) / 86400000)) + " 天"
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const pick: TaskPick = {
      problemId: row.problemId,
      caseIndex: row.caseIndex,
      title: row.title + (row.caseIndex ? " · 第 " + row.caseIndex + " 小题" : ""),
      kind: row.kind,
      level: row.level,
      category: row.category,
      difficulty: row.difficulty,
      topics: labels,
      submissionId: row.submissionId,
      practiceId: row.practiceId ?? undefined,
      position: row.position ?? undefined,
      sentCount: row.sentCount,
      lastSent: row.lastSent == null ? undefined : Number(row.lastSent),
      lastResult: row.lastResult ?? undefined,
      reason,
    };
    return {
      old,
      fresh: !row.attempts,
      selected,
      pick,
      representative: row.representative,
      sentCount: row.sentCount,
      related,
      inFilter: row.inFilter,
      rank: row.manualRank,
    };
  });
  const suggested: TaskPick[] = [];
  let unsent = 0;
  const add = (entries: typeof ranked, limit: number) => {
    for (const x of entries) {
      if (limit <= 0 || suggested.length >= n) break;
      if (!suggested.some((p) => pickKey(p) === pickKey(x.pick))) {
        suggested.push(x.pick);
        if (!x.sentCount) unsent++;
        limit--;
      }
    }
  };
  // Never spend a slot on a second delivery while a first delivery can
  // fill it. Mixed ratios are targets within a round, 0% / 100% are strict.
  const rounds = new Map<number, typeof ranked>();
  for (const x of ranked) {
    if (!x.representative || !(x.inFilter || (x.fresh && (x.related || term || (level && !focus.length))))) continue;
    if ((ratio === 0 && !x.fresh) || (ratio === 100 && !x.old)) continue;
    const round = rounds.get(x.sentCount) ?? [];
    round.push(x);
    rounds.set(x.sentCount, round);
  }
  let oldNeeded = Math.round((n * ratio) / 100);
  for (const round of rounds.values()) {
    const before = suggested.length;
    add(round.filter((x) => x.old), oldNeeded);
    oldNeeded -= suggested.length - before;
    add(round.filter((x) => x.fresh), n - suggested.length);
    add(round, n - suggested.length);
    if (suggested.length >= n) break;
  }
  ranked.sort((a, b) => a.rank - b.rank);
  return {
    suggested,
    unsent,
    rows: ranked.filter((x) => x.rank > offset && x.rank <= offset + 12).map((x) => x.pick),
    page,
    total: raw[0]?.total ?? 0,
    available: ranked.filter((x) => x.selected).map((x) => x.pick),
    focus: [...topics, ...categories].slice(0, 6),
  };
}

export async function compareCode(
  studentId: number,
  problemId: number,
  left: number,
  right: number,
  db: ArchiveDb = prisma,
) {
  if (![studentId, problemId, left, right].every(positiveId)) throw new ArchiveError("请选择有效的编程提交");
  const data = asNumbers<
    {
      id: number;
      code: string;
      status: string;
      compiler: string | null;
      passedCount: number;
      totalCount: number;
    }[]
  >(
    await db.$queryRaw(sql`
    SELECT id,code,status,CASE WHEN status='Compile Error' THEN substr(errorMessage,1,1500) END compiler,passedCount,totalCount
    FROM Submission s WHERE ${accessibleAttempt} AND userId=${studentId} AND problemId=${problemId} AND lower(language)<>'objective' AND id IN (${left},${right})`),
  );
  const a = data.find((x) => x.id === left),
    b = data.find((x) => x.id === right);
  if (!a || !b) throw new ArchiveError("只能对照该学生同一道题的编程提交");
  const lines = a.code.split(/\r?\n/),
    other = b.code.split(/\r?\n/);
  const changed = new Set([...lines, ...other]);
  const prior = new Set(lines),
    later = new Set(other);
  const delta = [...changed].filter((line) => !prior.has(line) || !later.has(line)).join("\n");
  const cues = [
    [/\b(for|while|do)\b|<=|>=/, "循环与边界", "核对循环首尾值、终止条件和等号。"],
    [/\b(if|else|switch)\b|&&|\|\|/, "分支条件", "用临界值逐个走一遍分支。"],
    [/\b(int|long|double|float|unsigned)\b/, "数据范围", "比较变量取值范围、整除和精度。"],
    [/\[.*?\]/, "数组下标", "核对起始下标和数组长度。"],
    [/\b(cin|cout|printf|scanf|endl)\b/, "输入输出", "检查读入顺序、换行与格式。"],
  ] as const;
  // A type appearing unchanged on both sides is not evidence of a type change.
  const hints: { label: string; text: string }[] = cues
    .filter(([re, label]) => {
      if (!re.test(delta)) return false;
      if (label !== "数据范围") return true;
      const tokens = (code: string) => code.match(new RegExp(re.source, "g"))?.join(" ");
      return tokens(a.code) !== tokens(b.code);
    })
    .map(([, label, text]) => ({ label, text }));
  if ([a, b].some((x) => x.status === "Time Limit Exceeded"))
    hints.push({ label: "时间开销", text: "先估算最坏情况下的循环次数。" });
  const compiler = [a.compiler, b.compiler].filter(Boolean).join("\n");
  if (/not declared|undeclared identifier/i.test(compiler))
    hints.push({ label: "名称与作用域", text: "编译器提示名称未声明，核对拼写、声明顺序和作用域。" });
  if (/expected .?[;})]|expected (?:expression|identifier)|missing terminating/i.test(compiler))
    hints.push({ label: "语法与编译", text: "从第一处报错的前一行开始检查括号、引号和语句结尾。" });
  if (/invalid conversion|cannot convert|no matching function/i.test(compiler))
    hints.push({ label: "类型与调用", text: "对照函数声明核实参数个数和类型。" });
  return { left: a, right: b, hints };
}
