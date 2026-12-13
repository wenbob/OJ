"use client";
import Link from "next/link";
import { useState } from "react";
import { archiveUrl, Choice, levels, useArchive } from "./ArchiveTools";
import { kindLabels, localDay } from "@/lib/archiveShared";
import type { commonGroups } from "@/lib/learningArchive";

export function LearningGroups({ basePath, period }: { basePath: string; period: string }) {
  const [expanded, open] = useState(false);
  const [level, setLevel] = useState(""),
    [stage, setStage] = useState(""),
    [kind, setKind] = useState("");
  const [topic, setTopic] = useState(""),
    [chosen, select] = useState<number[]>([]);
  const [today] = useState(() => Date.now());
  const range = period === "all" ? "" : localDay(today - (period === "7d" ? 6 : 29) * 86400000);
  const { data, status } = useArchive<Awaited<ReturnType<typeof commonGroups>>>(
    expanded ? archiveUrl("groups", 0, { level, stage, kind, from: range }) : "",
  );
  const topics = [...new Set(data?.map((x) => x.topic))];
  const selected = topics.includes(topic) ? topic : topics[0];
  const students = data?.filter((s) => s.topic === selected) ?? [];
  const ids = chosen.filter((id) => students.some((s) => s.id === id));
  const q = new URLSearchParams({
    view: "training",
    topic: selected,
    students: ids.join(","),
    kind,
    stage,
    level,
    from: range,
  });
  function reset() {
    select([]);
    setTopic("");
  }
  return (
    <section className="surface mt-5 min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black">共性错题分组</h2>
          <p className="mt-1 text-xs leading-5 text-ink-600">
            查找同一知识点或分类下至少两名学生做错的题，可一起安排练习。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {basePath === "/admin" && (
            <Link className="btn btn-secondary" href="/admin/problem-labels">
              题目级别与知识点
            </Link>
          )}
          <button className="btn btn-primary" aria-expanded={expanded} onClick={() => open(!expanded)}>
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
              onChange={(s) => {
                setKind(s);
                reset();
              }}
            />
            <Choice
              label="题目级别"
              options={levels}
              value={level}
              onChange={(s) => {
                setLevel(s);
                reset();
              }}
            />
            <Choice
              label="做题时的阶段"
              options={levels}
              value={stage}
              onChange={(s) => {
                setStage(s);
                reset();
              }}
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
                  onChange={(s) => {
                    setTopic(s);
                    select([]);
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  {students.map((s) => (
                    <label
                      key={s.id}
                      className="flex max-w-full items-center gap-2 bg-steel/5 px-3 py-2 text-sm"
                    >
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
                      <Link
                        className="font-bold text-steel"
                        href={
                          basePath +
                          "/learning/" +
                          s.id +
                          "?" +
                          new URLSearchParams({
                            view: "archive",
                            issue: "ever",
                            topic: selected,
                            level,
                            stage,
                            kind,
                            from: range,
                          })
                        }
                      >
                        档案
                      </Link>
                    </label>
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
                    <Link className="btn btn-primary" href={basePath + "/learning/" + ids[0] + "?" + q}>
                      为 {ids.length} 人组题
                    </Link>
                  )}
                  <span>以首位所选学生的档案为参考，发布前可核对接收人。</span>
                </div>
              </>
            ))}
        </div>
      )}
    </section>
  );
}
