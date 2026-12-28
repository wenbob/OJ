import { InitialContent } from "@/components/InitialContent";
import { ProblemLibraryHeader } from "@/components/ProblemLibraryHeader";
import { ProblemListTable } from "@/components/ProblemListTable";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";

import { Pagination } from "@/components/Pagination";

import { requirePageUser } from "@/lib/auth";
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
  getAcceptedProblemIds,
  getPracticeSubmissionCountsByProblem,
} from "@/lib/problemSubmissionCounts";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function StudentProblemsPage(props: PageProps) {
  return <InitialContent kind="library"><ProblemsContent {...props} /></InitialContent>;
}

async function ProblemsContent({ searchParams }: PageProps) {
  const user = await requirePageUser("student");
  const query = await searchParams;
  const queryParams = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) queryParams.set(name, first);
  }
  const parsedFilters = readProblemListFilters(queryParams);
  const problemType = parsedFilters.problemType ?? "programming";
  const filters = { ...parsedFilters, problemType };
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
    prisma.problem.groupBy({
      by: ["difficulty"],
      where: { archivedAt: null, problemType },
      orderBy: { difficulty: "asc" },
    }),
  ]);
  const problemIds = problems.map((problem) => problem.id);
  const [submissionCounts, acceptedProblemIds] = await Promise.all([
    getPracticeSubmissionCountsByProblem({ problemIds, userId: user.id }),
    getAcceptedProblemIds({ problemIds, userId: user.id }),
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
  const currentHref = problemLibraryHref(filters, { page, pageSize });
  const hasExtraFilters = Boolean(filters.q || filters.difficulty || filters.completion !== "all");
  const clearHref = problemLibraryHref({ ...filters, category: "", q: "", difficulty: "", completion: "all" }, { pageSize });

  return (
    <>
      <section className="surface collection-panel problem-library">
        <ProblemLibraryHeader
          title="日常刷题"
          basePath="/student/problems"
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
          detailHrefBase="/student/problems"
          acceptedProblemIds={acceptedProblemIds}
          returnTo={queryParams.size ? currentHref : undefined}
          showProblemId
          emptyState={<AcademyEmptyState kind="practice" title={hasExtraFilters ? "没有找到符合条件的题目" : "当前分类下还没有题目"} description={hasExtraFilters ? "试试其他关键词，或放宽难度和通过状态条件。" : "试试其他分类，继续寻找适合今天的练习。"} href={clearHref} action={hasExtraFilters ? "清空筛选" : "查看全部分类"} />}
        />
        <Pagination
          basePath="/student/problems"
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
