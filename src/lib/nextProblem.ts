import type { Prisma } from "@prisma/client";
import type { Role } from "./auth";
import { normalizeProblemType } from "./objectiveProblem";
import { prisma } from "./prisma";
import {
  buildProblemListWhere,
  readProblemListFilters,
  safeProblemLibraryReturnTo,
} from "./problemListFilters";
import { getProblemOrderBy } from "./problemOrdering";

export async function getNextLibraryProblemHref(
  user: { id: number; role: Role },
  current: { id: number; sortOrder: number; problemType: string },
  returnTo: string,
  db: Pick<Prisma.TransactionClient, "problem"> = prisma,
) {
  const base = user.role === "student" ? "/student/problems" : `/${user.role}/practice` as const;
  const safeReturn = safeProblemLibraryReturnTo(returnTo, base);
  const filters = readProblemListFilters(new URL(safeReturn, "https://local.invalid").searchParams);
  const problemType = normalizeProblemType(current.problemType);
  if (filters.problemType && filters.problemType !== problemType) return;

  // 通过后当前题可能已退出“未通过”列表。以题库自定义排序的两个字段定位，不依赖旧页码或当前题仍命中筛选。
  const next = await db.problem.findFirst({
    where: {
      // 显式上界让 SQLite 对参数化条件也能从 sortOrder 索引范围开始查找。
      sortOrder: { lte: current.sortOrder },
      AND: [
        buildProblemListWhere({ ...filters, problemType }, user.id),
        {
          OR: [
            { sortOrder: { lt: current.sortOrder } },
            { sortOrder: current.sortOrder, id: { lt: current.id } },
          ],
        },
      ],
    },
    orderBy: getProblemOrderBy("custom"),
    select: { id: true },
  });
  if (!next) return;
  const detailBase = user.role === "student" ? base : `${base}/problems`;
  const suffix = safeReturn === base ? "" : `?returnTo=${encodeURIComponent(safeReturn)}`;
  return `${detailBase}/${next.id}${suffix}`;
}

type LinkedProblem = { archivedAt: Date | null; problemType: string };

export function getNextAssignmentProblemHref(
  assignment: {
    id: number;
    status: string;
    problems: {
      problemId: number | null;
      completedAt: Date | null;
      problem: LinkedProblem | null;
    }[];
  } | null,
  currentId: number,
) {
  if (assignment?.status !== "active") return;
  const { problems } = assignment;
  const index = problems.findIndex(row => row.problemId === currentId);
  if (index < 0) return;
  // 专项允许从中间做起，末尾再补前面遗漏的题，绝不回到当前题。
  for (let offset = 1; offset < problems.length; offset++) {
    const row = problems[(index + offset) % problems.length];
    if (row.problemId && !row.completedAt && row.problem?.problemType === "programming" && !row.problem.archivedAt) {
      return `/student/problems/${row.problemId}?assignment=${assignment.id}`;
    }
  }
}

export function getNextExamProblemHref(
  role: Role,
  exam: {
    id: number;
    examType: string;
    problems: { problemId: number; problem: LinkedProblem }[];
  },
  currentId: number,
) {
  // 学生选择判断考试按整卷提交，切题只使用原有题签。
  if (role === "student" && exam.examType !== "programming") return;
  const index = exam.problems.findIndex(row => row.problemId === currentId);
  if (index < 0) return;
  const next = exam.problems.find((row, i) =>
    i > index && !row.problem.archivedAt && row.problem.problemType === exam.examType,
  );
  if (!next) return;
  const page = role === "student" ? "take" : "practice";
  return `/${role}/exams/${exam.id}/${page}?problemId=${next.problemId}`;
}
