"use client";

import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ChevronLeft, ChevronRight, Flag, LocateFixed } from "lucide-react";
import { analyzeObjectiveAnswers, replaceObjectiveAnswer } from "@/lib/objectiveAnswerCard";
import type { PublicObjectiveItem } from "@/lib/objectiveProblem";
import { ProblemRichText } from "./ProblemRichText";
import styles from "./ObjectiveAnswerCard.module.css";

export type ObjectiveAnswerCardHandle = { locateIncomplete: () => void };

type CardProps = {
  items: PublicObjectiveItem[];
  value: string;
  onChange: (value: string) => void;
  storageKey: string;
  disabled?: boolean;
  showStem?: boolean;
  initialQuestion?: number;
  onQuestionChange?: (number: number) => void;
  ref?: Ref<ObjectiveAnswerCardHandle>;
};

export function ObjectiveAnswerCard(props: CardProps) {
  return <AnswerCard key={props.storageKey} {...props} />;
}

function AnswerCard({
  items, value, onChange, storageKey, disabled, showStem = true, initialQuestion = 1, onQuestionChange, ref,
}: CardProps) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const numbers = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const [batch, setBatch] = useState(false);
  const [current, setCurrent] = useState(initialQuestion);
  const [flags, setFlags] = useState<number[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);
  const flagKey = storageKey + ":checks:v1";
  const count = items.length;
  const number = Math.max(1, Math.min(count, current));
  const item = items[number - 1];
  const { answers, answered, errors, missing, invalid } = analyzeObjectiveAnswers(value, items);
  const marked = flags.includes(number);
  const nextMissing = missing.find(n => n > number) ?? missing[0];

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const stored: unknown = JSON.parse(localStorage.getItem(flagKey) ?? "[]");
        if (Array.isArray(stored)) {
          setFlags([...new Set<number>(stored.filter(n => Number.isInteger(n) && n > 0 && n <= count))]);
        }
      } catch { setSaveFailed(true); }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [flagKey, count]);

  useEffect(() => { if (item) onQuestionChange?.(number); }, [onQuestionChange, item, number]);

  // 只滚动题号区，避免把正在作答的题干或试卷顶部移出视口。
  useEffect(() => {
    const list = numbers.current;
    if (!list) return;
    const active = list.querySelector<HTMLButtonElement>('[aria-current="step"]');
    if (!active) return;
    const top = active.offsetTop - list.scrollTop;
    if (top < 0) list.scrollTop = active.offsetTop;
    else if (top + active.offsetHeight > list.clientHeight) {
      list.scrollTop += top + active.offsetHeight - list.clientHeight;
    }
  }, [number]);

  function toggleFlag() {
    const next = marked ? flags.filter(n => n !== number) : [...flags, number];
    setFlags(next);
    try {
      if (next.length) localStorage.setItem(flagKey, JSON.stringify(next));
      else localStorage.removeItem(flagKey);
      setSaveFailed(false);
    } catch { setSaveFailed(true); }
  }

  function jumpTo(n: number) {
    setCurrent(n);
    setBatch(false);
    window.requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "nearest" });
    });
  }

  function locateInvalid() {
    const line = invalid[0];
    if (!line) return;
    setBatch(true);
    window.requestAnimationFrame(() => {
      const field = input.current;
      if (!field) return;
      const rows = field.value.split("\n");
      if (line > rows.length) return;
      const start = rows.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
      field.focus();
      field.setSelectionRange(start, start + rows[line - 1].length);
      field.scrollTop = (line - 2) * parseFloat(getComputedStyle(field).lineHeight);
    });
  }

  useImperativeHandle(ref, () => ({
    locateIncomplete() {
      if (errors.length) locateInvalid();
      else if (missing.length) jumpTo(missing[0]);
    },
  }));

  if (!item) return <p className="text-sm text-ink-600">暂无可作答的小题。</p>;

  return (
    <div className={styles.card} role="group" aria-label="客观题答题卡">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={styles.switch} role="group" aria-label="答题方式">
          <button type="button" aria-pressed={!batch} onClick={() => setBatch(false)}>点选作答</button>
          <button type="button" aria-pressed={batch} onClick={() => setBatch(true)}>批量输入</button>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-bold text-ink-600" role="status">
          <span className="text-steel">已答 {answered}/{count}</span>
          <span>未答 {missing.length}</span>
          <span className="flex items-center gap-1 text-clay"><Flag size={12} aria-hidden />待检查 {flags.length}</span>
        </div>
      </div>

      <div className={styles.grid}>
        <div className={styles.index}>
          <div ref={numbers} role="group" aria-label="题号导航" className={styles.numbers}>
            {answers.map((answer, i) => {
              const n = i + 1;
              const flagged = flags.includes(n);
              const bad = invalid.includes(n);
              const state = bad ? "格式错误" : answer ? "已答" : "未答";
              return (
                <button key={n} type="button" aria-label={`第 ${n} 题，${state}${flagged ? "，稍后检查" : ""}`}
                  aria-current={n === number ? "step" : undefined} data-answered={!!answer} data-error={bad}
                  onClick={() => jumpTo(n)}>
                  {n}
                  {flagged && <Flag size={13} aria-hidden fill="currentColor" />}
                </button>
              );
            })}
          </div>
          {nextMissing && (
            <button type="button" className={styles.action} onClick={() => jumpTo(nextMissing)}>
              <LocateFixed size={15} aria-hidden />定位未答题
            </button>
          )}
        </div>

        <div className="grid min-w-0 content-start gap-3">
          {errors.length > 0 && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800" role="alert" id={id + "-errors"}>
              {errors.slice(0, 3).map(message => <p key={message}>{message}</p>)}
              <button type="button" className="min-h-9 font-bold underline" onClick={locateInvalid}>
                定位错误行{errors.length > 3 && `（共 ${errors.length} 处）`}
              </button>
            </div>
          )}
          {batch ? (
            <>
              <p id={id + "-help"} className="text-sm leading-6 text-ink-700">每行填一个选项字母，如 A 或 1.A。漏答请留空行，题号与行号要一致。</p>
              <div className={styles.editor}>
                <div className={styles.lines} ref={gutter} aria-hidden>
                  {Array.from({ length: Math.max(count, value.split(/\r\n?|\n/).length) }, (_, i) => i + 1).join("\n")}
                </div>
                <textarea aria-label="批量答案" aria-invalid={!!errors.length}
                  aria-describedby={errors.length ? id + "-errors" : id + "-help"}
                  ref={input} value={value} disabled={disabled} spellCheck={false} autoComplete="off" wrap="off"
                  rows={Math.max(4, Math.min(12, count))}
                  onScroll={e => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
                  onChange={e => onChange(e.target.value)} />
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <h3 ref={heading} tabIndex={-1} className="scroll-mt-32 font-bold text-steel outline-none" aria-live="polite">
                  第 {number} 题 · {item.kind === "judge" ? "判断题" : "单选题"} · {item.score} 分
                </h3>
                <button type="button" aria-pressed={marked} className={styles.flag} disabled={disabled} onClick={toggleFlag}>
                  <Flag size={15} aria-hidden fill={marked ? "currentColor" : "none"} />稍后检查
                </button>
              </div>
              {saveFailed && <p role="status" className="text-xs text-amber-800">当前浏览器无法保存检查标记，离开后可能丢失。</p>}
              {showStem && <ProblemRichText className={styles.stem} codeClassName="text-sm" value={item.stem} />}
              <fieldset className={styles.options} disabled={disabled} key={number}>
                <legend className="sr-only">第 {number} 题选项</legend>
                {item.options.map(option => (
                  <label key={option.label} data-selected={answers[number - 1] === option.label}>
                    <input type="radio" name={id + "-option"} value={option.label} checked={answers[number - 1] === option.label}
                      aria-label={`第 ${number} 题选项 ${option.label}`} aria-describedby={id + option.label}
                      onChange={() => onChange(replaceObjectiveAnswer(value, number, option.label))} />
                    <b className="text-steel">{option.label}</b>
                    <div id={id + option.label} className="min-w-0">
                      <ProblemRichText className={styles.optionText} codeClassName="text-xs" value={option.text} />
                    </div>
                  </label>
                ))}
              </fieldset>
              <div className={styles.navigation}>
                <button type="button" disabled={number <= 1} onClick={() => jumpTo(number - 1)}>
                  <ChevronLeft size={16} aria-hidden />上一题
                </button>
                <button type="button" className={styles.clear} disabled={disabled || !answers[number - 1]}
                  onClick={() => onChange(replaceObjectiveAnswer(value, number, ""))}>清空本题</button>
                <button type="button" disabled={number >= count} onClick={() => jumpTo(number + 1)}>
                  下一题<ChevronRight size={16} aria-hidden />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
