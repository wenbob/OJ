"use client";

import { CopyCodeButton } from "./CopyCodeButton";
import type {
  ProblemType,
  PublicObjectiveItem,
} from "@/lib/objectiveProblem";

type ProblemSample = {
  input: string;
  output: string;
};

type CopyProblemButtonProps = {
  title: string;
  difficulty?: string | null;
  category?: string | null;
  description: string;
  inputDescription: string;
  outputDescription: string;
  samples: ProblemSample[];
  dataRange?: string | null;
  problemType?: ProblemType;
  objectiveItems?: PublicObjectiveItem[];
};

export function CopyProblemButton({
  title,
  difficulty,
  category,
  description,
  inputDescription,
  outputDescription,
  samples,
  dataRange,
  problemType = "programming",
  objectiveItems = [],
}: CopyProblemButtonProps) {
  return <CopyCodeButton
    className="btn btn-secondary ml-auto px-3 py-2 text-sm whitespace-nowrap"
    idleLabel="复制本题"
    getText={() => formatProblemMarkdown({
      title, difficulty, category, description, inputDescription, outputDescription,
      samples, dataRange, problemType, objectiveItems,
    })}
  />;
}

function formatProblemMarkdown({
  title,
  difficulty,
  category,
  description,
  inputDescription,
  outputDescription,
  samples,
  dataRange,
  problemType = "programming",
  objectiveItems = [],
}: CopyProblemButtonProps) {
  if (problemType === "objective") {
    const objectiveBlocks = objectiveItems
      .map(
        (item, index) => `### 第 ${index + 1} 题

${item.stem}

${item.options.map((option) => `${option.label}. ${option.text}`).join("\n")}

分值：${item.score}`,
      )
      .join("\n\n");

    return `# ${title}

## 题型

选择判断

## 难度

${difficulty?.trim() || "未设置"}

## 分类

${category?.trim() || "未分类"}

## 题目描述

${description}

## 客观题

${objectiveBlocks || "暂无小题"}`;
  }

  const sampleBlocks = samples
    .map(
      (sample, index) => `### 输入样例 ${index + 1}

\`\`\`text
${sample.input}
\`\`\`

### 输出样例 ${index + 1}

\`\`\`text
${sample.output}
\`\`\``,
    )
    .join("\n\n");

  return `# ${title}

## 难度

${difficulty?.trim() || "未设置"}

## 分类

${category?.trim() || "未分类"}

## 题目描述

${description}

## 输入格式

${inputDescription}

## 输出格式

${outputDescription}

## 样例

${sampleBlocks || "暂无样例"}

## 数据范围

${dataRange?.trim() || "暂无"}`;
}
