"use client";

import { useEffect, useState } from "react";
import { Eye, RotateCw, Send, X } from "lucide-react";
import { SearchStudents } from "@/app/admin/exams/exam-audience-picker";
import { FilterButton } from "@/components/FilterChip";
import { PageHeading } from "@/components/PageHeading";
import { ProblemRichText } from "@/components/ProblemRichText";
import { UiBadge } from "@/components/UiBadge";
import {
  practiceDate, practiceLabels,
  type PracticeDraft, type PracticeInfo, type PracticeMode, type PracticePreview, type PracticeProgress,
  type PracticeReport, type IndividualPracticeDraft, type PracticeStudent,
} from "@/lib/objectivePracticeShared";

import { pickKey, type Pick } from "@/lib/archiveShared";
import { IndividualOption, trainingHeaders, useIndividualPreview, objectiveSource, type TrainingRules } from "./IndividualTraining";

const endpoint = "/api/admin/learning/objective-practice";
type Props = {
  studentId: number;
  username: string;
  items: Pick[];
  rules: TrainingRules;
  extra: PracticeStudent[];
  toggle: (student: PracticeStudent) => void;
  pending: boolean;
  setPending: (pending: boolean) => void;
  onPublished: (message: string) => void;
};
type PreviewState = {
  input: string; requestId: string; previews: PracticePreview[]; revision: string;
  payload: PracticeDraft | IndividualPracticeDraft;
};
type History = { page: number; totalPages: number; tasks: (PracticeInfo & PracticeProgress & { closed: boolean; paused: boolean })[] };

