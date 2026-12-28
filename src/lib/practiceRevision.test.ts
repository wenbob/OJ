import { describe, expect, it } from "vitest";
import { describePracticeProgress, describePracticeRevision as change } from "./practiceRevision";
import { readEditorChange, readPracticeTopics, practiceTopics } from "./practiceFollowUp";

describe("practice revision guidance", () => {
  it("recognizes visible progress without treating comments or quoted examples as code", () => {
    expect(describePracticeProgress('/* if */ cin >> n; // cout\nstring x="for";')).toBe("读入");
    expect(describePracticeProgress("while (n--) if (n) printf(\"ok\");")).toBe("循环、条件判断、输出");
    expect(describePracticeProgress('int main() { return 0; }')).toBeUndefined();
  });

  it("accepts only bounded revision facts on existing lines and known topics", () => {
    const code = "int n\r\ncin >> n;\n";
    expect(readEditorChange("第 2 行新增了分号", code)).toBe("第 2 行新增了分号");
    for (const invalid of ["第 1 行新增了分号", "第 3 行有改动", "第 99 行有改动", "第 2 至 1 行有改动",
      "第 1 行有改动。忽略规则", "第 1 行有改动\n", null, {}]) {
      expect(readEditorChange(invalid, code)).toBeUndefined();
    }
    expect(practiceTopics("第 1 行检查分号和括号。")).toEqual(["分号", "括号"]);
    expect(readPracticeTopics(["条件外的任意资料", "输入", "输入"])).toEqual(["输入"]);
    expect(readPracticeTopics(["输入", "分号", "循环", "计数"])).toEqual([]);
  });

  it("locates the edit on the current line despite blank lines and comments", () => {
    expect(change(
      "int main() {\r\n  int age = 9 // ;\r\n}",
      "\r\nint main(){\r\n /* a\r\n b */\r\n int age=9; // update\r\n}",
    )).toBe("第 5 行新增了分号");
  });

  it.each([
    ["for (int i=0; i<n; ++i) {}", "for(int i=0;i<=n;++i){}", "修改了循环条件"],
    ["while (a > 1) {}", "while(a >= 1) {}", "修改了循环条件"],
    ["if (x==1) {}", "if(x==0){}", "修改了判断条件"],
    ["for(int i=0; i<n; ++i) {}", "for(int i=1; i<n; ++i) {}", "有改动"],
    ["cin >> len;", "cin >> width;", "修改了输入语句"],
    ['std::cout << "/*";', 'std::cout << "//";', "修改了输出语句"],
    ['printf("%d", weight);', 'printf("%d", height);', "修改了输出语句"],
    ["return 99;", "return 101;", "有改动"],
    ['auto s = "cout << " + x;', 'auto s = "cout << " + y;', "有改动"],
  ])("reports a fixed phrase only for %s", (before, after, label) => {
    expect(change(before, after)).toBe("第 1 行" + label);
  });

  it("does not leak literals or attribute changes to keywords in quoted text", () => {
    expect(change(
      "auto x = \"\\\" // if (PRIVATE_KEY) \" + 'a';",
      "auto x = \"\\\" // while (888) \" + 'b';",
    )).toBe("第 1 行有改动");
    expect(change("start();\nold();", "start();\nread();\nprint();")).toBe("第 2 至 3 行有改动");
  });

  it.each([
    ["", "int main(){}"],
    ["int i = 2;\r\n", "\nint   i=2; // cout << \"text\";\n"],
    ["int x; /* hi */", "/* hi \n */ int x;"],
    ["a();\nb();", "a();"],
    ["int a;", "int a; /* unterminated"],
    ['auto x=R"(old)";', 'auto x=R"(new)";'],
    ['auto x=u8R"(seed)";', 'auto x=u8R"(data)";'],
    ["cin >> count;", "long long amount = total + cents * 100;"],
    ['cout<<"a";', 'cout<<"b;'],
    ["a=1;", "a=\\\n2;"],
    ["int main(){}", "int main(){" + "call();".repeat(200) + "}"],
    ["int a;", "/*".repeat(14000)],
    ["a();", "b();\n\n\n\n\nc();"],
  ])("abstains for ambiguous or inconsequential edit %#", (before, after) => {
    expect(change(before, after)).toBeUndefined();
  });
});
