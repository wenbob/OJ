type Token = { text: string; line: number };

// Compare local token sequences, keeping the current editor's physical lines.
// Skip unsupported literals and line splicing rather than misreading their contents.
function tokens(source: string) {
  const code = source.replace(/\r\n?/g, "\n");
  if (code.includes("\\\n")) return;
  const result: Token[] = [];
  const parts = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\[^\n])*"|'(?:[^'\\\n]|\\[^\n])*'|\w+|<<|>>|[<>!=]=|&&|\|\||\+\+|--|./gy;
  let line = 1;
  for (const match of code.matchAll(parts)) {
    const text = match[0];
    if (/^\s|^\/[/*]/.test(text)) {
      line += text.split("\n").length - 1;
      continue;
    }
    if (text === '"' || text === "'" || (text === "/" && code[match.index + 1] === "*")) return;
    if (/^(?:u8|[uUL])?R$/.test(text) && code[match.index + text.length] === '"') return;
    result.push({ text, line });
  }
  return result;
}

function describeEdit(before: Token[], after: Token[], prefix: Token[]) {
  if (!before.length && after.length === 1 && after[0].text === ";") return "新增了分号";
  if ([...before, ...after].some(({ text }) => /^[;(){}]$/.test(text))) return "有改动";

  const left = prefix.map(({ text }) => /^["']/.test(text) ? "_" : text);
  const open = left.lastIndexOf("(");
  if (open > left.lastIndexOf(")")) {
    const head = left[open - 1];
    const separators = left.slice(open + 1).filter(text => text === ";").length;
    if ((head === "for" && separators === 1) || (head === "while" && !separators)) return "修改了循环条件";
    if (head === "if" && !separators) return "修改了判断条件";
  }
  const start = Math.max(left.lastIndexOf(";"), left.lastIndexOf("{"), left.lastIndexOf("}")) + 1;
  const statement = left.slice(start).join(" ");
  if (/\b(cin >>|scanf \()/.test(statement)) return "修改了输入语句";
  if (/\b(cout <<|printf \()/.test(statement)) return "修改了输出语句";
  return "有改动";
}

// These are visible constructs, not proof that any step is correct or complete.
export function describePracticeProgress(code: string) {
  if (code.length > 24 * 1024) return;
  const parts = tokens(code);
  if (!parts?.length) return;
  const words = new Set(parts.map(part => part.text));
  const observations = [];
  if (words.has("cin") || words.has("scanf") || words.has("getline")) observations.push("读入");
  if (words.has("for") || words.has("while")) observations.push("循环");
  if (words.has("if") || words.has("switch") || words.has("?")) observations.push("条件判断");
  if (words.has("cout") || words.has("printf") || words.has("puts")) observations.push("输出");
  return observations.join("、") || undefined;
}

/** Return only a fixed phrase and line numbers, never any source text or a verdict. */
export function describePracticeRevision(previous: string, current: string): string | undefined {
  if (previous === current || Math.max(previous.length, current.length) > 24 * 1024) return;
  const old = tokens(previous);
  const now = tokens(current);
  if (!old?.length || !now?.length) return;

  let start = 0;
  while (start < old.length && old[start].text === now[start]?.text) start++;
  let end = now.length;
  let oldEnd = old.length;
  while (end > start && oldEnd > start && old[oldEnd - 1].text === now[end - 1].text) {
    end--;
    oldEnd--;
  }

  // One small region only. Pure deletions have no unambiguous current line.
  const changed = Math.max(oldEnd, end) - start;
  const shared = start + now.length - end;
  if (end === start || !shared || changed > 32 || (changed > 8 && changed > 2 * shared)) return;
  const first = now[start].line;
  const last = now[end - 1].line;
  if (last - first > 3 || (oldEnd > start && old[oldEnd - 1].line - old[start].line > 3)) return;
  const where = first === last ? `第 ${first} 行` : `第 ${first} 至 ${last} 行`;
  const change = describeEdit(
    old.slice(start, oldEnd),
    now.slice(start, end),
    now.slice(Math.max(0, start - 64), start),
  );
  return where + change;
}