export function ObjectivePracticeBuilder({ rules, studentId, username, items, extra, toggle, pending, setPending, onPublished }: Props) {
  const [mode, setMode] = useState<PracticeMode>("review");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [saved, setSaved] = useState<PreviewState | null>(null);
  const [notice, setNotice] = useState<{ input: string; error: string } | null>(null);
  const draft: PracticeDraft = {
    studentId, studentIds: [studentId, ...extra.map(s => s.id)], title: title.trim() || practiceLabels[mode],
    note, mode, dueAt: dueAt ? dueAt + "+08:00" : null,
    items: items.map(objectiveSource),
  };
  const personal = useIndividualPreview();
  const separate = extra.length > 0 && personal.individual;
  const input = JSON.stringify([draft, separate ? rules : null]);
  if (saved && saved.input !== input) setSaved(null);
  if (notice && notice.input !== input) setNotice(null);
  const current = saved?.input === input ? saved : null;

  async function send() {
    if (pending) return;
    setPending(true);
    setNotice(null);
    try {
      let payload: PracticeDraft | IndividualPracticeDraft = current?.payload ?? draft;
      if (!current && separate) {
        const plans = await personal.generate(studentId, items, extra, rules).catch(error => {
          setNotice({ input, error: error.message });
          return null;
        });
        if (!plans) return;
        payload = {
          studentId, studentIds: draft.studentIds, title: draft.title, mode, note, dueAt: draft.dueAt,
          individual: plans.map(row => ({ studentId: row.studentId, items: row.items.map(objectiveSource) })),
        };
      }
      const response = await fetch(endpoint, {
        method: "POST", headers: trainingHeaders(rules),
        body: JSON.stringify(current
          ? { ...payload, requestId: current.requestId, revision: current.revision, action: "publish" }
          : { ...payload, action: "preview" }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) setSaved(null);
        setNotice({ input, error: result.error || "操作未完成，请重试" });
        return;
      }
      if (!current) {
        const previews: PracticePreview[] = separate ? result.previews : [result.preview];
        const revision = separate ? result.revision : result.preview?.revision;
        if (!revision || previews.length !== (separate ? draft.studentIds.length : 1)) throw new Error();
        setSaved({ input, previews, revision, payload, requestId: crypto.randomUUID() });
      } else if (separate ? result.ids?.length === draft.studentIds.length : result.id) {
        setSaved(null);
        const summary = separate ? "已分别下发 " + current.previews.length + " 份题单。" :
          "共 " + current.previews[0].items.length + " 道小题。";
        onPublished("已向 " + draft.studentIds.length + " 名学生下发《" + draft.title + "》，" + summary);
      } else throw new Error();
    } catch {
      setNotice({ input, error: "未收到服务器确认，请保持选题不变后重试。" });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="surface grid min-w-0 gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PageHeading as="h3" kind="review" size="section">客观题任务</PageHeading>
        <UiBadge tone={items.length > 100 ? "danger" : "info"}>已选 {items.length} / 100 小题</UiBadge>
      </div>
      <fieldset disabled={pending} className="grid min-w-0 gap-3 text-sm font-semibold text-ink-800">
        <div className="flex flex-wrap gap-2">
          <FilterButton active={mode === "review"} onClick={() => setMode("review")}>复习单</FilterButton>
          <FilterButton active={mode === "quiz"} onClick={() => setMode("quiz")}>小测</FilterButton>
        </div>
        <p className="text-xs leading-5 text-ink-600">
          {mode === "review" ? "允许反复订正，全部答对后完成。" : "只能提交一次，提交后完成，可查看逐题结果。"}
          仅用于课后复习，不计入正式考试成绩或天梯积分。
        </p>
        <label className="grid min-w-0 gap-1">任务标题
          <input className="field" maxLength={100} value={title} placeholder={practiceLabels[mode]} onChange={e => setTitle(e.target.value)} />
        </label>
        <label className="grid min-w-0 gap-1">截止时间（北京时间，可选）
          <input className="field min-w-0" type="datetime-local" value={dueAt} onChange={e => setDueAt(e.target.value)} />
        </label>
        <label className="grid min-w-0 gap-1">复习说明（可选）
          <textarea className="field" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)}
            placeholder="例如，先独立作答，再检查每个条件的取值范围。" />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <b className="break-all">接收人（{draft.studentIds.length}） · {username}</b>
          {extra.map(s => (
            <button className="arena-badge" type="button" key={s.id} onClick={() => toggle(s)} aria-label={`移除 ${s.username}`}>
              {s.username}<X size={14} />
            </button>
          ))}
          <button className="text-sm font-bold text-steel underline underline-offset-4" type="button" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>{expanded ? "收起学生名单" : "添加其他学生"}</button>
        </div>
        <p className="text-xs leading-5 text-ink-600">本页共用接收名单。在任一处调整后，所有任务和考试都需重新预览。</p>
        {expanded && <SearchStudents selected={extra} toggle={toggle} excludeId={studentId} />}
      </fieldset>
      {extra.length > 0 && <IndividualOption active={separate} setActive={personal.setIndividual}
        count={items.length} locked={items.filter(p => rules.locks.includes(pickKey(p))).length} />}
      {personal.progress && <p role="status" className="text-sm text-steel">{personal.progress}</p>}
      {current && (
        <div className="grid min-w-0 gap-3 border-t border-ink-950/10 pt-4">
          <h4 className="break-words text-base font-black">预览 · {draft.title}</h4>
          <div className="grid max-h-96 min-w-0 gap-2 overflow-y-auto border-y border-ink-950/10">
            {current.previews.map(preview => (
              <details key={preview.students[0].id} open={!separate} className="min-w-0 py-2">
                <summary className="cursor-pointer break-all text-sm font-semibold">
                  接收人（{preview.students.length}） {preview.students.map(s => s.username).join("、")}
                  <span className="block text-xs font-bold text-ink-600">
                    共 {preview.items.length} 题 · {preview.totalScore} 分
                    {preview.duplicateCount > 0 && (" · 原选 " + items.length + " 道，已去除 " + preview.duplicateCount + " 道内容相同的小题")}
                  </span>
                </summary>
                <div className="divide-y divide-ink-950/10">
                  {preview.items.map((item, i) => <PreviewItem item={item} index={i} key={i} />)}
                </div>
              </details>
            ))}
          </div>
          <button className="justify-self-start text-sm text-steel" disabled={pending} onClick={() => setSaved(null)}>取消任务预览</button>
        </div>
      )}
      {notice?.error && <p className="form-error text-sm text-rose-700" role="alert">{notice.error}</p>}
      <button type="button" onClick={send} disabled={!items.length || items.length > (separate ? 10 : 100) || pending || draft.studentIds.length > 100} className="btn btn-primary">
        {current ? <Send size={15} /> : <Eye size={15} />}
        {pending ? "处理中…" : current ? `确认下发给 ${draft.studentIds.length} 名学生` : "预览客观题任务"}
      </button>
    </section>
  );
}

function PreviewItem({ item, index }: { item: PracticePreview["items"][number]; index: number }) {
  return (
    <article className="grid min-w-0 gap-2 py-3 pr-2 text-sm [overflow-wrap:anywhere]">
      <p className="text-xs font-semibold text-steel">
        第 {index + 1} 题 · {item.problemTitle} 原第 {item.itemNumber} 题 · {item.score} 分
      </p>
      <ProblemRichText className="min-w-0 font-semibold" codeClassName="text-xs" value={item.stem} />
      {item.options.map(o => (
        <div key={o.label} className="grid grid-cols-[1.25rem_minmax(0,1fr)]">
          <b>{o.label}</b>
          <ProblemRichText className="min-w-0" codeClassName="text-xs" value={o.text} />
        </div>
      ))}
    </article>
  );
}

