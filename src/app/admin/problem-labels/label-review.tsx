"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { UiBadge } from "@/components/UiBadge";
import { learningLevels, type LabelReviewRow } from "@/lib/learningLabelTypes";

const kind = { programming: "编程", choice: "选择", judge: "判断", objective: "整组" };
const rowKey = (row: LabelReviewRow) => [row.problemId, row.itemNumber, row.revision, row.fingerprint].join("-");
type Draft = { level: number | null; text: string; selected: boolean };

function initial(row: LabelReviewRow): Draft {
  return { level: row.level, text: row.topics.join("，"), selected: false };
}

export function LabelReview({ rows }: { rows: LabelReviewRow[] }) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  const [invalidId, setInvalidId] = useState("");
  const [notice, setNotice] = useState("");
  const busy = saving || refreshing;

  function get(row: LabelReviewRow) {
    return drafts[rowKey(row)] ?? initial(row);
  }

  function update(row: LabelReviewRow, change: Partial<Draft>) {
    setDrafts((prev) => {
      const key = rowKey(row);
      return { ...prev, [key]: { ...(prev[key] ?? initial(row)), selected: true, ...change } };
    });
    setNotice("");
    setError("");
    setInvalidId("");
  }

  const selected = rows.filter((row) => get(row).selected);
  const selectAll = selected.length !== rows.length;

  async function submit() {
    if (!selected.length || busy) return;
    setNotice("");
    setError("");
    setInvalidId("");
    const labels = selected.map((row) => ({
      problemId: row.problemId, itemNumber: row.itemNumber, revision: row.revision,
      fingerprint: row.fingerprint, level: get(row).level,
      topics: get(row).text.split(/[,，、;；]/).map((topic) => topic.trim()).filter(Boolean),
    }));
    const invalid = labels.find((item) => (!item.level && !item.topics.length)
      || item.topics.length > 8 || item.topics.some((topic) => topic.length > 24));
    if (invalid) {
      const id = "label-" + invalid.problemId + "-" + invalid.itemNumber;
      setInvalidId(id);
      const field = document.getElementById(id);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center" });
      setError(`请检查 #${invalid.problemId}${invalid.itemNumber ? " 第 " + invalid.itemNumber + " 小题" : ""}。至少填写级别或知识点，知识点最多 8 个，每个不超过 24 字。`);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/admin/problem-labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ labels }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "保存失败，请检查后重试。");
        return;
      }
      if (!Number.isSafeInteger(result.saved) || result.saved !== labels.length) throw new Error();
      setNotice(`已保存 ${result.saved} 项。`);
      setDrafts((prev) => {
        const remaining = { ...prev };
        for (const row of selected) delete remaining[rowKey(row)];
        return remaining;
      });
      startRefresh(() => router.refresh());
    } catch {
      setError("网络异常，请刷新核对审核状态。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="sticky top-0 z-10 border-b border-ink-950/10 bg-[#fffdf7] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={!!rows.length && !selectAll}
              ref={(el) => { if (el) el.indeterminate = selected.length > 0 && selectAll; }} disabled={busy}
              onChange={() => rows.forEach((row) => update(row, { selected: selectAll }))} />
            全选本页
          </label>
          <span className="text-xs text-ink-600">修改时自动勾选，请在翻页或筛选前保存。</span>
          <button type="button" aria-busy={busy} className="btn btn-primary" onClick={submit} disabled={busy || !selected.length}>
            <Check size={16} aria-hidden />{busy ? "保存中…" : `审核并保存（${selected.length}）`}
          </button>
        </div>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-rose-700">{error}</p>}
        {notice && <p role="status" className="mt-2 text-sm font-semibold text-steel">{notice}</p>}
      </div>
      <div className="divide-y divide-ink-950/10">
        {rows.map((row) => {
          const draft = get(row);
          const id = "label-" + row.problemId + "-" + row.itemNumber;
          const label = `#${row.problemId}${row.itemNumber ? " 第 " + row.itemNumber + " 小题" : ""}`;
          const suggestions = [
            row.suggestedLevel && learningLevels[row.suggestedLevel - 1],
            ...row.suggestedTopics,
          ].filter(Boolean).join(" · ");
          return <article key={rowKey(row)} className={`grid min-w-0 gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)] ${draft.selected ? "bg-steel/5" : ""}`}>
            <div className="min-w-0">
              <label className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-bold">
                <input type="checkbox" className="size-4 accent-steel" checked={draft.selected} disabled={busy} aria-label={"选择 " + label}
                  onChange={(event) => update(row, { selected: event.target.checked })} />
                <span>{label}</span>
                <UiBadge tone={row.itemNumber ? "neutral" : "info"}>{row.kind === "objective" ? "整组设置" : kind[row.kind]}</UiBadge>
                <UiBadge tone={row.state === "reviewed" ? "success" : row.state === "stale" ? "warning" : "neutral"}>
                  {row.state === "reviewed" ? "已审核" : row.state === "stale" ? "题面有变，需重审" : "待审核"}
                </UiBadge>
              </label>
              <h2 className="mt-2 break-all text-sm font-bold text-ink-950">{row.title}</h2>
              <div className="mt-1 break-all text-xs text-ink-600">{row.category}</div>
              {row.preview && <details className="mt-2 text-xs text-ink-700">
                <summary className="cursor-pointer break-all font-medium">{row.preview.slice(0, 64)}{row.preview.length > 64 && "…"}</summary>
                <p className="mt-2 whitespace-pre-wrap break-all leading-5">{row.preview}{row.preview.length >= 600 && "…"}</p>
              </details>}
            </div>
            <div className="min-w-0">
              <fieldset className="grid min-w-0 gap-2 text-sm font-bold sm:grid-cols-[7.5rem_minmax(0,1fr)]" disabled={busy}>
                <label>级别
                  <select className="field mt-1" aria-label={label + " 级别"} value={draft.level ?? ""} onChange={(event) => update(row, { level: Number(event.target.value) || null })}>
                    <option value="">自动匹配</option>
                    {learningLevels.map((level, i) => <option key={level} value={i + 1}>{level}</option>)}
                  </select>
                </label>
                <label className="min-w-0">知识点
                  <input type="text" id={id} aria-invalid={invalidId === id} aria-describedby={invalidId === id ? id + "-hint" : undefined} aria-label={label + " 知识点"} className="field mt-1" placeholder="多个知识点用逗号分隔" maxLength={210}
                    value={draft.text} onChange={(event) => update(row, { text: event.target.value })} />
                </label>
              </fieldset>
              {invalidId === id && <p id={id + "-hint"} className="mt-2 text-sm font-bold text-rose-700">{error}</p>}
              <p className="mt-2 break-all text-xs leading-5 text-ink-600">{suggestions ? "建议 · " + suggestions : "没有足够依据，请手动标注。"}
                {suggestions && <button type="button" className="ml-2 font-bold text-steel underline" disabled={busy}
                  onClick={() => update(row, { level: row.suggestedLevel, text: row.suggestedTopics.join("，") })}>采用建议</button>}
              </p>
            </div>
          </article>;
        })}
      </div>
    </div>
  );
}

