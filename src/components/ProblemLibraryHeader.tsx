import { Code2, ListChecks } from "lucide-react";
import { CollectionHeading } from "@/components/CollectionHeading";
import { FilterLink } from "@/components/FilterChip";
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
      </div>
    </>
  );
}
