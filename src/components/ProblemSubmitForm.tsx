"use client";

import Image from "next/image";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { LoaderCircle, SendHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { getServerClockOffset } from "@/components/ExamCountdown";
import { examAnswerError, ExamAnswerSummary, ExamSaveStatus, useExamAnswers, type ExamGroup } from "@/components/ExamAnswerSession";
import { useAutomaticOverlay } from "@/lib/automaticOverlay";
import { ObjectiveSubmissionBreakdown } from "@/components/ObjectiveSubmissionBreakdown";
import { ProblemAiAssist } from "@/components/ProblemAiAssist";
import { ProblemRunPanel } from "@/components/ProblemRunPanel";
import { useJudgeCooldown } from "./useJudgeCooldown";
import type { DisplaySample } from "@/lib/problemSamples";
import { ProgrammingSubmissionResult } from "@/components/ProgrammingSubmissionResult";
import { RewardAfterAccepted } from "@/components/RewardsPanel";
import type { RewardSubmissionUpdate } from "@/lib/rewardShared";
import {
  AC_SUCCESS_IMAGE_SRC,
  preloadAcSuccessImage,
} from "@/lib/acSuccessImage";
import { NavigationLink } from "./NavigationLink";
import { ObjectiveAnswerCard, type ObjectiveAnswerCardHandle } from "./ObjectiveAnswerCard";
import { analyzeObjectiveAnswers } from "@/lib/objectiveAnswerCard";
import { useProblemWorkspace, WorkspaceActions, WorkspaceFeedback } from "./ProblemWorkspace";
import type { ProblemType, PublicObjectiveItem } from "@/lib/objectiveProblem";
import {
  getProblemDraftKey,
  getObjectiveResultKey,
  parseHistoricalDraft,
  parseProblemDraft,
  resolveHistoricalDraft,
  serializeProblemDraft,
  type ProblemDraftContext,
} from "@/lib/problemDraft";
import {
  createObjectiveSubmissionRefreshState,
  parseObjectiveSubmissionRefreshState,
  type ObjectiveSubmissionResult,
} from "@/lib/objectiveSubmissionRefresh";

const CodeEditor = dynamic(() => import("@/components/CodeEditor"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[460px] items-center justify-center border border-ink-950/15 bg-[#1e1e1e] text-sm font-semibold text-stone-300">
      编辑器加载中...
    </div>
  ),
});

const fallbackCppTemplate = `#include <bits/stdc++.h>
using namespace std;

int main() {
    return 0;
}
`;

function DraftComparison({ current, alternative }: { current: string; alternative: string }) {
  const before = current.split("\n");
  const after = alternative.split("\n");
  return (
    <div className="mt-2 overflow-auto rounded-md bg-white/75" aria-label="逐行对照">
      <div className="grid max-h-64 min-w-80 grid-cols-2 gap-x-1 text-xs">
        <strong className="sticky top-0 bg-slate-100 p-2">当前作答</strong>
        <strong className="sticky top-0 bg-slate-100 p-2">待载入版本</strong>
        {Array.from({ length: Math.max(before.length, after.length) }, (_, i) =>
          [before[i], after[i]].map((line, side) => (
            <code key={i + "-" + side} className={"whitespace-pre-wrap break-all px-1 py-0.5 " +
              (before[i] === after[i] ? "" : side ? "bg-emerald-50" : "bg-orange-50")}>
              <span className="mr-2 select-none text-slate-500" aria-hidden>{i + 1}</span>{line ?? "—"}
            </code>
          )))}
      </div>
    </div>
  );
}

export function ProblemSubmitForm(props: ComponentProps<typeof ProblemSubmitFormContent>) {
  const draftKey = getProblemDraftKey(props.draftContext, props.problemType ?? "programming", props.problemId);
  return <ProblemSubmitFormContent key={`${draftKey}:${props.fromSubmissionId ?? "draft"}`} {...props} />;
}

function ProblemSubmitFormContent({
  aiCooldownSeconds,
  aiEndpoint,
  aiEnabled = false,
  aiExamId,
  aiStudentId,
  defaultCodeTemplate,
  detailHrefBase = "/student/submissions",
  disabled = false,
  disabledMessage,
  draftContext,
  examId,
  examEndsAt,
  examServerNow,
  examGroups,
  fromSubmissionId,
  learningAssignmentId,
  objectiveCompact = false,
  objectiveItems = [],
  nextProblemHref,
  problemType = "programming",
  problemId,
  refreshShellOnAccepted = false,
  enableRewards = false,
  refreshOnSuccess = false,
  sampleCount = 0,
  firstSample,
}: {
  aiCooldownSeconds?: number;
  aiEndpoint?: string;
  aiEnabled?: boolean;
  aiExamId?: number;
  aiStudentId?: number;
  defaultCodeTemplate?: string;
  detailHrefBase?: string;
  disabled?: boolean;
  disabledMessage?: string;
  draftContext: ProblemDraftContext;
  examId?: number;
  examEndsAt?: string | null;
  examServerNow?: string;
  examGroups?: ExamGroup[];
  fromSubmissionId?: number;
  learningAssignmentId?: number;
  objectiveCompact?: boolean;
  objectiveItems?: PublicObjectiveItem[];
  nextProblemHref?: string;
  problemType?: ProblemType;
  problemId: number;
  refreshShellOnAccepted?: boolean;
  enableRewards?: boolean;
  refreshOnSuccess?: boolean;
  sampleCount?: number;
  firstSample?: DisplaySample;
}) {
  const router = useRouter();
  const objective = problemType === "objective";
  const storageKey = getProblemDraftKey(draftContext, problemType, problemId);
  const initialCode = objective
    ? ""
    : defaultCodeTemplate && defaultCodeTemplate.trim()
      ? defaultCodeTemplate
      : fallbackCppTemplate;
  const [code, setCode] = useState(initialCode);
  // The wrapper remounts on every draft key or history ID change. A fresh
  // server render of the same problem must not reapply the original template.
  const session = useExamAnswers();
  const group = examGroups?.find(row => row.problemId === problemId);
  const changeAnswer = group ? session?.change : undefined;
  const readAnswer = group ? session?.read : undefined;
  const flushAnswers = group ? session?.flush : undefined;
  const [source] = useState(() => ({ draftContext, initialCode, group }));
  const [showObjectiveExamConfirm, setShowObjectiveExamConfirm] = useState(false);
  const [showMissingConfirm, setShowMissingConfirm] = useState(false);
  const [aiOpened, setAiOpened] = useState(false);
  const workspace = useProblemWorkspace();
  const card = useRef<ObjectiveAnswerCardHandle>(null);
  const answers = objective ? analyzeObjectiveAnswers(code, objectiveItems) : null;
  const groupError = group && examGroups ? examAnswerError(examGroups, session) : "";
  const invalid = Boolean(groupError || answers?.errors.length);
  const [readingHistory, setReadingHistory] = useState(Boolean(fromSubmissionId));
  const typedCode = useRef<string | null>(null);
  const storageBlocked = useRef(false);
  const [alternative, setAlternative] = useState<{
    action: "offer" | "undo" | "redo";
    localConflict?: boolean;
    content: string;
  } | null>(null);
  const [loadMessage, setLoadMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [draftStatus, setDraftStatus] = useState<"loading" | "ready" | "saved" | "error">("loading");
  const saveDraft = useCallback((content: string) => {
    setCode(content);
    if (storageBlocked.current) return;
    try {
      window.localStorage.setItem(storageKey, serializeProblemDraft(storageKey, content));
      setDraftStatus("saved");
    } catch {
      setDraftStatus("error");
    }
  }, [storageKey]);
  const editDraft = useCallback((content: string) => {
    typedCode.current = content;
    setReadingHistory(false);
    setShowObjectiveExamConfirm(false);
    setShowMissingConfirm(false);
    changeAnswer?.(problemId, content);
    saveDraft(content);
  }, [changeAnswer, problemId, saveDraft]);
  const mountedRef = useRef(true);
  const objectiveRefreshStorageKey =
    objective && refreshOnSuccess
      ? getObjectiveResultKey(storageKey)
      : null;
  const [result, setResult] = useState<ObjectiveSubmissionResult | null>(null);
  const [error, setError] = useState("");
  const [failure, setFailure] = useState<"busy" | "unknown">();
  const submitLock = useRef(false);
  const continueExam = useRef<HTMLButtonElement>(null);
  const inspectExam = useRef<HTMLButtonElement>(null);
  const returnToInspect = useRef(false);
  const checkMissing = useRef<HTMLButtonElement>(null);
  const recordsHref = draftContext.role === "student" && examId === undefined
    ? `/student/submissions?problemId=${problemId}`
    : undefined;
  const [posting, setPending] = useState(false);
  const pending = posting || Boolean(session?.submitting);
  const [submitted, setSubmitted] = useState({ attempt: 0, code: "" });
  const submitCooldown = useJudgeCooldown();
  const showArtwork = draftContext.scope === "practice";

  const [showAcceptedPopup, setShowAcceptedPopup] = useState(false);
  const [rewardUpdate, setRewardUpdate] = useState<RewardSubmissionUpdate | null>(null);
  const [acceptedArtworkReady, setAcceptedArtworkReady] = useState(false);
  useAutomaticOverlay(pending || showAcceptedPopup || showObjectiveExamConfirm || showMissingConfirm, 100);
  const [countedForLearningAssignment, setCountedForLearningAssignment] =
    useState(false);
  const [learningAssignmentDetached, setLearningAssignmentDetached] =
    useState(false);
  const [timeExpired, setTimeExpired] = useState(false);
  const waitingForDraft = draftStatus === "loading" || (readingHistory && draftStatus !== "saved");
  const shouldFinishExamAfterObjectiveSubmit =
    objective && examId !== undefined;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (showObjectiveExamConfirm) {
      continueExam.current?.focus();
    } else if (returnToInspect.current) {
      returnToInspect.current = false;
      inspectExam.current?.focus();
    }
  }, [showObjectiveExamConfirm]);

  function continueAnswering() {
    returnToInspect.current = true;
    setShowObjectiveExamConfirm(false);
    workspace?.showAnswer();
  }

  useEffect(() => {
    if (showMissingConfirm) checkMissing.current?.focus();
  }, [showMissingConfirm]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    const frame = window.requestAnimationFrame(async () => {
      if (cancelled) return;
      setLoadMessage("");
      setLoadError("");
      setResult(null);
      setError("");
      setShowObjectiveExamConfirm(false);
      setShowAcceptedPopup(false);
      setRewardUpdate(null);
      setAcceptedArtworkReady(false);
      setCountedForLearningAssignment(false);
      setLearningAssignmentDetached(false);
      let savedCode: string | null = null;
      try {
        savedCode = parseProblemDraft(window.localStorage.getItem(storageKey), storageKey);
        setDraftStatus(savedCode === null ? "ready" : "saved");
      } catch {
        // Never write over a draft we could not read, even if setItem would succeed.
        storageBlocked.current = true;
        setDraftStatus("error");
      }
      const inMemory = readAnswer?.(problemId);
      const examCode = source.group?.saved ?? source.group?.previous;
      const restored = inMemory ?? examCode ?? savedCode ?? source.initialCode;
      setCode(restored);
      if (!fromSubmissionId && savedCode === null) saveDraft(restored);
      if (source.group) {
        if (inMemory === undefined && savedCode !== null && savedCode !== restored) {
          // An old device or a reopened exam must not replace a newer server answer.
          setAlternative({ action: "offer", content: savedCode, localConflict: true });
          setDraftStatus("ready");
          setReadingHistory(false);
          return;
        }
        if (inMemory === undefined && examCode == null && savedCode?.trim()) changeAnswer?.(problemId, savedCode);
        savedCode = restored;
      }

      if (objectiveRefreshStorageKey) {
        let restored = null;
        try {
          restored = parseObjectiveSubmissionRefreshState(
            window.sessionStorage.getItem(objectiveRefreshStorageKey),
          );
          window.sessionStorage.removeItem(objectiveRefreshStorageKey);
        } catch {
          // 本机存储不可用时，仍允许作答和提交。
        }
        if (restored) {
          setRewardUpdate(restored.rewards ?? null);
          setResult(restored.result);
          setCountedForLearningAssignment(
            restored.countedForLearningAssignment,
          );
          setLearningAssignmentDetached(restored.learningAssignmentDetached);
        }
      }

      if (fromSubmissionId) {
        setLoadMessage("正在读取历史提交，可继续作答。");
        try {
          const response = await fetch(`/api/submissions/${fromSubmissionId}`, { signal: controller.signal });
          const data = await response.json();
          if (cancelled) return;

          const historicalCode = parseHistoricalDraft(
            data.submission, source.draftContext, problemType, problemId, fromSubmissionId,
          );
          if (!response.ok || historicalCode === null) throw new Error("历史提交不可用");

          // Another tab may have saved a draft while the request was in flight.
          if (typedCode.current === null && !storageBlocked.current) {
            try {
              const latest = parseProblemDraft(window.localStorage.getItem(storageKey), storageKey);
              if (latest !== null && latest !== savedCode) {
                setCode(latest);
                setDraftStatus("saved");
                savedCode = latest;
              }
            } catch {
              storageBlocked.current = true;
              setDraftStatus("error");
            }
          }
          const choice = resolveHistoricalDraft(typedCode.current ?? savedCode, historicalCode);
          if (choice.action === "offer") {
            setAlternative({ action: "offer", content: historicalCode });
            setLoadMessage("");
            return;
          }
          if (choice.action === "load") editDraft(choice.code);
          setLoadMessage("已加载历史提交代码，你可以继续修改后重新提交。");
        } catch {
          if (cancelled) return;
          setLoadMessage("");
          setLoadError("历史提交加载失败，当前内容已保留。可从提交详情重新打开。");
        } finally {
          if (!cancelled) setReadingHistory(false);
        }
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
      flushAnswers?.();
      window.cancelAnimationFrame(frame);
    };
  }, [
    changeAnswer,
    editDraft,
    flushAnswers,
    readAnswer,
    fromSubmissionId,
    objectiveRefreshStorageKey,
    problemId,
    problemType,
    saveDraft,
    source,
    storageKey,
  ]);

  useEffect(() => {
    if (showArtwork && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void preloadAcSuccessImage();
    }
  }, [showArtwork]);

  useEffect(() => {
    if (!examEndsAt) return;

    const endTime = new Date(examEndsAt).getTime();
    const offset = examServerNow ? getServerClockOffset(examServerNow, Date.now()) : 0;
    const updateExpired = () => setTimeExpired(Date.now() + offset >= endTime);

    updateExpired();
    const timer = window.setInterval(updateExpired, 1000);
    return () => window.clearInterval(timer);
  }, [examEndsAt, examServerNow]);

  function switchDraft() {
    if (!alternative) return;
    if (!storageBlocked.current) {
      try {
        const latest = parseProblemDraft(window.localStorage.getItem(storageKey), storageKey);
        if (latest !== null && latest !== code && draftStatus === "saved") {
          setLoadError("其他页面已更新本机草稿，已暂停切换。请先保留当前内容，再重新打开题目。");
          return;
        }
      } catch {
        storageBlocked.current = true;
        setDraftStatus("error");
      }
    }
    setAlternative({ ...alternative, action: alternative.action === "undo" ? "redo" : "undo", content: code });
    editDraft(alternative.content);
  }

  useEffect(() => {
    if (!showAcceptedPopup) return;

    const timer = window.setTimeout(() => {
      setShowAcceptedPopup(false);
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [showAcceptedPopup]);

  useEffect(() => {
    if (!result) return;

    const timer = objectiveRefreshStorageKey ? window.setTimeout(() => {
      try { window.sessionStorage.removeItem(objectiveRefreshStorageKey); } catch { /* 存储失败不影响提交结果。 */ }
    }, 5_000) : undefined;

    return () => {
      window.clearTimeout(timer);
    };
  }, [objectiveRefreshStorageKey, result]);

  async function submit() {
    if (invalid || pending) return;
    if (shouldFinishExamAfterObjectiveSubmit) {
      setError("");
      setResult(null);
      setShowObjectiveExamConfirm(true);
      return;
    }

    if (answers?.missing.length) {
      setError("");
      setShowMissingConfirm(true);
      return;
    }
    await submitAnswer();
  }

  async function submitAnswer() {
    if (invalid || pending || submitLock.current || submitCooldown.seconds) return;
    setShowMissingConfirm(false);
    if (disabled || timeExpired) {
      setError(disabledMessage ?? "考试已结束，不能继续提交");
      return;
    }

    submitLock.current = true;
    if (!objective) setSubmitted(current => ({ attempt: current.attempt + 1, code }));
    setPending(true);
    setError("");
    setFailure(undefined);
    setResult(null);
    setShowObjectiveExamConfirm(false);
    setShowAcceptedPopup(false);
    setRewardUpdate(null);
    setAcceptedArtworkReady(false);
    setCountedForLearningAssignment(false);
    setLearningAssignmentDetached(false);

    try {
    const response = await fetch(`/api/problems/${problemId}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, examId, learningAssignmentId }),
    });
    const data = await response.json().catch(() => null);
    if (!mountedRef.current) return;

    if (!response.ok) {
      if (response.status === 429 || response.status === 503) {
        setFailure("busy");
        submitCooldown.start(data?.retryAfterSeconds ?? response.headers.get("Retry-After"));
      } else if (response.status >= 500) {
        throw new Error("Submission result unavailable");
      }
      setError(typeof data?.error === "string" && data.error.trim() ? data.error : "提交失败，请稍后再试。");
      return;
    }

    if (!Number.isSafeInteger(data?.submission?.id) || data.submission.id <= 0 ||
        typeof data.submission.status !== "string" || !data.submission.status.trim()) {
      throw new Error("Missing submission result");
    }
    setResult(data.submission);
    setCountedForLearningAssignment(Boolean(data.countedForLearningAssignment));
    setLearningAssignmentDetached(Boolean(data.learningAssignmentDetached));
    if (objectiveRefreshStorageKey) {
      try {
      window.sessionStorage.setItem(
        objectiveRefreshStorageKey,
        createObjectiveSubmissionRefreshState({
          countedForLearningAssignment: Boolean(
            data.countedForLearningAssignment,
          ),
          learningAssignmentDetached: Boolean(
            data.learningAssignmentDetached,
          ),
          result: data.submission,
          rewards: data.rewards,
        }),
      );
      } catch {
        // 答案已在服务端提交成功，本机结果缓存失败不应被当成网络失败。
      }
    }
    if (data.submission?.status === "Accepted") {
      if (data.firstAccepted && showArtwork && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const artworkReady = await preloadAcSuccessImage();
        if (!mountedRef.current) return;
        setAcceptedArtworkReady(artworkReady);
        setShowAcceptedPopup(true);
      }
      setRewardUpdate(data.rewards ?? null);
    }
    if (
      refreshOnSuccess ||
      (refreshShellOnAccepted && data.submission?.status === "Accepted") ||
      data.countedForLearningAssignment ||
      data.learningAssignmentDetached
    ) {
      router.refresh();
    }
    } catch {
      if (mountedRef.current) {
        setFailure("unknown");
        setError("网络异常，未能确认提交结果。请先查看提交记录，避免重复提交。");
      }
    } finally {
      submitLock.current = false;
      if (mountedRef.current) setPending(false);
    }
  }

  // AppShell 的入场动画会让内容祖先保留 transform；挂到 body 后，
  // fixed 遮罩才能始终以当前视口为参照，不受工作区滚动影响。
  const acceptedPopup =
    showAcceptedPopup && typeof document !== "undefined"
      ? createPortal(
          <div
            aria-label="通过此题提示"
            aria-atomic="true"
            aria-live="polite"
            className="ac-success-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4"
            onClick={() => setShowAcceptedPopup(false)}
            role="status"
          >
            <div
              className="ac-success-pop relative max-h-[86vh] max-w-[86vw]"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                aria-label="关闭通过提示"
                className="hidden"
                onClick={() => setShowAcceptedPopup(false)}
                type="button"
              >
                关闭
              </button>
              {acceptedArtworkReady ? (
                <Image
                  alt="你通过了此题，恭喜"
                  className="max-h-[86vh] max-w-[86vw] object-contain"
                  height={1254}
                  onError={() => setAcceptedArtworkReady(false)}
                  src={AC_SUCCESS_IMAGE_SRC}
                  unoptimized
                  width={1254}
                />
              ) : (
                <div className="flex min-h-56 min-w-72 flex-col items-center justify-center border border-emerald-300 bg-white p-8 text-center shadow-2xl">
                  <span
                    aria-hidden="true"
                    className="flex size-16 items-center justify-center rounded-full bg-emerald-100 text-4xl font-black text-emerald-700"
                  >
                    ✓
                  </span>
                  <strong className="mt-4 text-3xl font-black text-emerald-700">
                    Accepted
                  </strong>
                  <span className="mt-2 text-sm font-bold text-ink-700">
                    恭喜你通过了此题
                  </span>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;
  const draftNote = (
    <p className={`text-xs font-semibold ${draftStatus === "error" ? "text-amber-800" : "text-ink-600"} ${workspace?.assistantTitle === undefined ? "mt-2" : ""}`} data-testid="draft-status" role="status">
      {draftStatus === "loading" ? "正在读取本机草稿…" : draftStatus === "ready" ? "输入后自动保存到本机" : draftStatus === "saved" ? "已保存到本机" : "本机草稿保存不可用，请复制保留当前内容。仍可正常提交。"}
    </p>
  );
  const submitButton = (
    <button
      className="btn btn-primary"
      ref={inspectExam}
      aria-expanded={shouldFinishExamAfterObjectiveSubmit ? showObjectiveExamConfirm : undefined}
      data-hand-in={shouldFinishExamAfterObjectiveSubmit || undefined}
      aria-busy={pending}
      disabled={invalid || showMissingConfirm || pending || submitCooldown.seconds > 0 || disabled || timeExpired || waitingForDraft || showObjectiveExamConfirm || Boolean(session?.oversized.length)}
      onClick={submit}
      type="button"
    >
      {pending ? <LoaderCircle className="ui-busy" aria-hidden size={16} /> : <SendHorizontal aria-hidden size={16} />}
      {pending ? "提交中" : submitCooldown.seconds ? `${submitCooldown.seconds} 秒后可提交` :
        shouldFinishExamAfterObjectiveSubmit ? "检查并交卷" : objective ? "提交本题答案" :
          examId !== undefined ? "提交本题代码" : "提交代码"}
    </button>
  );

  const editor = (
    <div className="mt-4 ws-editor-wrap">
      {draftStatus === "loading" ? (
        <div style={{ height: "min(44dvh, 460px)" }} />
      ) : objective ? (
        <ObjectiveAnswerCard
          ref={card}
          items={objectiveItems}
          storageKey={storageKey}
          value={code}
          onChange={editDraft}
          onQuestionChange={workspace?.selectQuestion}
          disabled={disabled || timeExpired || pending}
        />
      ) : (
        <CodeEditor
          key={storageKey}
          height="100%"
          language="cpp"
          value={code}
          onChange={editDraft}
          readOnly={disabled || timeExpired}
        />
      )}
    </div>
  );
  const submissionContent = result && (
    <div
      aria-live={objective ? "polite" : undefined}
      className="ws-submission scroll-mt-4"
      data-testid="submission-result"
    >
      {objective ? (
        <ObjectiveSubmissionBreakdown
          caseResults={result.caseResults ?? []}
          detailHref={`${detailHrefBase}/${result.id}`}
        />
      ) : (
        <ProgrammingSubmissionResult
          detailHref={`${detailHrefBase}/${result.id}`}
          passedCount={result.passedCount}
          runtimeMs={result.runtimeMs}
          status={result.status}
          totalCount={result.totalCount}
        />
      )}
      {learningAssignmentDetached ? (
        <p className="mt-3 border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-black text-amber-900">
          评测期间老师已将此题移出专项练习。本次提交已保留为普通练习，但不会计入任务进度。
        </p>
      ) : null}
    </div>
  );

  // The panel and the inline exam assistant must use the same request scope.
  const assistant = aiEnabled && !objective ? (
    <ProblemAiAssist
      key={storageKey}
      title={workspace?.assistantTitle}
      audience={draftContext.role === "student" ? "student" : "staff"}
      code={code}
      endpoint={aiEndpoint}
      examId={aiExamId ?? examId}
      initialCooldownSeconds={aiCooldownSeconds}
      problemId={problemId}
      studentId={aiStudentId}
    />
  ) : null;

  return (
    <>
      {assistant && (workspace?.assistantTitle !== undefined
        ? workspace.assistant && workspace.assistantOpened && createPortal(assistant, workspace.assistant)
        : <details className="surface p-3" onToggle={event => { if (event.currentTarget.open) setAiOpened(true); }}>
            <summary className="cursor-pointer text-sm font-bold text-steel">AI 学习助手</summary>
            {aiOpened && assistant}
          </details>
      )}
      <section className={`surface ws-form ${objective ? (objectiveCompact ? "p-4" : "p-5") : "ws-code"}`}>
      {objective && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-black">答题卡</h2>
          <span className="text-xs font-bold text-steel">共 {objectiveItems.length} 题</span>
        </div>
      )}
      {alternative ? (
        <div className="mt-3 rounded-xl border border-steel/20 bg-steel/5 p-3 text-sm" role="group" aria-label="历史提交与本机草稿">
          <p className="font-semibold text-ink-900" role="status">
            {alternative.action === "offer"
              ? alternative.localConflict ? "已保留本场考试的答案。本机另有一份不同的草稿，可以预览后再选。" : `当前草稿与历史提交 #${fromSubmissionId} 不同，已保留草稿。`
              : alternative.action === "undo"
                ? "已切换版本，可在离开本页前恢复原稿。"
                : "已恢复原草稿，可在离开本页前切回另一版本。"}
          </p>
          <details key={alternative.action} className="mt-2">
            <summary className="cursor-pointer font-semibold text-steel">
              {alternative.action === "offer" ? alternative.localConflict ? "预览本机草稿" : "预览历史提交" : alternative.action === "undo" ? "预览原草稿" : "预览另一版本"}
            </summary>
            <DraftComparison current={code} alternative={alternative.content} />
          </details>
          <div className="mt-2 flex flex-wrap gap-2">
            {alternative.action === "offer" && (
              <button className="btn btn-primary" type="button" onClick={() => {
                  if (alternative.localConflict) saveDraft(code);
                  setAlternative(null);
                }}>{alternative.localConflict ? "保留本场答案" : "继续当前草稿"}</button>
            )}
            <button className="btn btn-secondary" type="button" onClick={switchDraft} disabled={pending || disabled || timeExpired}>
              {alternative.action === "offer" ? alternative.localConflict ? "载入本机草稿" : "载入历史提交" : alternative.action === "undo" ? "撤销载入，恢复草稿" : "切回另一版本"}
            </button>
          </div>
        </div>
      ) : null}
      {objective && <>{editor}{draftNote}</>}
      {group && examGroups && <ExamSaveStatus group={group} groups={examGroups} />}
      {loadMessage ? (
        <p className="mt-3 border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">
          {loadMessage}
        </p>
      ) : null}
      {loadError ? (
        <p className="mt-3 border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
          {loadError}
        </p>
      ) : null}
      {objective ? (
        <WorkspaceActions>{submitButton}</WorkspaceActions>
      ) : (
        <ProblemRunPanel
          heading={<><h2>C++17 代码</h2>{draftNote}</>}
          editor={editor}
          firstSample={firstSample}
          submission={{
            ...submitted, error, failure, recordsHref, status: result?.status, content: submissionContent,
            label: countedForLearningAssignment ? "已计入专项练习" :
              learningAssignmentDetached ? "已移出专项练习" : result ? `#${result.id}` : "",
          }}
          code={code}
          disabled={disabled || timeExpired || waitingForDraft}
          disabledMessage={waitingForDraft ? "正在读取草稿" : disabledMessage ?? "考试已结束，不能继续试运行"}
          examId={examId}
          problemId={problemId}
          sampleCount={sampleCount}
          submitPending={pending}
        >
          {submitButton}
        </ProblemRunPanel>
      )}
      <WorkspaceActions>
      {groupError && <p className="text-sm font-bold text-rose-800" role="alert">{groupError}</p>}
      {showMissingConfirm && (
        <div className="rounded-md bg-amber-50 p-3 text-sm" role="group" aria-label="漏答确认"
          onKeyDown={event => {
            if (event.key === "Escape") {
              event.preventDefault();
              setShowMissingConfirm(false);
              card.current?.locateIncomplete();
            }
          }}>
          <p>还有 {answers?.missing.length} 题未答，空行将按未答提交。</p>
          <div className="mt-2 flex gap-2">
            <button type="button" ref={checkMissing} className="btn btn-secondary" onClick={() => {
              setShowMissingConfirm(false);
              card.current?.locateIncomplete();
            }}>检查漏答</button>
            <button type="button" className="btn btn-primary" disabled={invalid || pending || disabled} onClick={submitAnswer}>仍然提交</button>
          </div>
        </div>
      )}
      {showObjectiveExamConfirm ? (
        <div
          aria-label="确认提交答案并交卷"
          aria-describedby="exam-summary"
          onKeyDown={event => { if (event.key === "Escape") continueAnswering(); }}
          className="w-full rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
          role="group"
        >
          <h3 className="font-black">检查整卷{examEndsAt && !timeExpired ? " · 计时仍在继续" : ""}</h3>
          <ExamAnswerSummary groups={examGroups ?? []} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button ref={continueExam} className="btn btn-secondary w-full"
              disabled={pending} onClick={continueAnswering} type="button">
              继续作答
            </button>
            <button
              className="btn btn-danger w-full"
              disabled={invalid || pending || disabled || timeExpired || !session || Boolean(session.oversized.length)}
              onClick={() => { setShowObjectiveExamConfirm(false); void session?.handIn(); }}
              type="button"
            >
              <SendHorizontal size={16} aria-hidden />
              确认交整卷
            </button>
          </div>
        </div>
      ) : null}
      {session?.submitError && (
        <p className="mt-3 border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-800" role="alert">{session.submitError}</p>
      )}
      {objective && error ? (
        <p
          className={`mt-3 rounded-lg border px-3 py-2 text-sm font-semibold ${failure ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-700"}`}
          role="alert"
        >
          {error}
          {failure === "unknown" && recordsHref && <NavigationLink className="underline" href={recordsHref} pendingLabel="正在打开提交记录">查看本题提交记录</NavigationLink>}
        </p>
      ) : null}
      {objective && !error && (disabled || timeExpired) ? (
        <p className="mt-3 border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
          {disabledMessage ?? "考试已结束，不能继续提交"}
        </p>
      ) : null}
      {result?.status === "Accepted" && nextProblemHref && !learningAssignmentDetached && (
        <NavigationLink className="btn btn-secondary" href={nextProblemHref} pendingLabel="正在打开下一题">继续下一题</NavigationLink>
      )}
      </WorkspaceActions>
      {objective && result && (
        <WorkspaceFeedback title={result.status === "Accepted" ? "提交结果 · 已通过" : "提交结果 · 未通过"}>
          {submissionContent}
        </WorkspaceFeedback>
      )}
      {acceptedPopup}
      {enableRewards && examId === undefined && <RewardAfterAccepted key={problemId} problemId={problemId} suspended={pending || showAcceptedPopup} update={rewardUpdate} />}
      </section>
    </>
  );
}
