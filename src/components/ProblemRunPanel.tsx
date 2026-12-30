"use client";

import { Eraser, LoaderCircle, Play } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { DisplaySample } from "@/lib/problemSamples";
import { WorkspaceActions, WorkspaceResults } from "./ProblemWorkspace";
import { isRunResult, ProgrammingFeedback, type RequestFailure, type SubmissionFeedback, type Trial } from "./ProgrammingFeedback";
import { useJudgeCooldown } from "./useJudgeCooldown";

type RunMode = "samples" | "custom";

export function ProblemRunPanel({
  children,
  heading,
  editor,
  code,
  disabled = false,
  disabledMessage,
  examId,
  problemId,
  sampleCount,
  firstSample,
  submitPending,
  submission,
}: {
  children: ReactNode;
  heading?: ReactNode;
  editor?: ReactNode;
  code: string;
  disabled?: boolean;
  disabledMessage?: string;
  examId?: number;
  problemId: number;
  sampleCount: number;
  firstSample?: DisplaySample;
  submitPending: boolean;
  submission?: SubmissionFeedback;
}) {
  const [mode, setMode] = useState<RunMode>("samples");
  const [customInput, setCustomInput] = useState("");
  const [trial, setTrial] = useState<Trial | null>(null);
  const runLock = useRef(false);
  const cooldown = useJudgeCooldown();
  const pending = trial?.state === "pending";
  const runDisabled = pending || submitPending || disabled || cooldown.seconds > 0;
  const submitAttempt = submission?.attempt ?? 0;

  function switchMode(nextMode: RunMode) {
    if (pending || nextMode === mode) return;
    setMode(nextMode);
    setTrial(null);
  }

  async function runCode() {
    if (runDisabled || runLock.current) return;
    const request = {
      submitAttempt, code, input: mode === "custom" ? customInput : undefined,
      sequence: (trial?.sequence ?? 0) + 1,
    };
    const fail = (error: string, failure?: RequestFailure) => setTrial({ ...request, state: "error", error, failure });
    if (!code.trim()) return fail("请先编写代码");
    if (mode === "samples" && sampleCount === 0) return fail("该题暂无公开样例，请使用自定义输入");

    runLock.current = true;
    setTrial({ ...request, state: "pending" });
    try {
      const response = await fetch(`/api/problems/${problemId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, customInput: request.input, examId, mode }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        cooldown.start(data?.retryAfterSeconds ?? response.headers.get("Retry-After"));
        const error = typeof data?.error === "string" && data.error.trim() ? data.error : "试运行失败，请稍后再试";
        return fail(error, response.status === 429 || response.status === 503
          ? "busy" : response.status >= 500 ? "unknown" : undefined);
      }
      cooldown.start(data?.cooldownSeconds);
      if (!isRunResult(data?.run)) return fail("未收到完整的自测结果，请稍后再试", "unknown");
      setTrial({ ...request, state: "done", result: data.run });
    } catch {
      fail("无法连接试运行服务，请稍后再试", "unknown");
    } finally {
      runLock.current = false;
    }
  }

  // A delayed run still controls its own cooldown, never a newer submission.
  const currentTrial = trial?.submitAttempt === submitAttempt ? trial : null;
  return (
    <>
      <div className="ws-code-head">
        {heading}
        <div aria-label="选择试运行方式" className="ws-modes" role="tablist" onKeyDown={event => {
          if (pending || event.altKey || event.ctrlKey || event.metaKey) return;
          let next: RunMode;
          if (event.key === "Home") next = "samples";
          else if (event.key === "End") next = "custom";
          else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            next = mode === "samples" ? "custom" : "samples";
          } else return;
          event.preventDefault();
          switchMode(next);
          event.currentTarget.querySelectorAll("button")[next === "samples" ? 0 : 1].focus({ preventScroll: true });
        }}>
          <button type="button" role="tab" aria-selected={mode === "samples"}
            tabIndex={mode === "samples" ? 0 : -1} disabled={pending} onClick={() => switchMode("samples")}>
            运行样例
          </button>
          <button type="button" role="tab" aria-selected={mode === "custom"}
            tabIndex={mode === "custom" ? 0 : -1} disabled={pending} onClick={() => switchMode("custom")}>
            自定义输入
          </button>
        </div>
      </div>
      {editor}
      {mode === "custom" && (
        <div className="ws-custom">
          <div className="flex items-center justify-between">
            <label className="text-sm font-bold" htmlFor={`custom-input-${problemId}`}>程序输入</label>
            <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-steel"
              disabled={!customInput} onClick={() => setCustomInput("")}>
              <Eraser size={14} />清空输入
            </button>
          </div>
          <textarea
            className="mt-1 block w-full resize-y rounded-md border border-ink-950/15 bg-white p-2 font-mono text-sm leading-5"
            id={`custom-input-${problemId}`}
            maxLength={32 * 1024}
            rows={3}
            onChange={event => setCustomInput(event.target.value)}
            placeholder="按题目格式填写，无需输入时可留空。"
            spellCheck={false}
            value={customInput}
          />
        </div>
      )}
      <WorkspaceActions>
        <button className="btn btn-secondary" aria-busy={pending}
          disabled={runDisabled || (mode === "samples" && !sampleCount)} onClick={runCode} type="button">
          {pending ? <LoaderCircle aria-hidden className="ui-busy" size={16} /> : <Play aria-hidden size={16} />}
          {pending ? "自测中" : cooldown.seconds > 0 ? `${cooldown.seconds} 秒后可自测`
            : mode === "samples" ? "在线自测" : "运行自定义输入"}
        </button>
        {children}
      </WorkspaceActions>
      <WorkspaceResults>
        <ProgrammingFeedback
          code={code}
          customInput={mode === "custom" ? customInput : undefined}
          disabledMessage={disabled ? disabledMessage : undefined}
          firstSample={firstSample}
          sampleCount={sampleCount}
          submission={submission}
          trial={currentTrial}
        />
      </WorkspaceResults>
    </>
  );
}
