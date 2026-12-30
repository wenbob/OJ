"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, LoaderCircle, RotateCcw } from "lucide-react";
import { UiBadge } from "@/components/UiBadge";
import { ProblemRichText } from "@/components/ProblemRichText";
import { ObjectiveAnswerCard, type ObjectiveAnswerCardHandle } from "@/components/ObjectiveAnswerCard";
import { analyzeObjectiveAnswers } from "@/lib/objectiveAnswerCard";
import { practiceDate, type PracticeAttempt, type PracticeDetail } from "@/lib/objectivePracticeShared";

function validDraft(task: PracticeDetail, key: string) {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (values && typeof values === "object" && "version" in values && values.version === 2
      && "text" in values && typeof values.text === "string") return values.text;
    // 第一版复习单草稿按题号保存数组，保留中间空行。
    if (Array.isArray(values) && values.length === task.items.length && values.every((value, i) =>
      value === "" || task.items[i].options.some(o => o.label === value))) return values.join("\n");
  } catch {
    // A disabled or full browser store must not prevent answering.
  }
  return null;
}

export function PracticeSheet({ task, studentId }: { task: PracticeDetail; studentId: number }) {
  const router = useRouter();
  const key = `oj:student:${studentId}:objective-practice:${task.id}:${task.attemptCount}`;
  const latest = task.attempts[0];
  const canEdit = !task.paused && !task.overdue && !task.completedAt;
  const [review, setReview] = useState<PracticeAttempt | null>(latest ?? null);
  const [value, setValue] = useState(latest?.answers.join("\n") ?? "");
  const [loaded, setLoaded] = useState(false);
  const card = useRef<ObjectiveAnswerCardHandle>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [localError, setLocalError] = useState(false);
  const [request, setRequest] = useState<{ id: string; payload: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const submitting = useRef(false);
  const inspect = useRef<HTMLButtonElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const rule = task.mode === "quiz" ? "小测仅一次" : "复习单可订正";

  useEffect(() => {
    if (confirm) inspect.current?.focus();
  }, [confirm]);

  function cancelConfirm() {
    setConfirm(false);
    submitButton.current?.focus();
  }

  useEffect(() => {
    if (!canEdit || loaded) return;
    const frame = window.requestAnimationFrame(() => {
      const saved = validDraft(task, key);
      if (saved !== null) {
        setValue(saved);
        setReview(null);
      }
      setLoaded(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [canEdit, loaded, key, task]);

  function edit(next: string) {
    if (pending || !canEdit || review || !loaded) return;
    setValue(next);
    setConfirm(false);
    setError("");
    try {
      localStorage.setItem(key, JSON.stringify({ version: 2, text: next }));
      setLocalError(false);
    } catch { setLocalError(true); }
  }

  function jump(index: number) {
    const target = document.getElementById("practice-item-" + index);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }

  async function submit() {
    if (submitting.current || pending || !canEdit || review || !loaded) return;
    const { answers, errors, missing } = analyzeObjectiveAnswers(value, task.items);
    if (errors.length || missing.length) {
      setError(errors.length ? "请修正批量输入中的错误行" : `第 ${missing[0]} 题还没有作答`);
      card.current?.locateIncomplete();
      return;
    }
    if (!confirm && task.mode === "quiz") {
      setConfirm(true);
      return;
    }
    submitting.current = true;
    setPending(true);
    setError("");
    try {
      const payload = JSON.stringify(answers);
      const requestId = request?.payload === payload ? request.id : crypto.randomUUID();
      setRequest({ id: requestId, payload });
      const response = await fetch(`/api/objective-practice/${task.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId, requestId, answers, attemptCount: task.attemptCount }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(typeof result?.error === "string" && result.error ? result.error : "提交失败，请重试");
        return;
      }
      if (!Array.isArray(result.correct) || result.correct.length !== answers.length) throw new Error();
      try {
        localStorage.removeItem(key);
        localStorage.removeItem(key + ":checks:v1");
      } catch { /* The next attempt uses a new key. */ }
      setReview(result);
      router.refresh();
      document.getElementById("practice-progress")?.scrollIntoView({ block: "start" });
    } catch {
      setError("没有收到提交结果，请保留当前答案并再次提交。");
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  if (canEdit && !review) {
    return (
      <>
        <section className="surface grid min-w-0 scroll-mt-20 gap-3 p-4 sm:p-5" id="practice-progress">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">答题卡</h2>
            <UiBadge tone={task.mode === "quiz" ? "warning" : "info"}>{rule}</UiBadge>
          </div>
          {loaded ? (
            <ObjectiveAnswerCard ref={card} storageKey={key} value={value} onChange={edit} disabled={pending} items={task.items}
              initialQuestion={Math.max(0, latest?.correct.indexOf(false) ?? 0) + 1} />
          ) : <p role="status" className="text-sm text-ink-600">正在读取本机草稿…</p>}
          {localError && <p role="status" className="text-sm text-amber-700">当前浏览器无法保存草稿，请在离开前提交。</p>}
        </section>
        <div role="group" aria-label={confirm ? "确认小测交卷" : "提交作答"}
          className="surface sticky bottom-[max(8px,env(safe-area-inset-bottom))] z-10 flex min-w-0 flex-wrap items-center justify-end gap-2 p-3 text-sm"
          onKeyDown={event => {
            if (event.key === "Escape" && confirm && !pending) {
              event.preventDefault();
              cancelConfirm();
            }
          }}>
          {!confirm && <span className="mr-auto font-semibold text-steel">{rule}</span>}
          {error && <p role="alert" className="mr-auto text-rose-700">{error}</p>}
          {confirm && <span className="mr-auto text-clay">小测交卷后无法修改。</span>}
          {confirm && <button ref={inspect} type="button" disabled={pending} className="btn btn-secondary" onClick={cancelConfirm}>继续检查</button>}
          <button ref={submitButton} className="btn btn-primary min-w-[7.5rem]" type="button" aria-busy={pending} disabled={pending || !loaded} onClick={submit}>
            {pending ? "正在批改…" : confirm ? "确认交卷" : "提交答案"}
            {pending ? <LoaderCircle className="ui-busy" aria-hidden size={16} /> : <ArrowRight aria-hidden size={16} />}
          </button>
        </div>
      </>
    );
  }

  const shown = review?.answers ?? task.items.map(() => "");
  const complete = task.completedAt || (review && (task.mode === "quiz" || review.correctCount === task.itemCount));
  return (
    <>
      <section className="surface grid min-w-0 scroll-mt-20 gap-3 p-4 sm:p-5" id="practice-progress">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold" role="status">
            {complete && <UiBadge tone="success"><CheckCircle2 size={14} /> 已完成</UiBadge>}
            {task.paused && !complete && <UiBadge tone="warning">有题目已下架，任务暂停</UiBadge>}
            {task.overdue && !complete && <UiBadge tone="neutral">任务已截止</UiBadge>}
            {review ? (
              <span>第 {review.attemptNumber} 次 · 答对 {review.correctCount}/{task.itemCount} · {review.score}/{task.totalScore} 分</span>
            ) : task.items.length ? <span>未答 {task.itemCount}</span> : null}
          </div>
          {review && task.attempts.length > 1 && (
            <label className="grid max-w-full gap-1 text-xs text-ink-600">
              {task.attemptCount > 10 ? "最近 10 次作答" : "历次作答"}
              <select className="field" value={review.attemptNumber} onChange={e => {
                const entry = task.attempts.find(a => a.attemptNumber === Number(e.target.value));
                if (entry) setReview(entry);
              }}>
                {task.attempts.map(a => <option key={a.attemptNumber} value={a.attemptNumber}>第 {a.attemptNumber} 次 · {practiceDate(a.createdAt)}</option>)}
              </select>
            </label>
          )}
          {review && canEdit && !complete && (
            <button type="button" className="btn btn-primary" disabled={!loaded || review.attemptNumber > task.attemptCount}
              onClick={() => { setReview(null); setError(""); }}>
              <RotateCcw size={15} />订正最近一次作答
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {task.items.map((item, i) => {
            const state = review ? review.correct[i] ? "答对" : "答错" : shown[i] ? "已答" : "未答";
            return (
              <button key={i} type="button" aria-label={`第 ${i + 1} 题，${state}`}
                className={`h-10 min-w-10 rounded-md border px-2 text-sm font-bold focus-visible:outline-steel ${
                  review ? review.correct[i] ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"
                    : shown[i] ? "border-steel bg-steel text-white" : "border-ink-950/20 text-ink-700"
                }`} onClick={() => jump(i)}>{i + 1}</button>
            );
          })}
        </div>
      </section>
      {task.items.map((item, index) => (
        <article key={index} tabIndex={-1} id={"practice-item-" + index}
          className="surface grid min-w-0 scroll-mt-24 gap-4 p-4 focus-visible:outline-steel sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-steel">第 {index + 1} 题 · {item.kind === "judge" ? "判断题" : "单选题"} · {item.score} 分</h2>
            {review && <UiBadge tone={review.correct[index] ? "success" : "danger"}>你选了 {shown[index]} · {review.correct[index] ? "答对" : "答错"}</UiBadge>}
          </div>
          <ProblemRichText value={item.stem} className="min-w-0 font-bold leading-7 [overflow-wrap:anywhere]" codeClassName="text-sm" />
          <fieldset disabled className="grid min-w-0 gap-2 sm:grid-cols-2">
            <legend className="sr-only">第 {index + 1} 题选项</legend>
            {item.options.map(option => (
              <label key={option.label} className={`grid min-w-0 grid-cols-[auto_1.2rem_minmax(0,1fr)] items-start gap-2 rounded-md border p-3 text-sm focus-within:outline focus-within:outline-steel ${
                shown[index] === option.label ? "border-steel bg-steel/10" : "border-ink-950/10"
              }`}>
                <input className="mt-1 h-4 w-4 accent-steel" type="radio" name={`practice-${index}`}
                  aria-label={`第 ${index + 1} 题选项 ${option.label}`} aria-describedby={`option-${index}-${option.label}`}
                  value={option.label} checked={shown[index] === option.label} readOnly />
                <b className="leading-6 text-steel">{option.label}</b>
                <div id={`option-${index}-${option.label}`} className="min-w-0">
                  <ProblemRichText className="min-w-0 leading-6 [overflow-wrap:anywhere]" codeClassName="text-xs" value={option.text} />
                </div>
              </label>
            ))}
          </fieldset>
        </article>
      ))}
    </>
  );
}
