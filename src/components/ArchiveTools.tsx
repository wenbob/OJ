"use client";

import { useEffect, useState } from "react";
import { learningLevels } from "@/lib/learningLabelTypes";

export function archiveUrl(action: string, studentId: number, filters: Record<string, string | number> = {}) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== "" && value !== undefined) q.set(key, String(value));
  q.set("action", action);
  q.set("studentId", String(studentId));
  return "/api/learning-archive?" + q;
}
export async function requestData<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (!response?.ok || !data) throw new Error(data?.error || "请求未完成，请检查网络后重试");
  return data;
}
export function useArchive<T>(url: string, { keepWhileReloading = false } = {}) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{ url: string; retry: number; data?: T; error?: string }>();
  // Returning to the same URL after hiding a panel must not expose a previous selection.
  if (state && state.url !== url) setState(undefined);
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    requestData<T>(url, { signal: ctrl.signal })
      .then((data) => {
        if (!ctrl.signal.aborted) setState({ url, retry, data });
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setState({ url, retry, error: err.message });
      });
    return () => ctrl.abort();
  }, [url, retry]);
  const ready = state?.url === url && state.retry === retry;
  const reload = () => setRetry((r) => r + 1);
  const status = !url ? null : !ready ? (
    <div role="status" className="grid min-w-0 gap-2 py-3 text-sm text-ink-600">
      <span>正在查询…</span>
      <div aria-hidden="true" className="grid gap-2 motion-safe:animate-pulse">
        <div className="h-3 w-3/4 rounded bg-steel/10" />
        <div className="h-3 w-1/2 rounded bg-steel/10" />
      </div>
    </div>
  ) : state.error ? (
    <div className="flex flex-wrap items-center gap-3 p-4 text-sm text-red-800" role="alert">
      {state.error}
      <button type="button" onClick={reload} className="btn btn-secondary">
        重试
      </button>
    </div>
  ) : null;
  const reloading = keepWhileReloading && state?.url === url && state.retry !== retry;
  return { data: ready || reloading ? state?.data : undefined, status, reload, loading: !!url && !ready };
}
export function Pager({ page, pages, change }: { page: number; pages: number; change: (n: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 py-3 text-sm font-bold">
      <button className="btn btn-secondary" disabled={page <= 1} onClick={() => change(page - 1)}>
        上一页
      </button>
      <span>
        {page} / {pages}
      </span>
      <button className="btn btn-secondary" disabled={page >= pages} onClick={() => change(page + 1)}>
        下一页
      </button>
    </div>
  );
}
export const levels = Object.fromEntries([
  ["0", "未标注"],
  ...learningLevels.map((name, index) => [String(index + 1), name]),
]);
export function Choice({
  label,
  options,
  value,
  onChange,
  all = "全部",
}: {
  label: string;
  options: Record<string, string>;
  value?: string;
  onChange: (s: string) => void;
  all?: string;
}) {
  return (
    <label className="grid min-w-0 gap-1 text-xs font-bold text-ink-600">
      {label}
      <select
        className="field w-full min-w-0 text-sm"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        {all && <option value="">{all}</option>}
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}
