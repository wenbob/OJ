"use client";

import { CheckCircle2, ChevronDown, CircleAlert, Clock3, FlaskConical, Maximize2, Minimize2, SendHorizontal, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { RunCppCaseResult, RunCppResult } from "@/lib/cppRun";
import { formatRuntime } from "@/lib/format";
import type { DisplaySample } from "@/lib/problemSamples";
import { submissionStatuses } from "@/lib/status";
import { OutputComparison } from "./OutputComparison";
import { useProblemWorkspace } from "./ProblemWorkspace";

export type RequestFailure = "busy" | "unknown";
export type Trial = {
  submitAttempt: number;
  sequence: number;
  code: string;
  input?: string;
} & (
  | { state: "pending" }
  | { state: "error"; error: string; failure?: RequestFailure }
  | { state: "done"; result: RunCppResult }
);

export type SubmissionFeedback = {
  attempt: number;
  code: string;
  status?: string;
  label: string;
  error: string;
  failure?: RequestFailure;
  recordsHref?: string;
  content: ReactNode;
};

type Tone = "idle" | "waiting" | "good" | "bad" | "neutral" | "sample" | "warning";

const runLabels = {
  sample_passed: "全部公开样例匹配",
  sample_failed: "公开样例不匹配",
  completed: "自定义运行完成",
  compile_error: "编译失败",
  runtime_error: "运行时错误",
  time_limit_exceeded: "运行超时",
};

const caseLabels = {
  matched: "匹配", mismatched: "不匹配", runtime_error: "运行时错误",
  time_limit_exceeded: "运行超时", completed: "运行完成",
};

// A proxy error or a truncated response must not be presented as a verdict.
export function isRunResult(run: RunCppResult | null | undefined): run is RunCppResult {
  const optionalText = (value: unknown) => value === undefined || typeof value === "string";
  return !!run && Object.hasOwn(runLabels, run.status) && Number.isFinite(run.runtimeMs)
    && optionalText(run.errorMessage) && Array.isArray(run.cases)
    && (run.status === "compile_error" || run.cases.length > 0)
    && run.cases.every(item => !!item && Object.hasOwn(caseLabels, item.status)
      && Number.isSafeInteger(item.caseIndex) && Number.isFinite(item.runtimeMs)
      && typeof item.input === "string" && typeof item.actualOutput === "string"
      && optionalText(item.expectedOutput) && optionalText(item.errorMessage));
}

function Field({ label, value }: { label: string; value?: string }) {
  return <div className="ws-field">
    <span>{label}</span>
    <pre>{value === undefined ? "—" : value || "（无内容）"}</pre>
  </div>;
}

function SampleValues({ input, expected, actual }: { input: string; expected?: string; actual?: string }) {
  return <div className="ws-values">
    <Field label="输入" value={input} />
    {expected !== undefined && <Field label="标准输出" value={expected} />}
    <Field label="程序输出" value={actual} />
  </div>;
}

function CaseValues({ item, primary = false }: { item: RunCppCaseResult; primary?: boolean }) {
  if (item.status === "mismatched" && item.expectedOutput !== undefined) {
    return <div className="ws-diff" data-primary={primary}>
      <Field label="输入" value={item.input} />
      <OutputComparison caseIndex={item.caseIndex} expected={item.expectedOutput} actual={item.actualOutput} revealDifference={primary} />
    </div>;
  }
  return <SampleValues input={item.input} expected={item.expectedOutput} actual={item.actualOutput} />;
}

function RunBody({ result, primary }: { result: RunCppResult; primary?: RunCppCaseResult }) {
  return <div data-testid="problem-run-result">
    {result.status === "sample_passed" ? (
      <p className="ws-note">全部公开样例匹配，提交代码后才能判定是否通过。</p>
    ) : <span className="sr-only">{runLabels[result.status]}</span>}
    {primary && <CaseValues item={primary} primary />}
    {result.status !== "sample_failed" && result.errorMessage && <pre className="ws-diagnostic">{result.errorMessage}</pre>}
    {primary?.errorMessage && primary.errorMessage !== result.errorMessage &&
      <pre className="ws-diagnostic">{primary.errorMessage}</pre>}
    {result.cases.map(item => item === primary ? null : (
      <div key={item.caseIndex} className="ws-other-case">
        <strong>样例 {item.caseIndex} · {caseLabels[item.status]}</strong>
        <span>{formatRuntime(item.runtimeMs)}</span>
        {item.status !== "matched" && <CaseValues item={item} />}
        {item.status !== "mismatched" && item.errorMessage && item.errorMessage !== result.errorMessage &&
          <pre className="ws-diagnostic">{item.errorMessage}</pre>}
      </div>
    ))}
  </div>;
}

function FeedbackFrame({ children, title, meta, tone, modified, submitted }: {
  children: ReactNode; title: string; meta?: string; tone: Tone; modified: boolean; submitted: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const expand = useRef<HTMLButtonElement>(null);
  const bodyId = useId();
  const Icon = tone === "warning" ? TriangleAlert : submitted ? SendHorizontal : tone === "bad" ? CircleAlert :
    tone === "good" ? CheckCircle2 : tone === "waiting" ? Clock3 : FlaskConical;
  const expandable = expanded || overflow;

  useEffect(() => {
    const element = body.current;
    if (!element || expanded) return;
    const observer = new ResizeObserver(() => {
      if (!element.clientHeight) return;
      const overflow = element.scrollHeight > element.clientHeight + 1 ||
        [...element.querySelectorAll(".ws-values pre, .ws-diff[data-primary=true] pre")].some(el => el.scrollHeight > el.clientHeight + 1);
      setOverflow(overflow);
    });
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setExpanded(false);
      expand.current?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", close, true);
    return () => document.removeEventListener("keydown", close, true);
  }, [expanded]);

  return (
    <div className="ws-report" data-tone={tone} data-expanded={expanded} data-expandable={!!expandable}>
      <details className="ws-feedback" open onToggle={event => {
        if (!event.currentTarget.open) setExpanded(false);
      }}>
        <summary aria-controls={bodyId}>
          <ChevronDown className="ws-fold" size={14} aria-hidden />
          <Icon aria-hidden size={17} className="ws-signal" />
          <strong>{title}</strong>
          {modified ? <span className="ws-modified">修改前的代码</span> : meta && <span>{meta}</span>}
        </summary>
        <div className="ws-report-body" ref={body} id={bodyId}>{children}</div>
      </details>
      {expandable && (
        <button ref={expand} type="button" className="ws-enlarge" aria-controls={bodyId}
          aria-label={expanded ? "还原结果区" : "放大结果区"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
      )}
    </div>
  );
}

export function ProgrammingFeedback({ firstSample, sampleCount, code, customInput, trial, submission, disabledMessage }: {
  firstSample?: DisplaySample;
  sampleCount: number;
  code: string;
  customInput?: string;
  trial: Trial | null;
  submission?: SubmissionFeedback;
  disabledMessage?: string;
}) {
  const custom = customInput !== undefined;
  const previousSubmission = useProblemWorkspace()?.previousSubmission;
  const run = trial?.state === "done" ? trial.result : null;
  // Promote the first failing public case without changing its number or the
  // underlying output. Never use formal submission cases for this comparison.
  const primary = run?.cases.find(item => item.status !== "matched") ?? run?.cases[0];
  const attempt = !trial && submission?.attempt ? submission : null;
  const error = trial?.state === "error" ? trial.error : attempt?.error;
  const failure = trial?.state === "error" ? trial.failure : attempt?.failure;
  const modified = trial ? trial.code !== code : !!attempt && attempt.code !== code;
  const outdatedInput = !!trial && trial.input !== customInput;
  const key = trial ? `run-${trial.submitAttempt}-${trial.sequence}-${trial.state}`
    : attempt ? `submit-${attempt.attempt}-${attempt.status ?? error ?? "waiting"}` : `ready-${custom}`;
  let tone: Tone = "idle";
  let title = custom ? "自定义输入" : sampleCount ? "公开样例 1" : "暂无公开样例";
  let meta = custom ? "仅运行，不判分" : sampleCount > 1 ? `共 ${sampleCount} 组` : "等待自测";
  let content: ReactNode;
  if (error) {
    tone = failure ? "warning" : "bad";
    title = failure === "busy" ? "评测服务繁忙" : trial ? "自测未完成" :
      failure === "unknown" ? "提交结果待确认" : "提交未完成";
    meta = "";
    content = <p role="alert" className="ws-note">
      {error}
      {failure === "unknown" && attempt?.recordsHref && (
        <Link className="font-semibold underline underline-offset-2" href={attempt.recordsHref}>查看本题提交记录</Link>
      )}
    </p>;
  } else if (attempt?.status) {
    tone = attempt.status === "Accepted" ? "good" :
      submissionStatuses.some(status => status === attempt.status) ? "bad" : "warning";
    title = "提交结果";
    meta = attempt.label;
    content = attempt.content;
  } else if (run) {
    tone = run.status === "sample_passed" ? "sample" : run.status === "completed" ? "neutral" : "bad";
    title = primary?.status === "mismatched" ? `样例 ${primary.caseIndex} · 不匹配` : runLabels[run.status];
    meta = outdatedInput ? "输入已修改" :
      (run.cases.length > 1 ? `共 ${run.cases.length} 组 · ` : "") + formatRuntime(run.runtimeMs);
    content = <RunBody result={run} primary={primary} />;
  } else if (attempt || trial) {
    tone = "waiting";
    title = attempt ? "正在评测" : "正在自测";
    meta = attempt ? "正式提交" : custom ? "自定义输入" : "公开样例";
    content = <p className="ws-note">{attempt ? "正在等待评测结果，可以继续编辑代码。" : "正在等待运行结果，可以继续编辑代码。"}</p>;
  } else {
    content = custom ? <SampleValues input={customInput} /> : firstSample ?
      <SampleValues input={firstSample.input} expected={firstSample.output} /> :
      <p className="ws-note">该题暂无公开样例，请切换到“自定义输入”。</p>;
    if (previousSubmission && !custom) {
      content = <>
        <div className="ws-previous">{previousSubmission}</div>
        <strong>{title}</strong>
        {content}
      </>;
      title = "练习记录与样例";
    }
  }
  return (
    <>
      <span className="sr-only" role="status" aria-atomic="true">
        {!error && !attempt?.status && tone !== "idle" && title}
        {modified && "，修改前的代码"}
        {outdatedInput && "，输入已修改"}
      </span>
      <FeedbackFrame key={key} title={title} tone={tone} meta={meta} modified={modified} submitted={!!attempt?.status}>
        {disabledMessage ? <p role="alert" className="ws-note">{disabledMessage}</p> : null}
        {content}
      </FeedbackFrame>
    </>
  );
}
