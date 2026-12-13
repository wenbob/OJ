"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronDown, Plus } from "lucide-react";
import { UiBadge } from "@/components/UiBadge";
import { learningLevels, type LearningStage, type LearningStageData } from "@/lib/learningLabelTypes";

const endpoint = "/api/admin/learning/stages";
type Props = { studentId: number; onChange?: () => void };
type StageDraft = Pick<LearningStage, "level" | "startDate" | "endDate"> & Partial<Pick<LearningStage, "id" | "revision">>;

export function LearningStages(props: Props) {
  return <StageTimeline key={props.studentId} {...props} />;
}

function StageTimeline({ studentId, onChange }: Props) {
  const router = useRouter();
  const [data, setData] = useState<LearningStageData | null>(null);
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState<StageDraft | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint + "?studentId=" + studentId, { signal: controller.signal, cache: "no-store" });
        const result = await response.json();
        if (!controller.signal.aborted) {
          if (!response.ok) setError(result.error || "加载阶段失败。");
          else setData(result);
        }
      } catch {
        if (!controller.signal.aborted) setError("加载阶段失败，请重试。");
      }
    }
    void load();
    return () => controller.abort();
  }, [studentId, reload]);

  function edit(stage: StageDraft | null) {
    setDeleting(false);
    setError("");
    setNotice("");
    setDraft(stage);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: deleting ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId, id: draft.id, revision: draft.revision, level: draft.level,
          startDate: draft.startDate, endDate: draft.endDate || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "未能保存学习阶段。");
        return;
      }
      setNotice(deleting ? "已移除阶段，历史作答已保留。" : "已保存学习阶段。");
      setDraft(null);
      setData(null);
      setReload((n) => n + 1);
      if (onChange) onChange();
      else router.refresh();
    } catch {
      setError("请求未完成，请刷新核对后再试。");
    } finally {
      setSaving(false);
    }
  }

  const current = data?.stages.find((s) => s.startDate <= data.today && (!s.endDate || s.endDate >= data.today));
  return (
    <section aria-label="学习阶段" className="surface my-4 min-w-0">
      <button
        className="flex w-full flex-wrap items-center gap-2 p-4 text-left text-sm font-bold"
        type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      >
        <CalendarDays className="text-steel" size={18} aria-hidden />
        学习阶段
        {data ? <>
          <UiBadge tone={current ? "info" : "neutral"}>{current ? "当前" + learningLevels[current.level - 1] : "当前未标注"}</UiBadge>
          {!!data.unmarkedDays && <span className="text-xs text-ink-600">{data.unmarkedDays} 个练习日未标注</span>}
        </> : <span className="text-xs text-ink-600">{error || "加载中…"}</span>}
        <span className="ml-auto flex items-center gap-1 text-steel">
          {expanded ? "收起" : "阶段记录"}
          <ChevronDown size={16} className={expanded ? "rotate-180" : ""} aria-hidden />
        </span>
      </button>
      {expanded && <div className="space-y-4 border-t border-ink-950/10 p-4">
        <p className="text-xs leading-5 text-ink-600">按北京时间标注实际学习阶段，含起止当天。学生晋级时先填写上一阶段结束日。确认前的建议不会改变学情筛选。</p>
        {notice && <p role="status" className="text-sm text-steel">{notice}</p>}
        {error && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-rose-700">
          {error}
          <button className="btn btn-secondary" type="button" onClick={() => { edit(null); setReload((n) => n + 1); }}>刷新阶段</button>
        </div>}
        {data && (draft ? (
          <form onSubmit={save} className="space-y-3">
            <fieldset disabled={saving || deleting} className="grid min-w-0 gap-3 text-sm font-bold sm:grid-cols-3">
              <label className="min-w-0">学习级别
                <select className="field mt-1" value={draft.level} onChange={(e) => setDraft({ ...draft, level: Number(e.target.value) })}>
                  {learningLevels.map((level, i) => <option key={level} value={i + 1}>{level}</option>)}
                </select>
              </label>
              <label className="min-w-0">开始日
                <input className="field mt-1" required type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} />
              </label>
              <label className="min-w-0">结束日（留空持续有效）
                <input className="field mt-1" type="date" min={draft.startDate} value={draft.endDate ?? ""} onChange={(e) => setDraft({ ...draft, endDate: e.target.value || null })} />
              </label>
            </fieldset>
            {deleting && <p className="text-sm text-rose-700">移除此阶段后，对应记录将显示为阶段未标注。作答记录会保留。</p>}
            <div className="flex flex-wrap gap-2">
              <button className={deleting ? "btn btn-danger" : "btn btn-primary"} disabled={saving} type="submit">{saving ? "处理中…" : deleting ? "确认移除" : "确认保存"}</button>
              <button className="btn btn-secondary" type="button" disabled={saving} onClick={() => edit(null)}>取消</button>
              {!!draft.id && !deleting && <button className="btn btn-danger ml-auto" type="button" disabled={saving} onClick={() => setDeleting(true)}>移除阶段</button>}
            </div>
          </form>
        ) : <>
          <div className="divide-y divide-ink-950/10">
            {data.stages.map((s) => (
              <div key={s.id} className="flex min-w-0 flex-wrap items-center gap-2 py-2 text-sm">
                <UiBadge tone={s.id === current?.id ? "info" : "neutral"}>{learningLevels[s.level - 1]}</UiBadge>
                <span>{s.startDate} 至 {s.endDate ?? "未设结束日"}</span>
                <span className="min-w-0 break-all text-xs text-ink-600">{s.creator ?? "原账号已删除"}</span>
                {s.canEdit && <button type="button" className="btn btn-secondary ml-auto" onClick={() => edit(s)}>编辑</button>}
              </div>
            ))}
          </div>
          <button className="btn btn-secondary" type="button" onClick={() => edit({ level: 1, startDate: data.today, endDate: null })}><Plus size={15} aria-hidden />添加阶段</button>
          {data.suggestions.length > 0 && <div className="rounded-lg border border-steel/20 bg-steel/5 p-3">
            <h3 className="text-sm font-bold text-ink-950">可补标的历史阶段</h3>
            <p className="mt-1 text-xs leading-5 text-ink-600">按每天做过的不同题目估计，同一题当天只算一次。仅建议占比过半的级别，起止日可调整。</p>
            {data.suggestions.slice(0, showAll ? undefined : 3).map((s) => (
              <div key={s.startDate} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span>{s.startDate}{s.endDate === s.startDate ? "" : " 至 " + s.endDate}</span>
                <span className="font-semibold text-steel">{learningLevels[s.level - 1]} · {s.count}/{s.total} 题次</span>
                <button type="button" className="btn btn-secondary ml-auto" onClick={() => edit(s)}>核对建议</button>
              </div>
            ))}
            {data.suggestions.length > 3 && <button type="button" className="mt-3 text-sm font-bold text-steel" onClick={() => setShowAll(!showAll)}>{showAll ? "收起更多" : "查看全部建议"}</button>}
          </div>}
        </>)}
      </div>}
    </section>
  );
}

