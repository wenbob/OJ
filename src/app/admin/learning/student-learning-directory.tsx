"use client";

import { UiBadge } from "@/components/UiBadge";
import { FilterButton } from "@/components/FilterChip";
import { LearningGroups, type GroupSelection } from "@/components/LearningGroups";
import Link from "next/link";
import { ArrowRight, Search, X } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  STUDENT_DIRECTORY_INITIALS,
  type StudentDirectoryInitial,
} from "@/lib/studentDirectoryShared";
import { filterStudentsByUsername } from "@/lib/studentDirectorySearch";

export type LearningStudentDirectoryRow = {
  assignmentCompletedCount: number;
  assignmentProblemCount: number;
  directoryInitial: StudentDirectoryInitial;
  needsAttention: boolean;
  hasLearningData: boolean;
  issueLabels: string[];
  lastTrainingAt: string | null;
  pendingProblemCount: number;
  submissionCount: number;
  topCategory: string | null;
  uniqueAcceptedInWindow: number;
  userId: number;
  username: string;
};

type DashboardProps = { basePath: string; rows: LearningStudentDirectoryRow[]; staffId: number; period: string };
const scopes = { all: "全部学生", attention: "需要关注", incomplete: "专项未完成" };
const initialGroup: GroupSelection = { expanded: false, level: "", stage: "", kind: "", topic: null, chosen: [] };
const subscribe = () => () => {};
type DirectoryView = { keyword: string; scope: keyof typeof scopes; group: GroupSelection; scrollY: number };

function readDirectory(key: string, period: string): DirectoryView {
  const fallback: DirectoryView = { keyword: "", scope: "all", group: initialGroup, scrollY: 0 };
  if (!key) return fallback;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const group = saved?.group;
    if (saved?.period === period && typeof saved.keyword === "string" &&
      typeof saved.scope === "string" && Object.hasOwn(scopes, saved.scope) &&
      typeof group?.expanded === "boolean" && [group.level, group.stage, group.kind].every(v => typeof v === "string") &&
      (group.topic === null || typeof group.topic === "string") && Array.isArray(group.chosen) &&
      group.chosen.length <= 100 && group.chosen.every(Number.isSafeInteger) && Number.isFinite(saved.scrollY)) {
      return { keyword: saved.keyword, scope: saved.scope, group, scrollY: saved.scrollY };
    }
  } catch { /* Storage is optional for navigation. */ }
  return fallback;
}

