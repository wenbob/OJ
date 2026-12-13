"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, RefreshCw } from "lucide-react";
import { useArchive } from "@/components/ArchiveTools";
import { FilterButton } from "@/components/FilterChip";
import { UiBadge } from "@/components/UiBadge";
import { archiveTime } from "@/lib/archiveShared";
import type { TrackingFilter, TrackingItem, TrackingPage, TrackingPeriod } from "@/lib/learningTracking";

type Props = { studentId: number; basePath: "/admin" | "/teacher" };
const filters = { all: "全部记录", assignment: "编程专项", exam: "正式考试" } as const;

function progress(row: TrackingItem, measuredAt: number) {
  if (row.kind === "assignment") {
    if (row.status === "archived") return "已归档";
    if (row.total && row.completed === row.total) return "已完成";
    if (row.dueAt && row.dueAt <= measuredAt) return "已逾期";
    return "进行中";
  }
  if (row.status === "draft") return "草稿，未发布";
  if (!row.recordStatus) return row.status === "ended" ? "未参加" : "尚未开考";
  if (row.recordStatus === "submitted") return "已交卷";
  if (row.recordStatus === "expired") return "已到时";
  if (row.status === "ended" || (row.dueAt && row.dueAt <= measuredAt)) return "等待结算";
  return "考试中";
}

function rate(period: TrackingPeriod) {
  return period.attempted ? 100 * period.firstPassed / period.attempted : null;
}

function Period({ title, period }: { title: string; period: TrackingPeriod }) {
  const percent = rate(period);
  return (
    <div className="min-w-0">
      <p className="text-xs font-bold text-ink-600">{title}</p>
      {percent === null ? <p className="mt-2 text-sm text-ink-600">暂无尝试</p> : (
        <>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-steel">
            <strong className="data-number text-xl">{Number(percent.toFixed(1))}%</strong>
            <span className="text-xs font-bold">{period.firstPassed}/{period.attempted} 题首次通过</span>
          </p>
          <p className="mt-1 text-xs leading-5 text-ink-600">
            曾通过 {period.passed}/{period.attempted} 题 · 提交 {period.submissions} 次
          </p>
        </>
      )}
    </div>
  );
}

function Comparison({ title, series, anchor }: {
  title: string;
  series: TrackingItem["same"];
  anchor: string;
}) {
  const before = rate(series.before);
  const after = rate(series.after);
  const change = before === null || after === null ? null : after - before;
  return (
    <section className="min-w-0 rounded-lg border border-ink-950/10 bg-white/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-ink-950">{title}</h4>
        {change === null ? (
          <UiBadge>数据不足</UiBadge>
        ) : (
          <UiBadge tone={change > 0 ? "success" : change < 0 ? "warning" : "neutral"}>
            {change === 0 ? "首次通过率持平" : Math.abs(change) < 0.1 ? "变化不足 0.1 个百分点" :
              `首次通过率 ${change > 0 ? "+" : ""}${Number(change.toFixed(1))} 个百分点`}
          </UiBadge>
        )}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Period title={anchor + "前"} period={series.before} />
        <Period title={anchor + "后"} period={series.after} />
      </div>
    </section>
  );
}

