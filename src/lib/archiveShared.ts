export const reasonOptions = [
  "语法与编译",
  "数据类型",
  "条件判断",
  "循环边界",
  "数组下标",
  "数学计算",
  "算法与复杂度",
  "输入输出",
  "审题",
  "概念理解",
  "思路不清",
  "时间不够",
  "其他",
];
export const kindLabels = { programming: "编程题", choice: "选择题", judge: "判断题", unknown: "历史客观题" };
export const sourceLabels = {
  daily: "日常练习",
  assignment: "编程专项",
  exam: "正式考试",
  review: "客观复习",
  quiz: "客观小测",
};
export const errorFilters = {
  ever: "曾经做错",
  unsuccessful: "全部未答对（含漏答、待核）",
  first: "首次做错",
  repeat: "反复做错",
  relapse: "通过后又错",
  across: "跨天出错",
  blank: "有漏答",
  invalid: "答案待核",
  compile: "编译错误",
  wrong: "答案错误",
  timeout: "超时",
  runtime: "运行错误",
};
export const stateFilters = {
  pending: "从未通过",
  passed: "曾经通过",
  fixed: "已经纠正",
  unstable: "目前复发",
  stale: "30 天未练",
  retired: "已下架",
  live: "可重练",
};
export type Kind = keyof typeof kindLabels;
export type Source = keyof typeof sourceLabels;
export type ArchiveRow = {
  anchor: string;
  problemId: number;
  item: number;
  title: string;
  category: string;
  difficulty: string;
  kind: Kind;
  source: Source;
  level: number | null;
  stage: number | null;
  topics: string[];
  inferredLevel: boolean;
  inferredTopics: boolean;
  archived: boolean;
  usable: boolean;
  attempts: number;
  errors: number;
  errorDays: number;
  firstWrong: boolean;
  relapse: boolean;
  passed: boolean;
  latest: string;
  at: number;
  blanks: number;
  invalid: number;
  scopedErrors: number;
  scopeCount: number;
  stem: string;
  submissionId: number;
  practiceId?: number;
  position?: number;
};
export type ArchiveList = {
  rows: ArchiveRow[];
  total: number;
  page: number;
  pages: number;
  summary: {
    all: number;
    ever: number;
    pending: number;
    relapse: number;
    across: number;
    blank: number;
    invalid: number;
  };
};
export type ArchiveNote = {
  kind: "reflection" | "diagnosis";
  reason: string;
  note: string;
  mine: boolean;
  updatedAt: number;
};
export type ArchiveAttempt = {
  anchor: string;
  at: number;
  status: string;
  source: Source;
  stage: number | null;
  submissionId: number;
  passed: number;
  total: number;
  response: string | null;
  notes: ArchiveNote[];
};
export type HistoryResult = {
  attempts: ArchiveAttempt[];
  count: number;
  page: number;
  stem: string;
  firstId: number;
  failedId: number;
  acceptedId: number;
  latestId: number;
};
export type Pick = {
  problemId: number;
  caseIndex: number;
  submissionId: number;
  practiceId?: number;
  position?: number;
  sentCount?: number;
  lastSent?: number;
  lastResult?: "passed" | "incorrect" | "pending";
  title: string;
  reason: string;
  category: string;
  difficulty: string;
  kind: Kind;
  level: number | null;
  topics: string[];
};
export type Diagnostic = {
  key: string;
  value: string;
  label: string;
  description: string;
  action: string;
  count: number;
  topic?: string;
};
export type ArchiveFilters = Record<string, string>;
export function localDay(at: number) {
  return new Date(at + 8 * 3600000).toISOString().slice(0, 10);
}
export function archiveTime(at: number) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}
export function outcome(value: string) {
  return (
    (
      {
        Accepted: "通过",
        "Wrong Answer": "答案错误",
        "Compile Error": "编译错误",
        "Runtime Error": "运行错误",
        "Time Limit Exceeded": "运行超时",
        blank: "漏答",
        invalid: "答案待核",
        missing: "无小题明细",
      } as Record<string, string>
    )[value] ?? value
  );
}
export const trainingGoals = [
  "历史错题复习",
  "薄弱知识点强化",
  "阶段性查漏补缺",
  "考前冲刺",
  "已学知识防遗忘",
  "进阶能力训练",
];
export function pickKey(row: Pick) {
  return row.problemId + "-" + row.caseIndex;
}
export function titleFor(row: { title: string; item: number }) {
  return row.title + (row.item ? " · 第 " + row.item + " 小题" : "");
}

// Keep exact group names, including an empty category and punctuation in a label.
export function groupTopicValues(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const values: unknown = JSON.parse(raw);
    return Array.isArray(values) && values.every((v) => typeof v === "string") ? [...new Set<string>(values)] : [];
  } catch {
    return [];
  }
}

export function drillFilters(filters: ArchiveFilters, card: { key: string; value: string }): ArchiveFilters {
  if (card.key === "topic") {
    const groups = new Set(groupTopicValues(filters.groupTopics));
    groups.add(card.value);
    return { groupTopics: JSON.stringify([...groups]), withError: "1" };
  }
  const issues = new Set([...(filters.alsoIssue || "").split(","), filters.issue].filter(Boolean));
  issues.delete(card.value);
  return { issue: card.value, alsoIssue: [...issues].join(",") };
}

export function repeatThreshold(value?: string | null) {
  return value && Number.isFinite(Number(value)) ? Math.max(2, Math.min(100, Math.floor(Number(value)))) : 3;
}
