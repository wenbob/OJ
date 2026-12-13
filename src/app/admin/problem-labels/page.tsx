import Link from "next/link";
import { PageHeading } from "@/components/PageHeading";
import { FilterLink } from "@/components/FilterChip";
import { Pagination } from "@/components/Pagination";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { requirePageUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { listProblemLabels, readLabelFilter } from "@/lib/problemLearningLabels";
import { LabelReview } from "./label-review";

const base = "/admin/problem-labels";
const types = { programming: "编程题", objective: "选择判断整组", items: "选择判断小题" };
const states = { pending: "待审核", reviewed: "已审核", all: "全部" };

export default async function ProblemLabelsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageUser("admin");
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["type", "state", "q", "page"]) {
    const value = query[key];
    if (value) params.set(key, Array.isArray(value) ? value[0] : value);
  }
  const filter = readLabelFilter(params);
  const { type, state, q } = filter;
  const { rows, pagination } = await listProblemLabels(prisma, filter);
  const makeHref = (changes: Record<string, string>) =>
    base + "?" + new URLSearchParams({ type, state, q, ...changes });
  return (
    <section className="surface min-w-0">
      <div className="space-y-4 border-b border-ink-950/10 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PageHeading kind="problem">级别与知识点</PageHeading>
          <Link className="btn btn-secondary" href="/admin/problems">返回题目管理</Link>
        </div>
        <p className="text-sm leading-6 text-ink-600">
          根据题目分类、标题和题面给出建议。勾选核对后的项目再保存。客观题可以逐小题标注，题面发生变动后需要重新审核。
        </p>
        <nav aria-label="标签题型" className="flex flex-wrap gap-2">
          {Object.entries(types).map(([key, label]) => <FilterLink key={key} href={makeHref({ type: key })} active={type === key}>{label}</FilterLink>)}
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="审核进度" className="flex flex-wrap gap-2">
            {Object.entries(states).map(([key, label]) => <FilterLink key={key} href={makeHref({ state: key })} active={state === key}>{label}</FilterLink>)}
          </nav>
          <form className="flex min-w-0 items-center gap-2" method="get" action={base}>
            <input type="hidden" name="type" value={type} />
            <input type="hidden" name="state" value={state} />
            <input key={q} type="search" className="field" name="q" defaultValue={q} maxLength={100} placeholder="题号、题名或分类" aria-label="题号、题名或分类" />
            <button className="btn btn-secondary shrink-0">搜索</button>
          </form>
        </div>
      </div>
      {rows.length
        ? <LabelReview key={JSON.stringify(filter)} rows={rows} />
        : <div className="p-6"><AcademyEmptyState icon="problem" compact title={q ? "未找到匹配题目" : "当前没有对应的题目"} description="可以更换题型、审核状态或搜索内容。" /></div>}
      <Pagination {...pagination} basePath={base} searchParams={{ type, state, q }} />
    </section>
  );
}