function TrackingCard({ row, measuredAt, studentId, basePath }: Props & { row: TrackingItem; measuredAt: number }) {
  const isExam = row.kind === "exam";
  const anchor = isExam ? "开考" : "下发";
  const state = progress(row, measuredAt);
  const review = `${basePath}/learning/${studentId}?view=training&retest=1&problems=${row.retestIds.join(",")}` +
    (row.categories.length === 1 ? `&topic=${encodeURIComponent(row.categories[0])}` : "");
  const action = !isExam ? `${basePath}/learning/${studentId}#assignment-history`
    : `${basePath}/exams/${row.id}/${row.status === "draft" ? "edit" : "records"}`;
  return (
    <article className="min-w-0 space-y-3 border-t border-ink-950/10 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <UiBadge tone={isExam ? "accent" : "info"}>
            {isExam ? (row.directed ? "指定考试" : "公开考试") : "编程专项"}
          </UiBadge>
          <h3 className="break-all font-black text-ink-950">{row.title}</h3>
          <UiBadge tone={state === "已完成" || state === "已交卷" ? "success" : state === "已逾期" ? "warning" : "neutral"}>
            {state}
          </UiBadge>
          {isExam && row.archivedAt !== null ? <UiBadge>已归档</UiBadge> : null}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
          {isExam ? (
            <span>
              {row.problemType === "objective" ? "选择判断" : "编程"} · {row.total} {row.problemType === "objective" ? "组" : "题"}
              {row.score !== null ? ` · ${row.score}/${row.maxScore ?? "—"} 分` : ""}
            </span>
          ) : <span>专项完成 {row.completed}/{row.total} 题</span>}
          <Link href={action} className="inline-flex items-center gap-1 text-steel hover:underline">
            {!isExam ? "任务记录" : row.status === "draft" ? "编辑草稿" : "考试记录"}
            <ArrowRight aria-hidden size={14} />
          </Link>
        </div>
      </div>
      <p className="break-words text-xs leading-5 text-ink-600">
        {isExam && row.anchor === null ? "建卷" : anchor} {archiveTime(row.anchor ?? row.createdAt)}
        {row.dueAt !== null ? ` · 截止 ${archiveTime(row.dueAt)}` : ""}
        {row.categories.length ? ` · ${row.categories.slice(0, 4).join("、")}${row.categories.length > 4 ? "等" : ""}` : ""}
      </p>
      {row.anchor === null || row.beforeStart === null || row.afterEnd === null ? (
        <p className="rounded-md bg-ink-950/5 p-3 text-sm text-ink-700">
          暂无该学生的开考记录，未计算前后变化。
        </p>
      ) : (
        <>
          <div className="grid min-w-0 gap-3 lg:grid-cols-2">
            <Comparison title="题单原题" anchor={anchor} series={row.same} />
            <Comparison title="同类新题" anchor={anchor} series={row.fresh} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs leading-5 text-ink-600">
              统计区间 {archiveTime(row.beforeStart)} 至 {archiveTime(row.afterEnd)}
              {row.problemType === "objective" ? " · 按整组统计，全对才算通过" : ""}
            </p>
            {row.retestIds.length ? (
              <Link className="btn btn-secondary text-sm" href={review}>
                安排复测 · {row.retestIds.length} 题
              </Link>
            ) : row.problemType === "programming" ? (
              <span className="text-xs text-ink-600">暂无可复测原题，已跳过未完成专项中的题和不可用题</span>
            ) : null}
          </div>
        </>
      )}
    </article>
  );
}

function TrackingList({ studentId, basePath }: Props) {
  const [kind, setKind] = useState<TrackingFilter>("all");
  const [page, setPage] = useState(1);
  const { data, status, reload } = useArchive<TrackingPage>(
    `/api/admin/learning/tracking?studentId=${studentId}&kind=${kind}&page=${page}`,
  );

  function show(nextKind: TrackingFilter, nextPage: number) {
    setKind(nextKind);
    setPage(nextPage);
  }

  return (
    <section aria-label="专项与考试跟踪" className="surface my-5 min-w-0">
      <div className="space-y-3 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black">专项与考试跟踪</h2>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(filters) as TrackingFilter[]).map((key) => (
              <FilterButton active={kind === key} key={key} onClick={() => show(key, 1)}>{filters[key]}</FilterButton>
            ))}
            <button className="btn btn-secondary" type="button" onClick={reload}>
              <RefreshCw aria-hidden size={14} /> 刷新
            </button>
          </div>
        </div>
        <p className="text-sm leading-6 text-ink-700">
          对比专项下发或学生开考前后各 30 天。首次通过率按该时段首次提交通过的题数除以该时段尝试题数计算。
        </p>
        <details className="text-xs leading-6 text-ink-600">
          <summary className="cursor-pointer font-bold text-steel">查看统计口径与复测规则</summary>
          <p>以北京时间为准，下发或开考当刻起计入后段，未满 30 天统计至当前。重复提交只计一道题，任一次通过计入曾通过。没有尝试时不计算通过率。</p>
          <p>同类新题须与题单题型和非空分类一致，且该学生在对应时段第一次尝试，排除题单原题。专项使用保存的分类，考试使用题库现分类。</p>
          <p>包括日常、专项和有权查看的考试提交。专项完成度仍只按该专项的通过记录计算。考前考后样本可能不同，尤其在题量少时，请结合实际作答判断。</p>
          <p>复测优先选取后段尚未通过的编程原题，最多 10 题。跳转后可以调整题单再下发。</p>
        </details>
      </div>
      {status}
      {data && (
        <>
          {data.rows.map((row) => (
            <TrackingCard key={row.kind + row.id} row={row} studentId={studentId} basePath={basePath} measuredAt={data.measuredAt} />
          ))}
          {!data.rows.length && <p className="border-t border-ink-950/10 p-5 text-sm text-ink-600">暂无符合条件的训练记录。</p>}
          {(page > 1 || data.hasMore) && (
            <nav aria-label="训练记录分页" className="flex flex-wrap items-center justify-center gap-3 border-t border-ink-950/10 p-4 text-sm">
              <button className="btn btn-secondary" type="button" disabled={page === 1} onClick={() => show(kind, page - 1)}>上一页</button>
              <span>第 {page} 页</span>
              <button className="btn btn-secondary" type="button" disabled={!data.hasMore} onClick={() => show(kind, page + 1)}>下一页</button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

export function LearningTracking(props: Props) {
  return <TrackingList key={props.basePath + props.studentId} {...props} />;
}