function usePracticeData<T>(url: string) {
  const [revision, setRevision] = useState(0);
  const key = url + "&refresh=" + revision;
  const [response, setResponse] = useState<{ key: string; data?: T; error?: string } | null>(null);
  useEffect(() => {
    const c = new AbortController();
    async function load() {
      try {
        const res = await fetch(key, { cache: "no-store", signal: c.signal });
        const data = await res.json();
        if (!c.signal.aborted) setResponse(res.ok ? { key, data } : { key, error: data.error ?? "加载失败" });
      } catch {
        if (!c.signal.aborted) setResponse({ key, error: "网络异常，加载失败" });
      }
    }
    void load();
    return () => c.abort();
  }, [key]);
  return { ...(key === response?.key ? response : {}), retry: () => setRevision(n => n + 1) };
}

export function ObjectivePracticeHistory({ studentId }: { studentId: number }) {
  return <TaskHistory studentId={studentId} key={studentId} />;
}

function TaskHistory({ studentId }: { studentId: number }) {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const { data, error, retry } = usePracticeData<History>(`${endpoint}?studentId=${studentId}&page=${page}`);
  return (
    <section className="surface min-w-0 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <PageHeading as="h3" kind="assignment" size="section">客观题任务记录</PageHeading>
        <button className="btn btn-secondary" type="button" onClick={retry}><RotateCw size={14} />刷新进度</button>
      </div>
      {!data && <p className="text-sm text-ink-600" role="status">{error ?? "正在读取任务…"}</p>}
      {data && !data.tasks.length && <p className="text-sm text-ink-600">暂无可查看的客观题任务。</p>}
      {data?.tasks.map(t => (
        <div className="grid min-w-0 gap-3 border-t border-ink-950/10 py-4" key={t.id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h4 className="break-words font-bold">{t.title}</h4>
              <p className="mt-1 text-xs font-semibold leading-5 text-ink-600">
                {practiceLabels[t.mode]} · {practiceDate(t.createdAt)} 下发 · {t.dueAt ? practiceDate(t.dueAt) + " 截止" : "无截止时间"}
              </p>
            </div>
            <UiBadge tone={t.completedAt ? "success" : t.closed || t.paused ? "neutral" : "accent"}>
              {t.completedAt ? "已完成" : t.closed ? "已截止" : t.paused ? "已暂停" : t.attemptCount ? "待订正" : "待作答"}
            </UiBadge>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{t.attemptCount ? `提交 ${t.attemptCount} 次 · 最近答对 ${t.correctCount}/${t.itemCount} · ${t.score}/${t.totalScore} 分` : `共 ${t.itemCount} 题`}</span>
            <button className="text-sm font-bold text-steel underline underline-offset-4" type="button" aria-expanded={open === t.id}
              onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? "收起" : "查看进度与错题"}</button>
          </div>
          {open === t.id && <Report id={t.id} studentId={studentId} />}
        </div>
      ))}
      {data && data.totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button className="btn btn-secondary" type="button" disabled={data.page === 1} onClick={() => setPage(data.page - 1)}>上一页</button>
          {data.page} / {data.totalPages}
          <button className="btn btn-secondary" type="button" disabled={data.page >= data.totalPages} onClick={() => setPage(data.page + 1)}>下一页</button>
        </div>
      )}
    </section>
  );
}

function Report({ id, studentId }: { id: number; studentId: number }) {
  const { data, error, retry } = usePracticeData<PracticeReport>(`${endpoint}?id=${id}`);
  const [selected, setSelected] = useState(studentId);
  if (!data) return error ? <button type="button" onClick={retry}>{error}，重试</button> : <p role="status">正在读取进度…</p>;
  const current = data.students.find(s => s.id === selected);
  return (
    <div className="grid min-w-0 gap-3 bg-ink-950/[0.03] p-3 text-sm">
      <b>全组完成 {data.students.filter(s => s.completedAt).length} / {data.students.length} 人</b>
      <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto">
        {data.students.map(s => (
          <FilterButton key={s.id} active={selected === s.id} onClick={() => setSelected(s.id)}>
            {s.username} · {s.attemptCount ? `${s.correctCount}/${data.itemCount} 题正确` : "未作答"}
          </FilterButton>
        ))}
      </div>
      {current?.latest && (
        <>
          <p>{current.username} · {practiceDate(current.latest.createdAt)} · 第 {current.attemptCount} 次提交 · {current.score}/{data.totalScore} 分</p>
          {current.correctCount === data.itemCount && <p className="font-bold text-emerald-700">本次全部答对。</p>}
          {data.items.map((item, i) => current.latest?.correct[i] ? null : (
            <details key={i}>
              <summary className="cursor-pointer font-semibold text-clay">第 {i + 1} 题 · 学生选择 {current.latest?.answers[i]} · 查看题面</summary>
              <PreviewItem item={item} index={i} />
            </details>
          ))}
        </>
      )}
    </div>
  );
}
