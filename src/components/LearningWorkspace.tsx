"use client";

import { Activity, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronDown, ChevronUp, LibraryBig, Search } from "lucide-react";
import {
  archiveTime,
  drillFilters,
  errorFilters,
  groupTopicValues,
  kindLabels,
  outcome,
  pickKey,
  reasonOptions,
  repeatThreshold,
  sourceLabels,
  stateFilters,
  titleFor,
  type ArchiveFilters,
  type ArchiveList,
  type ArchiveRow,
  type Diagnostic,
  type Pick,
} from "@/lib/archiveShared";
import { AcademyEmptyState } from "./AcademyEmptyState";
import { UiBadge } from "./UiBadge";
import { FilterButton } from "./FilterChip";
import { AttemptTimeline } from "./AttemptTimeline";
import { archiveUrl, Choice, levels, Pager, useArchive } from "./ArchiveTools";
import { LearningStages } from "./LearningStages";
import { useTrainingDraft } from "./useTrainingDraft";
import { PersonalTraining } from "./PersonalTraining";
import { LearningTracking } from "./LearningTracking";
import { ObjectivePracticeHistory } from "./ObjectivePracticeBuilder";
import { PageHeading } from "./PageHeading";

type Base = "/admin" | "/teacher" | "/student";
type Props = { studentId: number; username: string; children?: ReactNode } & (
  | { basePath: "/admin" | "/teacher"; staffId: number }
  | { basePath: "/student"; staffId?: undefined }
);
const views = {
  overview: "学情概览",
  archive: "做题档案",
  diagnose: "错题分析",
  training: "个性化训练",
  tracking: "作业与考试跟踪",
};
const filterKeys = [
  "from",
  "to",
  "source",
  "stage",
  "level",
  "kind",
  "reason",
  "issue",
  "alsoIssue",
  "state",
  "topic",
  "groupTopics",
  "q",
  "first",
  "multiple",
  "withError",
  "min",
  "sort",
  "page",
];
const allReasons = Object.fromEntries(reasonOptions.map((r) => [r, r]));

function optionLabel(prefix: string, options: Record<string, string>, value: string) {
  return Object.hasOwn(options, value) ? `${prefix} · ${options[value]}` : "";
}

function RepeatMinimum({ value, change }: { value: number; change: (min: string) => void }) {
  const [draft, setDraft] = useState<string>();
  return (
    <label>
      反复错的最低次数
      <input
        className="field mt-1 w-full"
        type="number"
        min={2}
        max={100}
        value={draft ?? String(value)}
        aria-invalid={draft !== undefined}
        onBlur={() => setDraft(undefined)}
        onChange={(e) => {
          const input = e.currentTarget;
          if (!input.value || !input.validity.valid) return setDraft(input.value);
          setDraft(undefined);
          change(String(input.valueAsNumber));
        }}
      />
      {draft !== undefined && <span role="alert">请输入 2 至 100 的整数，当前按 {value} 次筛选。</span>}
    </label>
  );
}

