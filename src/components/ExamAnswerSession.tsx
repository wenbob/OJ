"use client";

import { analyzeObjectiveAnswers } from "@/lib/objectiveAnswerCard";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type ExamGroup = {
  problemId: number;
  count: number;
  labels?: string[][];
  saved: string | null;
  previous: string | null;
};

type SaveState = "idle" | "saving" | "error" | "saved";

type Session = {
  edits: ReadonlyMap<number, string>;
  state: SaveState;
  change: (problemId: number, code: string) => void;
  flush: () => void;
  payload: (empty?: boolean) => string;
  oversized: number[];
  handIn: () => Promise<void>;
  submitError: string;
  submitting: boolean;
  read: (problemId: number) => string | undefined;
};

const Context = createContext<Session | null>(null);
export function useExamAnswers() {
  return useContext(Context);
}

// This layout stays mounted while the student changes groups. Keep the most
// recent edits in memory even when the browser blocks local storage.
const tooLarge = (code: string) => new TextEncoder().encode(code).byteLength > 16 * 1024;

export function ExamAnswerSession({ children, examId, attempt }: {
  children: ReactNode; examId: number; attempt: string;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const submittingRef = useRef(false);
  const current = useRef(new Map<number, string>());
  const dirty = useRef(new Map<number, string>());
  const [edits, setEdits] = useState<ReadonlyMap<number, string>>(new Map());
  const [state, setState] = useState<SaveState>("idle");
  const busy = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const read = useCallback((id: number) => current.current.get(id), []);
  const oversized = [...edits].filter(([, code]) => tooLarge(code)).map(([id]) => id);
  const payload = useCallback((empty = false) => JSON.stringify({
    attempt,
    answers: empty ? [] : Array.from(dirty.current, ([problemId, code]) => ({ problemId, code })),
  }), [attempt]);

  async function handIn() {
    if (submittingRef.current || oversized.length) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError("");
    try {
      const response = await fetch("/api/exams/" + examId + "/submit?trigger=objective-complete", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: payload(),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await response.json();
      if (response.ok && ["submitted", "expired"].includes(data.examRecord?.status)) {
        router.replace("/student/exams/" + examId + "/result");
        return;
      }
      setSubmitError(data.error ?? "交卷失败，答案已保留，请重试。");
    } catch {
      setSubmitError("未能确认交卷结果，答案已保留，请检查网络并重试交卷。");
    }
    submittingRef.current = false;
    setSubmitting(false);
    void flush();
  }

  const flush = useCallback(async () => {
    if (busy.current || submittingRef.current || !dirty.current.size) return;
    busy.current = true;
    setState("saving");
    try {
      // One request at a time. Edits made in flight remain dirty until acknowledged.
      while (dirty.current.size && !submittingRef.current) {
        const batch = new Map(dirty.current);
        const response = await fetch("/api/exams/" + examId + "/answers", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: payload(), signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok || !(await response.json()).saved) throw new Error("save failed");
        for (const [id, code] of batch) {
          if (dirty.current.get(id) === code) dirty.current.delete(id);
        }
      }
      if (!dirty.current.size) setState("saved");
    } catch {
      setState("error");
    } finally {
      busy.current = false;
    }
  }, [examId, payload]);

  const change = useCallback((problemId: number, code: string) => {
    if (submittingRef.current) return;
    setSubmitError("");
    current.current.set(problemId, code);
    setEdits(new Map(current.current));
    if (tooLarge(code)) {
      dirty.current.delete(problemId);
      if (!dirty.current.size) setState("idle");
      return;
    }
    dirty.current.set(problemId, code);
    setState("saving");
    // Throttle instead of postponing indefinitely during continuous typing.
    if (timer.current === undefined) timer.current = window.setTimeout(() => {
      timer.current = undefined;
      void flush();
    }, 300);
  }, [flush]);

  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === "hidden") void flush(); };
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("online", flush);
    };
  }, [flush]);

  return (
    <Context.Provider value={{ edits, state, change, flush, payload, read, oversized, handIn, submitting, submitError }}>
      {children}
    </Context.Provider>
  );
}

function progress(group: ExamGroup, session: Session | null) {
  const code = session?.edits.get(group.problemId) ?? group.saved ?? group.previous ?? "";
  const items = group.labels?.map(row => ({ options: row.map(label => ({ label })) }));
  const response = items ? analyzeObjectiveAnswers(code, items) : undefined;
  const answered = response?.answered ?? code.split(/\r\n?|\n/).slice(0, group.count).filter(line => line.trim()).length;
  return { answered, missing: group.count - answered, error: response?.errors[0] };
}

export function examAnswerError(groups: ExamGroup[], session: Session | null) {
  for (const [index, group] of groups.entries()) {
    const { error } = progress(group, session);
    if (error) return "第 " + (index + 1) + " 组" + error;
  }
  return "";
}

export function ExamGroupStatus({ group }: { group: ExamGroup }) {
  const session = useExamAnswers();
  const { answered, missing, error } = progress(group, session);
  if (session?.oversized.includes(group.problemId)) return "超出限制";
  if (error) return "格式有误";
  if (session?.edits.has(group.problemId) || group.saved !== null) {
    return !answered ? "未作答" : missing ? answered + "/" + group.count + " 已填" : "已填写";
  }
  return group.previous !== null ? "已作答" : "未提交";
}

export function ExamSaveStatus({ group, groups }: { group: ExamGroup; groups: ExamGroup[] }) {
  const session = useExamAnswers();
  const { answered } = progress(group, session);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-steel" role="status">
      <span>本组已填 {answered}/{group.count} 小题</span>
      {session?.oversized.length ? (
        <span className="text-rose-800" role="alert">
          第 {groups.flatMap((row, i) => session.oversized.includes(row.problemId) ? [i + 1] : []).join("、")} 组超过 16 KB，请缩短后再交卷。超时仅计已保存的答案。
        </span>
      ) : session?.state === "error" ? (
        <span className="text-amber-800" role="alert">
          暂存失败，请检查网络后重试。
          <button type="button" className="min-h-11 rounded-lg px-2 font-bold underline underline-offset-4" onClick={() => session.flush()}>重新保存</button>
        </span>
      ) : session?.state === "saving" ? "正在保存到本场考试…"
        : group.saved !== null || session?.edits.has(group.problemId) ? "已保存至本场考试" : "填写后自动暂存"}
    </div>
  );
}

export function ExamAnswerSummary({ groups }: { groups: ExamGroup[] }) {
  const session = useExamAnswers();
  const details = groups.map((group, index) => ({ ...progress(group, session), index: index + 1 }));
  const incomplete = details.filter(row => row.missing);
  const filled = details.length - incomplete.length;
  return (
    <div id="exam-summary" className="mt-2 grid gap-1 font-semibold leading-6">
      <p>本场共 {groups.length} 组，已完整填写 {filled} 组。确认后会一起提交所有题组，交卷后不能继续修改。</p>
      {incomplete.length > 0 && (
        <p className="max-h-32 overflow-y-auto font-bold text-rose-800">
          还有 {incomplete.reduce((sum, row) => sum + row.missing, 0)} 道小题未填。
          {incomplete.map(row => "第 " + row.index + " 组缺 " + row.missing + " 题").join("，")}。
        </p>
      )}
    </div>
  );
}
