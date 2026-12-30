import { Code2, ListChecks, X } from "lucide-react";
import { CollectionHeading } from "@/components/CollectionHeading";
import { FilterLink } from "@/components/FilterChip";
import { NavigationLink } from "@/components/NavigationLink";
import { ProblemCategories, ProblemLibraryFilters } from "@/components/ProblemLibraryFilters";
import { problemLibraryHref, type ProblemLibraryPath, type ProblemListFilters } from "@/lib/problemListFilters";

type Props = {
  title: string;
  basePath: ProblemLibraryPath;
  filters: ProblemListFilters;
  pageSize: number;
  total: number;
  visible: number;
  categories: string[];
  difficulties: string[];
  currentHref: string;
};

export function ProblemLibraryHeader({
  title, basePath, filters, pageSize, total, visible, categories, difficulties, currentHref,
}: Props) {
  const href = (changes: Partial<ProblemListFilters>) =>
    problemLibraryHref({ ...filters, ...changes }, { pageSize, basePath });
  const activeFilters = [
    { label: "题名 / 题号", value: filters.q, remove: { q: "" } },
    { label: "难度", value: filters.difficulty, remove: { difficulty: "" } },
    { label: "通过状态", value: { accepted: "已通过", unaccepted: "未通过", all: "" }[filters.completion], remove: { completion: "all" as const } },
    { label: "分类", value: filters.category, remove: { category: "" } },
  ].filter(({ value }) => value);
  return (
    <>
      <CollectionHeading kind="practice" title={title} meta={`共 ${total} 道题 · 当前 ${visible} 道`} label="题型">
        <FilterLink active={filters.problemType === "programming"}
          href={href({ problemType: "programming", category: "", difficulty: "" })}>
          <Code2 aria-hidden size={16} />编程题
        </FilterLink>
        <FilterLink active={filters.problemType === "objective"}
          href={href({ problemType: "objective", category: "", difficulty: "" })}>
          <ListChecks aria-hidden size={16} />选择判断题
        </FilterLink>
      </CollectionHeading>
      <div className="library-tools">
        <ProblemLibraryFilters key={currentHref} basePath={basePath} filters={filters}
          difficulties={difficulties} pageSize={pageSize} />
        <ProblemCategories selected={filters.category}>
          <FilterLink active={!filters.category} href={href({ category: "" })}>全部</FilterLink>
          {categories.map(category => (
            <FilterLink key={category} active={filters.category === category} href={href({ category })}>
              {category}
            </FilterLink>
          ))}
        </ProblemCategories>
        {activeFilters.length > 0 && (
          <div role="group" aria-label="已应用的筛选条件" className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            <span className="text-ink-600">已筛选</span>
            {activeFilters.map(({ label, value, remove }) => (
              <NavigationLink key={label} href={href(remove)} aria-label={`移除${label}筛选，${value}`}
                className="inline-flex min-h-9 min-w-0 max-w-full items-center rounded-md bg-steel/10 px-2.5 py-1 font-semibold text-steel hover:bg-steel/20 [@media(pointer:coarse)]:min-h-11"
                contentClassName="min-w-0 max-w-full">
                <span className="min-w-0 [overflow-wrap:anywhere]">{value}</span>
                <X aria-hidden className="shrink-0" size={14} />
              </NavigationLink>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
