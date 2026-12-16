import { normalizeObjectiveAnswer } from "./objectiveProblem";

const lineBreak = /\r\n?|\n/;

/** 题号、行号均从 1 开始。原始文本是唯一的草稿，解析结果只供显示、校验和复习任务提交使用。 */
export function analyzeObjectiveAnswers(value: string, items: readonly { options: readonly { label: string }[] }[]) {
  const lines = value.split(lineBreak);
  const errors: string[] = [];
  const invalid: number[] = [];
  const missing: number[] = [];

  function reject(line: number, message: string) {
    invalid.push(line);
    errors.push(`第 ${line} 行${message}`);
    return "";
  }

  const answers = items.map(({ options }, index) => {
    const line = index + 1;
    const raw = lines[index]?.trim();
    if (!raw) {
      missing.push(line);
      return "";
    }
    const prefix = raw.replace(/\s+/g, "").match(/^(\d+)[:：.、]/);
    if (prefix && Number(prefix[1]) !== line) {
      return reject(line, "的题号与行号不一致，请保留漏答的空行。");
    }
    const answer = normalizeObjectiveAnswer(raw);
    const labels = options.map(option => option.label);
    if (!labels.includes(answer)) {
      return reject(line, `请只填一个选项字母（${labels.join("、")}）。`);
    }
    return answer;
  });

  // 尾部换行合法。中间空行保留原位，题数以外的非空行须明确提示。
  for (let i = items.length; i < lines.length; i++) {
    if (lines[i].trim()) reject(i + 1, `超出本组 ${items.length} 题，请检查并删除多余内容。`);
  }

  return { answers, missing, invalid, errors, answered: answers.filter(Boolean).length };
}

/** 点选只能替换指定的一行，保留其他题的原文（包括尚未修复的行和题数之外的内容）。 */
export function replaceObjectiveAnswer(value: string, number: number, label: string) {
  const lines = value.split(lineBreak);
  lines[number - 1] = label;
  return lines.join("\n");
}