export function LearningWorkspace({ studentId, username, staffId, basePath, children }: Props) {
  const staff = basePath !== "/student";
  const params = useSearchParams();
  const { selection, select, draft } = useTrainingDraft(staffId, basePath, studentId);
  const [pending, busy] = useState<"practice" | "distribution" | null>(null);
  const [version, refresh] = useState(0);
  const [resetKey, resetInputs] = useState(0);
  const raw = params.get("view") ?? "";
  const tabs = Object.entries(views).filter(([k]) => staff || k === "archive" || k === "diagnose");
  const view = tabs.some(([k]) => raw === k) ? raw : staff ? "overview" : "archive";
  const filters: ArchiveFilters = {};
  for (const key of filterKeys)
    if (params.get(key) && (key !== "reason" || staff)) filters[key] = params.get(key)!;
  const groups = groupTopicValues(filters.groupTopics);
  const also = (filters.alsoIssue || "").split(",").filter(Boolean);
  const repeat = filters.issue === "repeat" || also.includes("repeat");
  if (filters.min) filters.min = String(repeatThreshold(filters.min));
  const appliedFilters: [string, string][] = [
    ["q", filters.q && "检索 · " + filters.q],
    ["kind", optionLabel("题型", kindLabels, filters.kind)],
    ["stage", optionLabel("阶段", levels, filters.stage)],
    ["level", optionLabel("级别", levels, filters.level)],
    ["issue", filters.issue === "repeat" ? "反复错 ≥ " + repeatThreshold(filters.min) + " 次" : optionLabel("错误经历", errorFilters, filters.issue)],
    ["state", optionLabel("当前状态", stateFilters, filters.state)],
    ["source", Object.hasOwn(sourceLabels, filters.source) ? sourceLabels[filters.source as keyof typeof sourceLabels] : ""],
    ["from", filters.from && filters.from + " 起"],
    ["to", filters.to && filters.to + " 止"],
    ["reason", filters.reason && "错因 · " + filters.reason],
    ["first", filters.first === "1" ? "首次有效作答就错" : ""],
    ["multiple", filters.multiple === "1" && !repeat ? "反复错 ≥ " + repeatThreshold(filters.min) + " 次" : ""],
    ["sort", filters.sort === "errors" ? "错误最多优先" : ""],
  ];
  const set = (next: ArchiveFilters = {}, tab = view, clear = false) => {
    const q = new URLSearchParams(params.toString());
    if (clear) {
      filterKeys.forEach((k) => q.delete(k));
      resetInputs((n) => n + 1);
    }
    if (Object.keys(next).length && !next.page) q.delete("page");
    Object.entries(next).forEach(([k, v]) => (v ? q.set(k, v) : q.delete(k)));
    q.set("view", tab);
    const url = location.pathname + "?" + q.toString();
    if (tab === view) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
  };
  const sourceControl = (
    <Choice label="作答来源" options={sourceLabels} value={filters.source} onChange={(source) => set({ source })} />
  );
  const list = useArchive<ArchiveList>(
    view === "archive" ? archiveUrl("archive", studentId, { ...filters, version }) : "",
    { keepWhileReloading: true },
  );
  const analysis = useArchive<Diagnostic[]>(
    view === "diagnose" ? archiveUrl("diagnose", studentId, { ...filters, version }) : "",
  );
  const go = (tab: string) => set({}, tab);
  function toggle(row: ArchiveRow) {
    const p: Pick = {
      ...row,
      caseIndex: row.item,
      title: titleFor(row),
      reason: row.errors ? `历史错 ${row.errors} 次` : "从做题档案选入",
    };
    const key = pickKey(p);
    select((prev) =>
      prev.some((v) => pickKey(v) === key) ? prev.filter((v) => pickKey(v) !== key) : [...prev, p],
    );
  }
  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <PageHeading kind="learning">{staff ? username + " 的学情" : "我的学习档案"}</PageHeading>
        <Link
          className="text-sm font-bold text-steel"
          href={staff ? basePath + "/learning?window=" + (params.get("window") || "30d") : "/student/review"}
        >
          ← {staff ? "返回学情看板" : "返回错题本"}
        </Link>
      </div>
      <nav className="mb-3 flex flex-wrap gap-2" aria-label="学习档案栏目">
        {tabs.map(([key, name]) => (
          <FilterButton key={key} disabled={!!pending || (key === "training" && !draft.ready)} active={view === key} onClick={() => go(key)}>
            <span>{name}</span>
            {key === "training" && selection.length > 0 && <b> · {selection.length}</b>}
          </FilterButton>
        ))}
      </nav>
      {view === "overview" && children}
      {(view === "archive" || view === "diagnose") && (
        <div className={staff ? "grid min-w-0 gap-3 [&>section]:!my-0" : "grid min-w-0 gap-4"}>
          {view === "archive" && staff && (
            <LearningStages studentId={studentId} onChange={() => refresh((x) => x + 1)} />
          )}
          <section className={staff ? "surface grid min-w-0 gap-3 p-3 sm:p-4" : "surface grid min-w-0 gap-4 p-4 sm:p-5"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-black">
                {view === "archive" ? "检索历史作答" : "从记录找线索"}
              </h2>
              <button className="min-h-9 text-sm font-bold text-steel hover:underline [@media(pointer:coarse)]:min-h-11" onClick={() => set({}, view, true)}>
                清空筛选
              </button>
            </div>
            <form
              key={JSON.stringify([view, filters.q, resetKey])}
              className="flex min-w-0 flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                set({ q: String(new FormData(e.currentTarget).get("q") ?? "").trim() });
              }}
            >
              <input
                name="q"
                type="search"
                className="field min-w-0 flex-1"
                aria-label="搜索做题档案"
                maxLength={100}
                defaultValue={filters.q}
                placeholder="题号、题名、分类、标签或小题内容"
              />
              <button type="submit" className="btn btn-secondary">
                <Search size={15} />
                检索
              </button>
            </form>
            <div className={staff ? "grid min-w-0 grid-cols-2 gap-2 md:grid-cols-5" : "grid min-w-0 grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"}>
              <Choice
                label="题型"
                options={kindLabels}
                value={filters.kind}
                onChange={(kind) => set({ kind })}
              />
              <Choice
                label="做题时的阶段"
                options={levels}
                value={filters.stage}
                onChange={(stage) => set({ stage })}
              />
              <Choice
                label="题目级别"
                options={levels}
                value={filters.level}
                onChange={(level) => set({ level })}
              />
              {!staff && sourceControl}
              <Choice
                label="错误经历"
                options={errorFilters}
                value={filters.issue}
                onChange={(issue) => set({ issue, alsoIssue: also.filter((k) => k !== issue).join(",") })}
              />
              <Choice
                label="当前状态"
                options={stateFilters}
                value={filters.state}
                onChange={(state) => set({ state })}
              />
            </div>
            <details
              key={resetKey}
              open={repeat || (!staff && !!(filters.from || filters.to || filters.multiple || filters.first || filters.sort))}
            >
              <summary className="cursor-pointer rounded-md py-2 text-sm font-semibold text-ink-600 hover:text-steel [@media(pointer:coarse)]:min-h-11">
                {staff && <span>作答来源、</span>}<span>日期、错因与重复次数</span>
              </summary>
              <div className="mt-3 grid min-w-0 gap-3 text-xs font-bold sm:grid-cols-2 lg:grid-cols-4">
                {staff && sourceControl}
                {["from", "to"].map((key, i) => (
                  <label key={key}>
                    {i ? "结束日期" : "开始日期"}（北京时间）
                    <input
                      type="date"
                      className="field mt-1 w-full min-w-0"
                      value={filters[key] ?? ""}
                      onChange={(e) => set({ [key]: e.target.value })}
                    />
                  </label>
                ))}
                {staff && (
                  <Choice
                    label="教师确认的错因"
                    options={allReasons}
                    value={filters.reason}
                    onChange={(reason) => set({ reason })}
                  />
                )}
                <Choice
                  label="排序"
                  options={{ errors: "范围内错误最多" }}
                  all="最近作答优先"
                  value={filters.sort}
                  onChange={(sort) => set({ sort })}
                />
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={filters.first === "1"}
                    onChange={(e) => set({ first: e.target.checked ? "1" : "" })}
                  />
                  首次有效作答就错
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={filters.multiple === "1" || repeat}
                    disabled={repeat}
                    onChange={(e) => set({ multiple: e.target.checked ? "1" : "" })}
                  />
                  范围内反复错
                </label>
                <RepeatMinimum key={resetKey} value={repeatThreshold(filters.min)} change={(min) => set({ min })} />
              </div>
            </details>
            <div role="group" aria-label="已应用的档案筛选条件" className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden [&>button]:min-h-9 [&>button]:max-w-full [&>button]:rounded-md [&>button]:bg-clay/10 [&>button]:px-2.5 [&>button]:py-1.5 [&>button]:[overflow-wrap:anywhere] [&>button:hover]:bg-clay/20 [@media(pointer:coarse)]:[&>button]:min-h-11">
              {appliedFilters.map(([key, label]) => label && (
                <button
                  type="button"
                  key={"active-" + key}
                  title={`移除筛选，${label}`}
                  className="text-sm font-bold text-clay"
                  onClick={() => set({ [key]: "" })}
                >
                  {label} ×
                </button>
              ))}
              {also.map((key) => (
                <button
                  key={key}
                  className="justify-self-start text-sm font-bold text-clay"
                  onClick={() => set({ alsoIssue: also.filter((k) => k !== key).join(",") })}
                >
                  同时满足 · {errorFilters[key as keyof typeof errorFilters] || key} ×
                </button>
              ))}
              {groups.map((name) => (
                <button
                  key={"group-" + name}
                  className="justify-self-start text-sm font-bold text-clay"
                  onClick={() => set({ groupTopics: groups.length > 1 ? JSON.stringify(groups.filter((t) => t !== name)) : "" })}
                >
                  知识点或分类 · {name || "未分类"} ×
                </button>
              ))}
              {filters.withError && (
                <button
                  className="justify-self-start text-sm font-bold text-clay"
                  onClick={() => set({ withError: "" })}
                >
                  仅范围内曾错 ×
                </button>
              )}
              {filters.topic && (
                <button
                  className="justify-self-start text-sm font-bold text-clay"
                  onClick={() => set({ topic: "" })}
                >
                  知识点或分类 · {filters.topic} ×
                </button>
              )}
            </div>
            <p className="text-xs leading-5 text-ink-600">
              按编程整题和客观小题计数。阶段按作答日期匹配，题目级别可由题库信息推断。漏答和格式待核单列。首次、通过及最近结果保留全部历史。
            </p>
          </section>
          {view === "archive" ? (
            <>
              {list.status}
              {list.data && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ["", "全部", "all"],
                        ["ever", "曾错", "ever"],
                        ["relapse", "通过后又错", "relapse"],
                        ["across", "跨天错", "across"],
                        ["blank", "漏答", "blank"],
                        ["invalid", "待核", "invalid"],
                      ] as const
                    ).map(([key, label, count]) => (
                      <FilterButton
                        key={key}
                        active={
                          (filters.issue || "") === key &&
                          !filters.state &&
                          !filters.first &&
                          !filters.multiple &&
                          !filters.withError
                        }
                        onClick={() => set({ issue: key, state: "", first: "", multiple: "", withError: "" })}
                      >
                        {label} {list.data!.summary[count]}
                      </FilterButton>
                    ))}
                  </div>
                  <div className={staff ? "sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f5efe2] py-2" : "flex flex-wrap items-center justify-between gap-2"}>
                    <span className="text-sm font-bold">
                      匹配 {list.data.total} 道<span className="hidden sm:inline"> · 下方次数按筛选范围显示</span>
                    </span>
                    {staff && (
                      <button className="btn btn-primary" disabled={!draft.ready} onClick={() => go("training")}>
                        <LibraryBig size={16} />
                        去组题 · 已选 {selection.length}
                      </button>
                    )}
                  </div>
                  <section className="surface min-w-0 divide-y divide-ink-950/10 overflow-hidden">
                    {!list.data.rows.length && (
                      <AcademyEmptyState
                        compact
                        icon="learning"
                        title="没有匹配的作答"
                        description="可切换题型、级别或清空筛选。未标注阶段的作答可单独查询。"
                      />
                    )}
                    {list.data.rows.map((row) => (
                      <RecordCard
                        key={row.anchor}
                        {...{ row, basePath, studentId, toggle }}
                        ready={draft.ready}
                        onNoteSaved={staff && filters.reason ? list.reload : undefined}
                        selected={selection.some(
                          (v) => v.problemId === row.problemId && v.caseIndex === row.item,
                        )}
                        related={() =>
                          set(
                            { topic: row.category, kind: row.kind === "unknown" ? "" : row.kind },
                            "training",
                          )
                        }
                      />
                    ))}
                    <Pager
                      page={list.data.page}
                      pages={list.data.pages}
                      change={(n) => set({ page: String(n) })}
                    />
                  </section>
                </>
              )}
            </>
          ) : (
            <>
              {analysis.status}
              {analysis.data?.length === 0 && (
                <AcademyEmptyState
                  compact
                  title="当前没有足够的错题记录"
                  description="可放宽日期或题型范围，查看更早的记录。"
                />
              )}
              <div className="grid min-w-0 gap-4 md:grid-cols-2">
                {analysis.data?.map((card) => (
                  <article
                    key={card.key + card.value}
                    className="surface grid content-start gap-3 break-words p-5"
                  >
                    <p className="arena-kicker">{card.key === "topic" ? "知识点或分类" : "作答记录"}</p>
                    <h3 className="text-xl font-black">{card.label}</h3>
                    <p className="text-sm font-bold">{card.description}</p>
                    <p className="text-sm leading-6 text-ink-600">{card.action}</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="btn btn-secondary"
                        onClick={() => set(drillFilters(filters, card), "archive")}
                      >
                        查看记录
                      </button>
                      {staff && (
                        <button
                          className="btn btn-primary"
                          onClick={() => set(drillFilters(filters, card), "training")}
                        >
                          针对性组题
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {staff && view === "training" && !draft.ready && <p role="status">正在恢复题单…</p>}
      {basePath !== "/student" && draft.ready && (
        <Activity mode={view === "training" ? "visible" : "hidden"}>
          <PersonalTraining
            key={JSON.stringify([basePath, staffId, studentId, params.get("retest"), params.get("problems")])}
            staffId={staffId}
            {...{ studentId, username, basePath, filters, selection, select, pending, busy, draft }}
          />
        </Activity>
      )}
      {view === "tracking" && basePath !== "/student" && (
        <div className="grid min-w-0 gap-5">
          {params.get("created") === "1" && (
            <p role="status" className="bg-emerald-50 p-3 text-sm font-bold text-emerald-800">
              编程专项已下发，可在下方查看完成情况。
            </p>
          )}
          <LearningTracking studentId={studentId} basePath={basePath} />
          <ObjectivePracticeHistory studentId={studentId} />
        </div>
      )}
    </div>
  );
}
function RecordCard({
  row,
  studentId,
  basePath,
  selected,
  ready,
  toggle,
  related,
  onNoteSaved,
}: {
  row: ArchiveRow;
  studentId: number;
  basePath: Base;
  selected: boolean;
  ready: boolean;
  toggle: (row: ArchiveRow) => void;
  related: () => void;
  onNoteSaved?: () => void;
}) {
  const [open, expand] = useState(false);
  const staff = basePath !== "/student";
  return (
    <article className={selected ? "bg-steel/10" : ""}>
      <div className="flex min-w-0 items-start gap-3 p-4 [overflow-wrap:anywhere]">
        {staff && (
          <input
            type="checkbox"
            className="mt-1 h-5 w-5 shrink-0 accent-steel"
            disabled={!row.usable || !ready}
            checked={selected && row.usable}
            onChange={() => toggle(row)}
            aria-label={"选择 " + titleFor(row)}
          />
        )}
        <div className="grid min-w-0 flex-1 gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-ink-600">
            <span>
              #{row.problemId} · {kindLabels[row.kind]}
            </span>
            <span>
              {row.category} ·{" "}
              {row.level ? levels[row.level] + (row.inferredLevel ? "（推断）" : "") : "级别未标注"}
            </span>
            {!row.usable && <UiBadge tone="warning">{row.archived ? "已下架" : "历史版本待核"}</UiBadge>}
            {row.blanks > 0 && <UiBadge tone="neutral">累计漏答 {row.blanks} 次</UiBadge>}
            {row.invalid > 0 && <UiBadge tone="neutral">待核 {row.invalid} 次</UiBadge>}
            {row.firstWrong && <UiBadge tone="accent">首次做错</UiBadge>}
            {row.relapse && <UiBadge tone="warning">通过后又错</UiBadge>}
          </div>
          <h3 className="break-words font-black">{titleFor(row)}</h3>
          {!!row.topics.length && (
            <p className="text-xs text-steel">
              {row.inferredTopics ? "参考知识点" : "已标注知识点"} · {row.topics.join(" / ")}
            </p>
          )}
          {row.stem && (
            <p className="line-clamp-2 break-words text-sm text-ink-600">
              {row.stem.split("\n").slice(1).join(" ")}
            </p>
          )}
          <p className="break-words text-sm">
            范围内作答 {row.scopeCount} 次 · 错 {row.scopedErrors} 次　
            <span className="text-ink-600">
              累计错 {row.errors} 次 / {row.errorDays} 天 · {row.passed ? "曾通过" : "未通过"}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-600">
            <UiBadge tone={row.latest === "Accepted" ? "success" : "warning"}>
              最近{row.latest === "Accepted" && row.errors ? "已纠正" : outcome(row.latest)}
            </UiBadge>
            最近作答 {archiveTime(row.at)} · {sourceLabels[row.source]} ·{" "}
            {row.stage ? levels[row.stage] : "阶段未标注"}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold text-steel">
            <button
              aria-expanded={open}
              className="inline-flex items-center gap-1"
              onClick={() => expand(!open)}
            >
              {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              {open ? "收起轨迹" : "查看作答轨迹"}
            </button>
            {staff ? (
              <button onClick={related}>找同类题</button>
            ) : (
              row.usable && (
                <Link href={"/student/problems/" + row.problemId}>{row.item ? "重练整组" : "重练此题"}</Link>
              )
            )}
          </div>
        </div>
      </div>
      {open && <AttemptTimeline {...{ studentId, row, basePath, onNoteSaved }} />}
    </article>
  );
}