export function StudentLearningDirectory({ basePath, rows, staffId, period }: DashboardProps) {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const key = hydrated ? ["oj:learning-directory:v1", basePath, staffId].join(":") : "";
  const [state, update] = useState(() => ({ key, ...readDirectory(key, period) }));
  if (key !== state.key) update({ key, ...readDirectory(key, period) });
  const { keyword, scope, group, scrollY } = state;
  useEffect(() => {
    // Only a return from a directory link should resume this view. A new period starts clean.
    if (key) {
      try { sessionStorage.removeItem(key); } catch { /* No persistence required. */ }
    }
  }, [key, period]);

  function remember() {
    if (!key) return;
    try {
      sessionStorage.setItem(key, JSON.stringify({ keyword, scope, group, period, scrollY: window.scrollY }));
    } catch { /* The link still works without storage. */ }
  }

  function setKeyword(keyword: string) {
    update({ ...state, keyword });
  }

  const filteredRows = useMemo(() => {
    const matches = filterStudentsByUsername(rows, keyword);
    if (scope === "attention") return matches.filter(row => row.needsAttention);
    if (scope === "incomplete") return matches.filter(row => row.assignmentProblemCount > row.assignmentCompletedCount);
    return matches;
  }, [keyword, rows, scope]);
  const groups = useMemo(() => {
    const grouped = new Map<StudentDirectoryInitial, LearningStudentDirectoryRow[]>();
    for (const row of filteredRows) {
      const list = grouped.get(row.directoryInitial) ?? [];
      list.push(row);
      grouped.set(row.directoryInitial, list);
    }
    return grouped;
  }, [filteredRows]);

  const [currentInitial, setCurrentInitial] = useState<StudentDirectoryInitial>();
  useEffect(() => {
    const entries = STUDENT_DIRECTORY_INITIALS.filter(initial => groups.has(initial))
      .map(initial => ({ initial, section: document.getElementById(directoryGroupId(initial)) }));
    let frame = 0;
    function updateIndex() {
      frame = 0;
      let current = entries[0]?.initial;
      for (const { initial, section } of entries) {
        if (!section || section.getBoundingClientRect().top > 102) break;
        current = initial;
      }
      const focused = entries.find(({ section }) => {
        if (!section || section !== document.activeElement) return false;
        const { top, bottom } = section.getBoundingClientRect();
        return top < window.innerHeight && bottom > 102;
      });
      setCurrentInitial(focused?.initial ?? current);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(updateIndex);
    }
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [groups]);

  function scrollToInitial(initial: StudentDirectoryInitial) {
    const target = document.getElementById(directoryGroupId(initial));
    if (!target) return;
    const reduceMotion = windowMatchMedia("(prefers-reduced-motion: reduce)");
    setCurrentInitial(initial);
    target.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
    target.focus({ preventScroll: true });
  }

  return (
    <>
      <LearningGroups
        basePath={basePath}
        period={period}
        filters={group}
        change={group => update({ ...state, group })}
        remember={remember}
        scrollY={scrollY}
      />
      <section className="surface min-w-0" aria-label="学生目录">
        <div className="flex min-w-0 flex-wrap items-center gap-3 border-b border-ink-950/10 px-4 py-3">
          <h2 className="text-lg font-black">学生目录</h2>
          <div role="group" aria-label="学生范围" className="flex flex-wrap gap-1.5">
            {(Object.keys(scopes) as Array<keyof typeof scopes>).map(value => (
              <FilterButton key={value} active={scope === value} onClick={() => update({ ...state, scope: value })}>
                {scopes[value]}
              </FilterButton>
            ))}
          </div>
          <div className="relative min-w-0 flex-[1_1_14rem]">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-steel"
              size={16}
            />
            <input
              type="search"
              aria-label="搜索学生"
              className="field w-full [&::-webkit-search-cancel-button]:hidden"
              style={{ paddingLeft: "2.5rem", paddingRight: "2.75rem" }}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="输入学生用户名"
              value={keyword}
            />
            {keyword ? (
              <button
                aria-label="清空学生搜索"
                className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center text-ink-500 hover:text-clay focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay"
                onClick={() => setKeyword("")}
                type="button"
              >
                <X size={16} />
              </button>
            ) : null}
          </div>
          <p className="text-xs font-black text-ink-600" aria-live="polite">
            当前结果 {filteredRows.length} / {rows.length}
          </p>
        </div>

        <nav
          aria-label="按学生姓名首字母定位"
          className="sticky top-0 z-20 flex gap-1 overflow-x-auto border-b border-ink-950/10 bg-[var(--arena-paper)] px-3 py-2 shadow-sm"
        >
          {STUDENT_DIRECTORY_INITIALS.map((initial) => {
            const available = groups.has(initial);
            return (
              <button
                aria-label={
                  available
                    ? `定位到 ${initial} 开头的学生`
                    : `${initial} 开头暂无学生`
                }
                aria-current={available && initial === currentInitial ? "location" : undefined}
                className={`grid h-10 min-w-8 flex-1 place-items-center rounded-md border text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-ink-300 [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:min-w-11 ${available && initial === currentInitial ? "border-steel bg-steel text-white" : "border-ink-950/10 bg-white text-steel enabled:hover:border-clay enabled:hover:text-clay"}`}
                disabled={!available}
                key={initial}
                onClick={() => scrollToInitial(initial)}
                type="button"
              >
                {initial}
              </button>
            );
          })}
        </nav>

        {filteredRows.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-base font-black text-ink-800">没有找到匹配的学生</p>
            <p className="mt-2 text-sm font-semibold text-ink-600">
              请检查用户名或切换学生范围。
            </p>
            <button
              className="btn btn-secondary mt-4"
              onClick={() => update({ ...state, keyword: "", scope: "all" })}
              type="button"
            >
              查看全部学生
            </button>
          </div>
        ) : (
          <div>
            {STUDENT_DIRECTORY_INITIALS.flatMap((initial) => {
              const groupRows = groups.get(initial);
              if (!groupRows?.length) return [];
              return [
                <section
                  className="scroll-mt-24"
                  id={directoryGroupId(initial)}
                  key={initial}
                  tabIndex={-1}
                >
                  <div className={`flex items-center gap-3 border-b border-ink-950/10 px-5 py-2 ${initial === currentInitial ? "bg-[var(--arena-info-bg)]" : "bg-ink-950/[0.035]"}`}>
                    <h3 className="data-number text-sm font-bold text-steel">
                      {initial}
                    </h3>
                    <span className="text-xs text-ink-600">{groupRows.length} 名学生</span>
                  </div>
                  <div className="divide-y divide-ink-950/10">
                    {groupRows.map((row) => (
                      <Link
                        onNavigate={remember}
                        className="arena-link-card grid min-w-0 gap-3 p-4 [overflow-wrap:anywhere] md:grid-cols-[1.15fr_1fr_1fr_auto] md:items-center"
                        href={`${basePath}/learning/${row.userId}?window=${period}`}
                        key={row.userId}
                      >
                        <div>
                          <p className="text-lg font-black text-ink-950">
                            {row.username}
                          </p>
                          <p className="mt-1 text-xs font-bold text-ink-600">
                            {row.lastTrainingAt
                              ? `最后训练 ${formatDate(row.lastTrainingAt)}`
                              : "尚无编程提交"}
                          </p>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <MiniStat label="提交" value={row.submissionCount} />
                          <MiniStat
                            label="唯一 AC"
                            value={row.uniqueAcceptedInWindow}
                          />
                          <MiniStat label="待攻克" value={row.pendingProblemCount} />
                        </div>
                        <div>
                          <div className="flex flex-wrap gap-1.5">
                            {row.needsAttention && <UiBadge tone="warning">需要关注</UiBadge>}
                            {!row.hasLearningData ? (
                              <Tag label="尚无编程学情" tone="muted" />
                            ) : row.issueLabels.length ? (
                              row.issueLabels.slice(0, 2).map((label) => (
                                <Tag key={label} label={label} tone="warn" />
                              ))
                            ) : (
                              <Tag label="编程训练稳定" tone="good" />
                            )}
                          </div>
                          <p className="mt-2 text-xs font-bold text-ink-600">
                            {row.topCategory
                              ? `最薄弱：${row.topCategory}`
                              : "暂无薄弱分类"}
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-4 md:justify-end">
                          <span className={`text-xs font-bold tabular-nums ${row.assignmentCompletedCount < row.assignmentProblemCount ? "text-clay" : "text-ink-600"}`}>
                            专项 {row.assignmentCompletedCount}/
                            {row.assignmentProblemCount}
                          </span>
                          <ArrowRight className="text-clay" size={18} />
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>,
              ];
            })}
          </div>
        )}
      </section>
    </>
  );
}

function directoryGroupId(initial: StudentDirectoryInitial) {
  return `learning-student-group-${initial === "#" ? "other" : initial}`;
}

function windowMatchMedia(query: string) {
  return typeof window !== "undefined" && window.matchMedia(query).matches;
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <span className="bg-ink-950/[0.04] px-2 py-2">
      <b className="data-number block text-lg text-ink-950">{value}</b>
      <span className="text-[11px] font-bold text-ink-600">{label}</span>
    </span>
  );
}

function Tag({
  label,
  tone,
}: {
  label: string;
  tone: "good" | "muted" | "warn";
}) {
  const style =
    tone === "good"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : tone === "warn"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-ink-950/10 bg-stone-100 text-ink-600";
  return (
    <UiBadge className={`border px-2 py-1 text-[11px] font-black ${style}`}>
      {label}
    </UiBadge>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}
