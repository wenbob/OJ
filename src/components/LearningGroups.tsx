"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { archiveUrl, Choice, levels, useArchive } from "./ArchiveTools";
import { kindLabels, localDay } from "@/lib/archiveShared";
import type { commonGroups } from "@/lib/learningArchive";

export type GroupSelection = {
  expanded: boolean;
  level: string;
  stage: string;
  kind: string;
  topic: string | null;
  chosen: number[];
};

export function LearningGroups({ basePath, period, filters, change, scrollY, remember }: {
  basePath: string;
  period: string;
  filters: GroupSelection;
  change: (next: GroupSelection) => void;
  scrollY?: number;
  remember: () => void;
}) {
  const { expanded, level, stage, kind, topic, chosen } = filters;
  const [today] = useState(() => Date.now());
  const range = period === "all" ? "" : localDay(today - (period === "7d" ? 6 : 29) * 86400000);
  const { data, status, loading } = useArchive<Awaited<ReturnType<typeof commonGroups>>>(
    expanded ? archiveUrl("groups", 0, { level, stage, kind, from: range }) : "",
  );
  const topics = [...new Set(data?.map((x) => x.topic))];
  const selected = topic !== null && topics.includes(topic) ? topic : topics[0];
  const students = data?.filter((s) => s.topic === selected) ?? [];
  const ids = topic === selected ? chosen.filter((id) => students.some((s) => s.id === id)) : [];
  const [restored, markRestored] = useState(false);
  useEffect(() => {
    // Wait for the group above the directory to reach its final height.
    if (restored || loading || !scrollY) return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top: scrollY, behavior: "instant" });
      markRestored(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, restored, scrollY]);
  const group = {
    window: period,
    groupTopics: JSON.stringify([selected]),
    issue: "ever",
    kind,
    stage,
    level,
    from: range,
  };
  const q = new URLSearchParams({ ...group, view: "training", students: ids.join(",") });
  function reset(patch: Partial<GroupSelection>) {
    change({ ...filters, ...patch, topic: null, chosen: [] });
  }
  function select(chosen: number[]) {
    change({ ...filters, topic: selected, chosen });
  }
  return (
    <section className="surface min-w-0 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black">共性错题分组</h2>
          <p className="mt-1 text-xs leading-5 text-ink-600">
            按知识点或分类，找出至少两名学生都做错过的内容。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {basePath === "/admin" && (
            <Link className="btn btn-secondary" href="/admin/problem-labels">
              题目级别与知识点
            </Link>
          )}
          <button className="btn btn-primary" aria-expanded={expanded} onClick={() => change({ ...filters, expanded: !expanded })}>
            {expanded ? "收起分组" : "按薄弱点选学生"}
          </button>
        </div>
      </div>
      {expanded && (
        <div className="mt-4 grid min-w-0 gap-3">
          <div className="grid min-w-0 gap-2 sm:grid-cols-3">
            <Choice
              label="题型"
              options={kindLabels}
              value={kind}
              onChange={(kind) => reset({ kind })}
            />
            <Choice
              label="题目级别"
              options={levels}
              value={level}
              onChange={(level) => reset({ level })}
            />
            <Choice
              label="做题时的阶段"
              options={levels}
              value={stage}
              onChange={(stage) => reset({ stage })}
            />
          </div>
          {status}
          {data &&
            (!students.length ? (
              <p className="text-sm">当前范围内暂无共同错题方向。</p>
            ) : (
              <>
                <Choice
                  label="知识点或分类（最多 50 组，按涉及人数选取）"
                  options={Object.fromEntries(topics.map((t) => [t, t || "未分类"]))}
                  value={selected}
                  all=""
                  onChange={(topic) => change({ ...filters, topic, chosen: [] })}
                />
                <div className="flex max-h-72 flex-wrap gap-2 overflow-y-auto">
                  {students.map((s) => (
                    <div
                      key={s.id}
                      className="flex max-w-full items-center gap-2 bg-steel/5 px-3 py-2 text-sm"
                    >
                      <label className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={ids.includes(s.id)}
                          disabled={ids.length >= 100 && !ids.includes(s.id)}
                          onChange={(e) =>
                            select(e.target.checked ? [...ids, s.id] : ids.filter((id) => id !== s.id))
                          }
                        />
                        <span className="break-all">
                          {s.username} · {s.count} 道曾错
                        </span>
                      </label>
                      <Link
                        className="shrink-0 font-bold text-steel"
                        onNavigate={remember}
                        href={
                          basePath +
                          "/learning/" +
                          s.id +
                          "?" +
                          new URLSearchParams({ ...group, view: "archive" })
                        }
                      >
                        档案
                      </Link>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <button
                    className="btn btn-secondary"
                    onClick={() => select(ids.length ? [] : students.slice(0, 100).map((s) => s.id))}
                  >
                    {ids.length ? "取消选择" : "选择本组（最多 100 人）"}
                  </button>
                  {!!ids.length && (
                    <Link className="btn btn-primary" onNavigate={remember} href={basePath + "/learning/" + ids[0] + "?" + q}>
                      为 {ids.length} 人组题
                    </Link>
                  )}
                  <span>以首位学生的档案开始组题，下发前请核对每人的题单。</span>
                </div>
              </>
            ))}
        </div>
      )}
    </section>
  );
}
