"use client";

import { useEffect, useState } from "react";
import { UiBadge } from "@/components/UiBadge";
import { EXAM_AUDIENCE_LIMIT } from "@/lib/examAudience";

type Student = { id: number; username: string };
export type ExamRoster = { restricted: boolean; revision: number; students: Student[] };
type QueryResult = { url: string; students: Student[]; hasMore: boolean; error?: string };

export function SearchStudents({ selected, toggle, excludeId }: {
  selected: Student[];
  toggle: (student: Student) => void;
  excludeId?: number;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<QueryResult | null>(null);
  const url = `/api/admin/exams/candidates?page=${page}&q=${encodeURIComponent(query.trim())}${excludeId ? `&excludeId=${excludeId}` : ""}`;
  const ready = result?.url === url;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.students)) throw new Error();
        if (!controller.signal.aborted) setResult({ url, students: data.students, hasMore: data.hasMore });
      } catch {
        if (!controller.signal.aborted) {
          setResult({ url, students: [], hasMore: false, error: "暂时无法读取学生名单" });
        }
      }
    }, 200);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [url, retry]);

  const selectedIds = new Set(selected.map((student) => student.id));
  if (excludeId) selectedIds.add(excludeId);
  return (
    <div className="grid min-w-0 gap-3">
      <input
        aria-label="搜索学生用户名"
        className="field"
        maxLength={100}
        onChange={(event) => { setQuery(event.target.value); setPage(1); }}
        placeholder="搜索学生用户名，可跨页选择"
        type="search"
        value={query}
      />
      {!ready ? <p role="status">正在加载学生名单…</p> : result.error ? (
        <div className="flex items-center gap-3" role="alert">
          {result.error}
          <button className="btn btn-secondary" type="button" onClick={() => {
            setResult(null);
            setRetry((value) => value + 1);
          }}>重试</button>
        </div>
      ) : result.students.length === 0 ? <p role="status">没有找到学生</p> : (
        <div className="grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-4">
          {result.students.map((student) => (
            <label
              className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-2 hover:bg-ink-950/5"
              key={student.id}
            >
              <input
                checked={selectedIds.has(student.id)}
                disabled={selectedIds.size >= EXAM_AUDIENCE_LIMIT && !selectedIds.has(student.id)}
                onChange={() => toggle(student)}
                type="checkbox"
              />
              <span className="break-all">{student.username}</span>
            </label>
          ))}
        </div>
      )}
      {page > 1 || (ready && result.hasMore) ? (
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-secondary" type="button" disabled={page === 1}
            onClick={() => setPage(page - 1)}>上一页</button>
          <span>第 {page} 页</span>
          <button className="btn btn-secondary" type="button" disabled={!ready || !result.hasMore}
            onClick={() => setPage(page + 1)}>下一页</button>
        </div>
      ) : null}
    </div>
  );
}

export function ExamAudiencePicker({ value, onChange, locked, pending }: {
  value: ExamRoster;
  onChange: (next: ExamRoster) => void;
  locked: boolean;
  pending: boolean;
}) {
  function toggle(student: Student) {
    const students = value.students.some((item) => item.id === student.id)
      ? value.students.filter((item) => item.id !== student.id)
      : [...value.students, student];
    onChange({ ...value, students });
  }
  return (
    <fieldset className="min-w-0 rounded-lg border border-ink-950/15 px-4 pb-4 pt-2 text-sm font-semibold text-ink-800"
      disabled={pending || locked}>
      <legend className="px-1 font-bold">考试范围</legend>
      <div className="flex flex-wrap items-center gap-5">
        {[false, true].map((restricted) => (
          <label className="inline-flex items-center gap-2" key={String(restricted)}>
            <input
              checked={value.restricted === restricted}
              name="exam-audience"
              onChange={() => onChange({ ...value, restricted })}
              type="radio"
            />
            {restricted ? "指定学生" : "全部学生"}
          </label>
        ))}
      </div>
      {value.restricted ? (
        <div className="mt-3 grid min-w-0 gap-3">
          <p className="text-xs text-ink-600" aria-live="polite">
            仅名单内的学生可以查看并参加考试。已选 {value.students.length} 人
            {locked ? "" : `，最多 ${EXAM_AUDIENCE_LIMIT} 人`}
          </p>
          {value.students.length ? (
            <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto">
              {value.students.map((student) => locked ? (
                <UiBadge key={student.id}>{student.username}</UiBadge>
              ) : (
                <button
                  aria-label={`移除 ${student.username}`}
                  className="max-w-full break-all rounded-md border border-ink-950/15 px-3 py-1 hover:bg-ink-950/5"
                  key={student.id} type="button" onClick={() => toggle(student)}
                >{student.username} ×</button>
              ))}
            </div>
          ) : <p className="text-rose-700">{locked ? "名单内已无有效学生" : "请至少选择一名学生"}</p>}
          {!locked ? <SearchStudents selected={value.students} toggle={toggle} /> : null}
        </div>
      ) : (
        <p className="mt-2 text-xs text-ink-600">发布后，所有学生均可参加这场考试。</p>
      )}
    </fieldset>
  );
}
