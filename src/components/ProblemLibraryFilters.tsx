"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition, type FormEvent, type ReactNode } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { NavigationLink } from "@/components/NavigationLink";
import { problemLibraryHref, type ProblemLibraryPath, type ProblemListFilters } from "@/lib/problemListFilters";

export function ProblemCategories({ selected, children }: { selected: string; children: ReactNode }) {
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    const parent = list.current;
    const active = parent?.querySelector<HTMLElement>("[aria-current=page]");
    if (!parent || !active) return;

    // Only move the chip list. A restored filter must not scroll the page away from the results.
    const reveal = () => {
      const box = parent.getBoundingClientRect();
      const chip = active.getBoundingClientRect();
      if (chip.top < box.top + 4 || chip.height + 8 > box.height) parent.scrollTop += chip.top - box.top - 4;
      else if (chip.bottom > box.bottom - 4) parent.scrollTop += chip.bottom - box.bottom + 4;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(parent);
    observer.observe(active);
    return () => observer.disconnect();
  }, [selected]);

  return <nav ref={list} className="library-categories" aria-label="题目分类">{children}</nav>;
}

export function ProblemLibraryFilters({ filters, difficulties, pageSize, basePath = "/student/problems", compact = false, loading = false, onApply }: {
  filters: ProblemListFilters;
  difficulties: string[];
  pageSize: number;
  basePath?: ProblemLibraryPath;
  compact?: boolean;
  loading?: boolean;
  onApply?: (filters: ProblemListFilters) => Promise<void>;
}) {
  const router = useRouter();
  const [navigating, startTransition] = useTransition();
  const composing = useRef(false);
  const pending = navigating || loading;

  function apply(form: HTMLFormElement) {
    const data = new FormData(form);
    const completion = data.get("completion");
    const nextFilters: ProblemListFilters = {
      ...filters,
      q: String(data.get("q") ?? "").trim().slice(0, 100),
      difficulty: String(data.get("difficulty") ?? ""),
      completion: completion === "accepted" || completion === "unaccepted" ? completion : "all",
    };
    changeFilters(nextFilters);
  }

  function changeFilters(nextFilters: ProblemListFilters) {
    // In-place updates must disable old rows immediately. Only the library
    // links wait for an App Router transition before replacing their content.
    if (onApply) {
      void onApply(nextFilters);
      return;
    }
    startTransition(() => router.push(problemLibraryHref(nextFilters, { pageSize, basePath })));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || composing.current) return;
    apply(event.currentTarget);
  }

  const clearedFilters: ProblemListFilters = { ...filters, category: "", q: "", difficulty: "", completion: "all" };
  const clearHref = problemLibraryHref(clearedFilters, { pageSize, basePath });
  return (
    <form aria-label="题库搜索和筛选" aria-busy={pending} className={`mt-5 grid min-w-0 items-end gap-3 sm:grid-cols-2 ${compact ? "" : "lg:grid-cols-[minmax(0,1fr)_minmax(9rem,auto)_minmax(9rem,auto)_auto]"}`} onSubmit={submit}>
      <label className="min-w-0 text-xs font-bold text-ink-700">
        题名 / 题号
        <input className="field mt-1 w-full min-w-0" defaultValue={filters.q} maxLength={100}
          name="q" placeholder="输入题名或题号，如 101" type="search" enterKeyHint="search"
          onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} />
      </label>
      <label className="min-w-0 text-xs font-bold text-ink-700">
        难度
        <select className="field mt-1 w-full" defaultValue={filters.difficulty} name="difficulty" onChange={(event) => { if (event.currentTarget.form) apply(event.currentTarget.form); }}>
          <option value="">全部难度</option>
          {Array.from(new Set([...difficulties, ...(filters.difficulty ? [filters.difficulty] : [])])).map((difficulty) => <option key={difficulty} value={difficulty}>{difficulty}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-xs font-bold text-ink-700">
        通过状态
        <select className="field mt-1 w-full" defaultValue={filters.completion} name="completion" onChange={(event) => { if (event.currentTarget.form) apply(event.currentTarget.form); }}>
          <option value="all">全部状态</option>
          <option value="unaccepted">未通过</option>
          <option value="accepted">已通过</option>
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary min-w-24" aria-busy={pending} disabled={pending} type="submit">
          {pending ? <LoaderCircle className="ui-busy" aria-hidden size={16} /> : <Search aria-hidden size={16} />}
          {pending ? "查询中" : "搜索"}
        </button>
        {onApply ? <button className="academy-text-link text-sm" disabled={pending} onClick={() => changeFilters(clearedFilters)} type="button">清空筛选</button> : <NavigationLink className="academy-text-link text-sm" href={clearHref}>清空筛选</NavigationLink>}
      </div>
    </form>
  );
}
