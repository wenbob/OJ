import { Prisma } from "@prisma/client";

const numerals = "一二三四五六七八";
const fields = ["category", "title", "difficulty"] as const;
const levels = Array.from(numerals, (digit, i) => ({
  level: i + 1,
  markers: [digit + "级", (i + 1) + "级"],
}));
type LabelSource = { category?: string | null; title?: string | null; difficulty?: string | null };

// The order here is also used by the SQLite filter and the stage suggestions.
export function inferProblemLevel(source: LabelSource) {
  for (const key of fields) {
    const value = (source[key] ?? "").toUpperCase().replaceAll(" ", "");
    const match = levels.find(({ markers }) => markers.some((marker) => value.includes(marker)));
    if (match) return match.level;
    const shortName = value.match(/^GESP([1-8])(?![0-9])/);
    if (shortName) return Number(shortName[1]);
  }
  return null;
}

export function inferProblemLevelSql(alias = "p"): Prisma.Sql {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias)) throw new Error("无效的题目表别名");
  // Only the validated SQL identifier and the fixed, internal level vocabulary
  // enter this expression. No data supplied by callers is interpolated.
  const clauses = fields.flatMap((field) => {
    const value = `replace(upper("${alias}"."${field}"), ' ', '')`;
    const rules = levels.map(({ level, markers }) =>
      `WHEN ${markers.map((marker) => `instr(${value}, '${marker}') > 0`).join(" OR ")} THEN ${level}`,
    );
    rules.push(`WHEN ${value} GLOB 'GESP[1-8]' OR ${value} GLOB 'GESP[1-8][^0-9]*' THEN CAST(substr(${value}, 5, 1) AS INTEGER)`);
    return rules;
  });
  return Prisma.raw(`CASE ${clauses.join(" ")} ELSE NULL END`);
}

// Closed vocabulary only. Never send problem text, code, or answers to an external service.
const topicPatterns: [string, RegExp][] = [
  ["基础运算", /算术|费用计算|基础运算|公式转换|四则运算/],
  ["数位处理", /数字处理|数字性质|数位|个位|十位|百位|千位|各位数|各位之和|数字和|拆位/],
  ["整除与取余", /整除|取模|取余|余数|倍数|因数|公因|质数|素数/],
  ["循环枚举", /循环|枚举|遍历|\b(?:for|while)\s*\(/i],
  ["周期规律", /周期|规律|星期|闰年|日历|日期|时间计算/],
  ["条件判断", /条件|分支|布尔|逻辑运算|\b(?:if|switch)\s*\(/i],
  ["序列统计", /统计|序列|计数|出现次数|频次|频率/],
  ["模拟", /模拟类|模拟过程|模拟算法/],
  ["数组", /数组|下标|索引|矩阵|二维表/],
  ["字符串", /字符串|字符型|字符编码|\b(?:char|string|ascii)\b/i],
  ["输入输出", /输入输出|格式化|保留.{0,3}位小数|\b(?:cin|cout|printf|scanf)\b/i],
  ["表达式", /表达式|运算符|优先级|自增|自减/],
  ["数据类型", /数据类型|类型转换|整数范围|溢出|浮点/],
  ["进制转换", /进制|二进制|十六进制/],
  ["位运算", /位运算|按位|左移|右移|异或/],
  ["排序", /排序|升序|降序|\bsort\s*\(/i],
  ["查找", /查找|二分|搜索/],
  ["函数", /函数|形参|实参|作用域/],
  ["递归", /递归|递推/],
  ["动态规划", /动态规划|\bdp\b/i],
  ["图论", /图论|最短路|拓扑排序|连通分量|生成树/],
];

export function inferProblemTopics(source: LabelSource & { description?: string | null; stem?: string | null }): string[] {
  const topics = new Set<string>();
  for (const text of [source.stem, source.category, source.title, source.description]) {
    if (!text) continue;
    for (const [topic, pattern] of topicPatterns) {
      if (pattern.test(text)) topics.add(topic);
      if (topics.size === 4) return [...topics];
    }
  }
  return [...topics];
}
