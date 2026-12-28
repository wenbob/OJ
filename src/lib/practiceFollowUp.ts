import { AI_CHAT_QUICK_PROMPTS, type AiChatMessage } from "./aiChat";

// Only these labels may cross a draft boundary. A previous diagnosis or a
// number from an old editor line must never be treated as a current error.
const topics = [
  "分号", "括号", "引号", "拼写", "相等", "循环", "下标", "范围", "顺序", "初始化",
  "累加", "计数", "输入", "输出", "换行", "空格",
];

export function practiceTopics(advice: string) {
  return topics.filter(topic => advice.includes(topic)).slice(0, 3);
}

export function readPracticeTopics(value: unknown) {
  if (!Array.isArray(value) || value.length > 3) return [];
  return topics.filter(topic => value.includes(topic));
}

// Accept only the fixed vocabulary of describePracticeRevision. This is a hint
// about the student's unsent edit, never a trusted verdict or line diagnosis.
export function readEditorChange(value: unknown, code: string) {
  if (typeof value !== "string" || value.length > 40) return;
  const match = /^第 ([1-9]\d{0,4})(?: 至 ([1-9]\d{0,4}))? 行(?:有改动|新增了分号|修改了(?:循环条件|判断条件|输入语句|输出语句))$/.exec(value);
  if (!match) return;
  const start = Number(match[1]);
  const end = Number(match[2] ?? match[1]);
  const lines = code.split(/\r\n?|\n/);
  if (end < start || end - start > 3 || !lines[start - 1]?.trim() || !lines[end - 1]?.trim()) return;
  if (value.endsWith("新增了分号") && (end !== start || !lines[start - 1].includes(";"))) return;
  return value;
}

export function readingFocus(messages: AiChatMessage[]) {
  let readings = 0;
  for (let i = messages.length - 1; i > 0; i -= 2) {
    if (messages[i].role !== "assistant" || messages[i - 1].role !== "user" ||
        messages[i - 1].content !== AI_CHAT_QUICK_PROMPTS.overview) break;
    readings++;
  }
  // Keep only three shared cache variants. Never pass the actual conversation.
  return readings === 0 ? "task" : readings % 2 ? "example" : "check";
}
