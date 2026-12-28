// Shared server page for administrator and teacher shells.
import { InitialContent } from "@/components/InitialContent";
import { ProblemLibraryHeader } from "@/components/ProblemLibraryHeader";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { ProblemListTable } from "@/components/ProblemListTable";
import { Pagination } from "@/components/Pagination";

import { buildProblemListWhere, problemLibraryHref, readProblemListFilters } from "@/lib/problemListFilters";
import {
  buildPaginationMeta,
  PROBLEM_LIST_PAGE_SIZE,
  readPaginationFromObject,
} from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import {
  getOrderedProblemCategories,
  getProblemOrderBy,
} from "@/lib/problemOrdering";
import {
  getLatestAcceptedSubmissionIdsByProblem,
  getPracticeSubmissionCountsByProblem,
} from "@/lib/problemSubmissionCounts";
import {
  getStaffBasePath,
  requireStaffPageUser,
  type StaffRole,
} from "@/lib/staffAccess";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export function StaffPracticePage(props: PageProps & { role: StaffRole }) {
  return <InitialContent kind="library"><ProblemsContent {...props} /></InitialContent>;
}

async function ProblemsContent({ role, searchParams }: PageProps & { role: StaffRole }) {
  const user = await requireStaffPageUser(role);
  const basePath = getStaffBasePath(role);
  const query = await searchParams;
  const parsedFilters = readProblemListFilters(query);
  const problemType = parsedFilters.problemType ?? "programming";
  const filters = { ...parsedFilters, problemType };
  const libraryPath = `${basePath}/practice` as const;
  const { page, pageSize, skip } = readPaginationFromObject(
    query,
    PROBLEM_LIST_PAGE_SIZE,
  );
  const where = buildProblemListWhere(filters, user.id);
  const [problems, total, allCategories, allDifficulties] = await Promise.all([
    prisma.problem.findMany({
      where,
      select: {
        id: true,
        title: true,
        difficulty: true,
        category: true,
        problemType: true,
      },
      orderBy: getProblemOrderBy("custom"),
      skip,
      take: pageSize,
    }),
    prisma.problem.count({ where }),
    prisma.problem.groupBy({
      by: ["category"],
      where: { archivedAt: null, problemType },
    }),
    prisma.problem.groupBy({ by: ["difficulty"], where: { archivedAt: null, problemType }, orderBy: { difficulty: "asc" } }),
  ]);
  const problemIds = problems.map((problem) => problem.id);
  const [submissionCounts, latestAcceptedSubmissionIds] = await Promise.all([
    getPracticeSubmissionCountsByProblem({ problemIds }),
    getLatestAcceptedSubmissionIdsByProblem({
      problemIds,
      userId: user.id,
    }),
  ]);

  const categoryNames = Array.from(
    new Set(
      allCategories
        .map((problem) => problem.category?.trim() || "未分类")
        .filter(Boolean),
      ),
  );
  const categories = await getOrderedProblemCategories(
    prisma,
    problemType,
    categoryNames,
  );
  const pagination = buildPaginationMeta({ page, pageSize, total });
  const currentHref = problemLibraryHref(filters, { basePath: libraryPath, page, pageSize });
  const hasExtraFilters = Boolean(filters.q || filters.difficulty || filters.completion !== "all");
  const clearHref = problemLibraryHref({ ...filters, category: "", q: "", difficulty: "", completion: "all" }, { basePath: libraryPath, pageSize });

  return (
    <>
      <section className="surface collection-panel problem-library">
        <ProblemLibraryHeader
          title="题目练习"
          basePath={libraryPath}
          filters={filters}
          pageSize={pageSize}
          total={total}
          visible={problems.length}
          categories={categories}
          difficulties={allDifficulties.map(item => item.difficulty).filter(Boolean)}
          currentHref={currentHref}
        />
        <ProblemListTable
          problems={problems}
          submissionCounts={submissionCounts}
          detailHrefBase={`${basePath}/practice/problems`}
          latestAcceptedSubmissionIds={latestAcceptedSubmissionIds}
          submissionHrefBase={`${basePath}/submissions`}
          returnTo={Object.keys(query).length ? currentHref : undefined}
          showProblemId
          emptyState={<AcademyEmptyState compact icon="practice" title={hasExtraFilters ? "没有找到符合条件的题目" : "当前分类下还没有题目"} description={hasExtraFilters ? "试试其他关键词，或放宽难度和通过状态条件。" : "试试其他分类，继续寻找适合的练习。"} href={clearHref} action={hasExtraFilters ? "清空筛选" : "查看全部分类"} />}
        />
        <Pagination
          basePath={`${basePath}/practice`}
          page={pagination.page}
          pageSize={pagination.pageSize}
          searchParams={query}
          total={pagination.total}
          totalPages={pagination.totalPages}
        />
      </section>
    </>
  );
}

export default function AdminPracticePage(props: PageProps) {
  return <StaffPracticePage {...props} role="admin" />;
}
