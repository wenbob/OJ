"use client";

import {
  BookOpen,
  ArrowUp,
  BrainCircuit,
  CircleHelp,
  Eraser,
  Lightbulb,
  ScanSearch,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AiAssistMode } from "@/lib/aiAssist";
import { practiceTopics, readingFocus } from "@/lib/practiceFollowUp";
import { describePracticeRevision } from "@/lib/practiceRevision";
import {
  appendAiChatExchange,
  AI_CHAT_QUICK_PROMPTS,
  createAiChatClientId,
  createAiChatStorageKey,
  readStoredAiChatState,
  serializeAiChatState,
  toAiChatHistory,
  type AiChatMessage,
} from "@/lib/aiChat";
import { readAiAssistEventStream } from "@/lib/aiAssistStream";
import { cooldownRemaining, useAiCooldown } from "./useAiCooldown";

type FollowUp = {
  mode: AiAssistMode;
  text: string;
  conversationId: string;
  requestId: string;
  version: number;
};

const AI_CHAT_MAX_QUESTION_CHARS = 300;

export function ProblemAiAssist({
  audience,
  code,
  title,
  endpoint = "/api/ai/problem-assist",
  examId,
  initialCooldownSeconds,
  problemId,
  studentId,
}: {
  audience: "student" | "staff";
  code: string;
  title?: string;
  endpoint?: string;
  examId?: number;
  initialCooldownSeconds?: number;
  problemId: number;
  studentId?: number;
}) {
  const practice = title !== undefined;
  const storageKey = createAiChatStorageKey({ examId, problemId, studentId });
  const { startCooldown, remainingSeconds } = useAiCooldown(practice ? studentId : undefined, audience);
  // Keep version stamps in memory only. Never put draft text or a code hash into chat storage.
  const [draft, setDraft] = useState({ code, version: 0 });
  if (draft.code !== code) setDraft({ code, version: draft.version + 1 });
  const [latest, setLatest] = useState<FollowUp | null>(null);
  const [retry, setRetry] = useState<FollowUp | null>(null);
  const chatLog = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  // Count only exchanges about the current draft. Keep one local comparison
  // baseline in memory, never in chat storage or the request body.
  const context = useRef<{
    version: number;
    exchanges: number;
    lastHelp?: { code: string; topics: string[] };
  }>({ version: 0, exchanges: 0 });
  const [conversationId, setConversationId] = useState("");
  const [loadedStorageKey, setLoadedStorageKey] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState("");
  const [streamingAdvice, setStreamingAdvice] = useState("");
  const [streamStatus, setStreamStatus] = useState("");
  const [configuredCooldownSeconds, setConfiguredCooldownSeconds] = useState(
    initialCooldownSeconds ?? 0,
  );
  // This position belongs to the mounted conversation only. Do not write
  // transient reading state to shared draft or chat storage.
  const reading = useRef({ follow: true, top: 0 });

  const disabled = pending || remainingSeconds > 0 || loadedStorageKey !== storageKey;
  const changed = latest && latest.mode !== "overview" && latest.version !== draft.version;
  const hasChat = messages.length > 0 || pending;

  function rememberPosition() {
    const log = chatLog.current;
    if (!log?.clientHeight) return;
    reading.current = {
      follow: log.scrollHeight - log.clientHeight - log.scrollTop <= 24,
      top: log.scrollTop,
    };
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      context.current = { version: 0, exchanges: 0 };
      setLatest(null);
      setRetry(null);
      if (!storageKey) {
        setMessages([]);
        setConversationId("");
        setLoadedStorageKey(null);
        return;
      }

      let raw = null;
      try { raw = window.localStorage.getItem(storageKey); } catch { /* Memory-only chat. */ }
      const stored = readStoredAiChatState(raw);
      setMessages(stored.messages);
      setConversationId(stored.conversationId);
      setLoadedStorageKey(storageKey);
      setQuestion("");
      setError("");
    });

    return () => window.cancelAnimationFrame(frame);
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey || loadedStorageKey !== storageKey || !conversationId) return;
    try {
      window.localStorage.setItem(storageKey, serializeAiChatState({ conversationId, messages }));
    } catch { /* Storage denied or full. Keep the current conversation in memory. */ }
  }, [conversationId, loadedStorageKey, messages, storageKey]);

  useEffect(() => {
    const log = chatLog.current;
    if (!log) return;
    // Hidden tabs have zero height. Only restore the log, never move the
    // whole page or Monaco when a response finishes in the background.
    const observer = new ResizeObserver(() => {
      if (log.clientHeight) log.scrollTop = reading.current.follow ? log.scrollHeight : reading.current.top;
    });
    observer.observe(log);
    return () => observer.disconnect();
  }, [hasChat, practice]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const log = chatLog.current;
      if (log?.clientHeight && reading.current.follow) log.scrollTop = log.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, pending, streamingAdvice, streamStatus]);

  async function ask(mode: AiAssistMode) {
    if (disabled) return;
    const userText = mode === "question" ? question.trim() : AI_CHAT_QUICK_PROMPTS[mode];
    if (!userText) {
      setError("请先写下你对这道题的疑问。");
      return;
    }

    reading.current.follow = true;
    setError("");
    setPending(true);
    setPendingPrompt(userText);
    setStreamingAdvice("");
    setStreamStatus("AI 已收到问题，正在准备思考……");
    // Repeating the same action after a lost stream reuses the original request.
    const attempt: FollowUp = retry && retry.mode === mode && retry.version === draft.version &&
      retry.text === userText ? retry : {
        mode, text: userText, version: draft.version,
        requestId: createAiChatClientId(),
        conversationId: conversationId || createAiChatClientId(),
      };
    const { requestId } = attempt;
    setRetry(null);

    try {
      const { version, exchanges, lastHelp } = context.current;
      const focus = practice && mode === "overview" ? readingFocus(messages) : undefined;
      const guided = practice && (mode === "next_step" || mode === "code_review");
      const editing = guided && lastHelp && lastHelp.code !== code ? lastHelp : undefined;
      const recent = version === draft.version && exchanges ? messages.slice(-2 * exchanges) : [];
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Accept: "text/event-stream",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: mode === "overview" ? undefined : code,
          conversationId: attempt.conversationId,
          examId,
          reread: focus && focus !== "task" ? true : undefined,
          readingCheck: focus === "check" || undefined,
          editorChange: editing ? describePracticeRevision(editing.code, code) : undefined,
          earlierTopics: editing?.topics.length ? editing.topics : undefined,
          history: mode === "overview" ? [] : toAiChatHistory(practice ? recent : messages),
          mode,
          problemId,
          question: mode === "question" ? userText : undefined,
          requestId,
          stream: true,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (typeof data?.conversationId === "string" && data.conversationId) {
          setConversationId(data.conversationId);
        }
        const wait = cooldownRemaining(data ?? {});
        if (wait) startCooldown(wait);
        else if (response.status === 429 && data?.retryAfterSeconds > 0) {
          // A busy service should pause this panel, not start an account-wide cooldown.
          startCooldown(cooldownRemaining({ retryAfterSeconds: data.retryAfterSeconds }), false);
        }
        if (practice && response.status === 409 && data?.requestId === requestId) setRetry(attempt);
        const fallbackMessage =
          response.status === 504
            ? "AI 思考时间较长，请稍后再试。"
            : response.status === 502
              ? "AI 这次没有完成回答，请稍后再试。"
              : "AI 请求失败，请稍后再试。";
        setError(
          typeof data?.error === "string" && data.error.trim()
            ? data.error
            : fallbackMessage,
        );
        return;
      }

      let advice = "";
      let cached = false;
      let responseCooldownSeconds = 0;
      let remaining: number | undefined;
      let streamCompleted = false;
      let streamError: {
        cooldownSeconds: number;
        remainingCooldownSeconds?: number;
        error: string;
        status: number;
      } | null = null;
      const contentType = response.headers.get("content-type") || "";

      if (contentType.includes("text/event-stream") && response.body) {
        await readAiAssistEventStream(response.body, (event) => {
          if (event.event === "status") {
            setStreamStatus(event.data.message);
          } else if (event.event === "chunk") {
            advice += event.data.text;
            setStreamingAdvice(advice);
          } else if (event.event === "done") {
            cached = event.data.cached;
            responseCooldownSeconds = event.data.cooldownSeconds;
            remaining = event.data.remainingCooldownSeconds;
            streamCompleted = true;
            setConversationId(event.data.conversationId);
          } else if (event.event === "error") {
            streamError = {
              cooldownSeconds: event.data.cooldownSeconds,
              remainingCooldownSeconds: event.data.remainingCooldownSeconds,
              error: event.data.error,
              status: event.data.status,
            };
            setConversationId(event.data.conversationId);
          }
        });
        if (!streamCompleted && !streamError) {
          if (practice) setRetry(attempt);
          streamError = {
            cooldownSeconds: 0,
            error: "连接中断，请再点一次刚才的按钮。",
            status: 502,
          };
        }
      } else {
        const data = await response.json().catch(() => null);
        advice = typeof data?.advice === "string" ? data.advice : "";
        cached = Boolean(data?.cached);
        responseCooldownSeconds = Number(data?.cooldownSeconds) || 0;
        remaining = data?.remainingCooldownSeconds;
        if (typeof data?.conversationId === "string" && data.conversationId) {
          setConversationId(data.conversationId);
        }
      }

      if (streamError) {
        const failure = streamError as NonNullable<typeof streamError>;
        startCooldown(cooldownRemaining(failure));
        setError(failure.error || "AI 请求失败，请稍后再试。");
        return;
      }

      advice = advice.trim();
      if (!advice) {
        setError("AI 这次没有返回清楚的提示，请稍后再试。");
        return;
      }

      const createdAt = Date.now();
      if (practice) {
        context.current = {
          version: attempt.version,
          exchanges: (version === attempt.version ? exchanges : 0) + 1,
          lastHelp: guided ? { code, topics: practiceTopics(advice) } : lastHelp,
        };
      }
      setLatest(attempt);
      setMessages((current) =>
        appendAiChatExchange(
          current,
          {
            id: `user-${createdAt}-${Math.random()}`,
            role: "user",
            content: userText,
            createdAt,
          },
          {
            id: requestId,
            role: "assistant",
            content: advice,
            createdAt: createdAt + 1,
          },
        ),
      );
      if (mode === "question") {
        setQuestion(current => current.trim() === userText ? "" : current);
      }
      if (!cached && responseCooldownSeconds > 0) {
        setConfiguredCooldownSeconds(responseCooldownSeconds);
        startCooldown(cooldownRemaining({ cooldownSeconds: responseCooldownSeconds, remainingCooldownSeconds: remaining }));
      }
    } catch {
      if (practice) setRetry(attempt);
      setError(practice ? "网络连接中断，再点一次刚才的按钮可恢复回复。" : "网络异常，请稍后再试。");
    } finally {
      setPending(false);
      setPendingPrompt("");
      setStreamingAdvice("");
      setStreamStatus("");
    }
  }

  function clearChat() {
    if (
      messages.length > 0 &&
      !window.confirm(
        audience === "staff" ? "确定清空当前面板的对话吗？" : "确定清空当前面板吗？老师端已经保存的辅导记录会继续保留。",
      )
    ) {
      return;
    }
    reading.current = { follow: true, top: 0 };
    context.current = { version: 0, exchanges: 0 };
    setMessages([]);
    setConversationId(createAiChatClientId());
    setError("");
    setRetry(null);
    setLatest(null);
    if (storageKey) {
      try { window.localStorage.removeItem(storageKey); } catch { /* Memory-only chat. */ }
    }
  }

  if (practice) {
    return (
      <section className="ai-desk" aria-label="AI 学习助手">
        <header>
          <h2 className="sr-only">AI 学习助手</h2>
          <span className="ai-desk-topic" title={title}><BookOpen size={17} /><strong>{title}</strong></span>
          {messages.length > 0 && (
            <button type="button" disabled={pending} onClick={clearChat}>
              <Eraser size={15} />清空对话
            </button>
          )}
        </header>
        <div ref={chatLog} onScroll={rememberPosition} role="log" aria-label="本题对话" aria-live="polite" aria-busy={pending} className="ai-desk-log"
          tabIndex={hasChat ? 0 : -1}>
          {!hasChat && (
            <div className="ai-desk-welcome">
              <span><Lightbulb size={34} strokeWidth={1.6} /></span>
              <p>这道题，哪里卡住了？</p>
              <small>选一个方向，或者用自己的话问我。</small>
            </div>
          )}
          {messages.map((message, index) => (
            <div className="ai-desk-turn" key={message.id} data-speaker={message.role}>
              {message.role === "assistant" && <span className="ai-desk-author">AI</span>}
              <p>{message.content}</p>
              {index === messages.length - 1 && changed && (
                <small>代码已修改，这条回复针对修改前的版本。</small>
              )}
            </div>
          ))}
          {pending && (
            <>
              <div className="ai-desk-turn ai-reply-in" data-speaker="user"><p>{pendingPrompt}</p></div>
              <div className="ai-desk-turn ai-reply-in" data-speaker="assistant">
                <span className="ai-desk-author">AI</span>
                {streamingAdvice ? <p className="ai-stream">{streamingAdvice}</p> : <small>{streamStatus || "正在阅读题目…"}</small>}
              </div>
            </>
          )}
        </div>
        <div className="ai-desk-controls">
          {error && <p role="alert">{error}</p>}
          <div className="ai-desk-actions" role="group" aria-label="AI 辅助功能">
            <button type="button" disabled={disabled} onClick={() => ask("overview")}><BookOpen />理解题目</button>
            <button type="button" disabled={disabled} onClick={() => ask("next_step")}><Lightbulb />下一步提示</button>
            <button type="button" disabled={disabled} onClick={() => ask("code_review")}><ScanSearch />检查当前代码</button>
          </div>
          <div className="ai-desk-input">
            <textarea aria-label="向 AI 询问当前题目" rows={2} disabled={pending}
              placeholder="写下你的疑问…" maxLength={AI_CHAT_MAX_QUESTION_CHARS}
              value={question} onChange={event => setQuestion(event.target.value)}
              onKeyDown={event => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void ask("question");
                }
              }}
            />
            <button type="button" onClick={() => ask("question")} disabled={disabled || !question.trim()}
              aria-label="发送当前题目的问题"><ArrowUp size={21} /></button>
          </div>
          <div className="ai-desk-meta" aria-live="polite">
            <span>{remainingSeconds > 0 ? remainingSeconds + " 秒后可继续提问" : ""}</span>
            <span>{question.length > 0 && question.length + " / " + AI_CHAT_MAX_QUESTION_CHARS}</span>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="surface border-indigo-200 bg-indigo-50/80 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-indigo-600">
            AI Learning Coach
          </p>
          <h3 className="mt-1 flex items-center gap-2 font-black text-indigo-950">
            <BrainCircuit size={18} />
            AI 学习助手
          </h3>
          <p className="mt-1 text-xs font-semibold leading-5 text-indigo-800">
            只辅导当前题目，结合你的最新代码给提示，不直接写答案。
          </p>
        </div>
        {messages.length > 0 ? (
          <button
            className="inline-flex items-center gap-1 text-xs font-black text-indigo-700 hover:text-indigo-950"
            disabled={pending}
            onClick={clearChat}
            type="button"
          >
            <Eraser size={14} />
            清空对话
          </button>
        ) : null}
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <QuickButton
          disabled={disabled}
          icon={<CircleHelp size={15} />}
          label="理解题目"
          onClick={() => ask("overview")}
        />
        <QuickButton
          disabled={disabled}
          icon={<Lightbulb size={15} />}
          label="下一步提示"
          onClick={() => ask("next_step")}
        />
        <QuickButton
          disabled={disabled}
          icon={<ScanSearch size={15} />}
          label="检查当前代码"
          onClick={() => ask("code_review")}
        />
      </div>

      {messages.length > 0 || pending ? (
        <div
          ref={chatLog}
          onScroll={rememberPosition}
          aria-busy={pending}
          aria-live="polite"
          className="mt-4 max-h-80 space-y-3 overflow-y-auto overscroll-contain border border-indigo-200 bg-white/80 p-3 [overflow-anchor:none]"
        >
          {messages.map((message) => (
            <article
              className={`max-w-[92%] border p-3 text-sm font-semibold leading-6 ${
                message.role === "user"
                  ? "ml-auto border-steel/20 bg-steel/10 text-ink-900"
                  : "border-indigo-200 bg-white text-ink-800"
              }`}
              key={message.id}
            >
              <p className="mb-1 text-[10px] font-black uppercase tracking-[0.12em] text-ink-500">
                {message.role === "user" ? "我的问题" : "AI 提示"}
              </p>
              <p className="whitespace-pre-wrap">{message.content}</p>
            </article>
          ))}
          {pending ? (
            <>
              <article className="ml-auto max-w-[92%] border border-steel/20 bg-steel/10 p-3 text-sm font-semibold leading-6 text-ink-900">
                <p className="mb-1 text-[10px] font-black uppercase tracking-[0.12em] text-ink-500">
                  我的问题
                </p>
                <p>{pendingPrompt}</p>
              </article>
              {streamingAdvice ? (
                <article className="max-w-[92%] border border-indigo-200 bg-white p-3 text-sm font-semibold leading-6 text-ink-800">
                  <p className="mb-1 text-[10px] font-black uppercase tracking-[0.12em] text-ink-500">
                    AI 提示 · 正在回复
                  </p>
                  <p className="whitespace-pre-wrap">
                    {streamingAdvice}
                    <span
                      aria-hidden="true"
                      className="ml-1 inline-block h-4 w-0.5 animate-pulse bg-indigo-500 align-middle"
                    />
                  </p>
                </article>
              ) : null}
              <div className="border border-indigo-200 bg-indigo-50 p-3 text-xs font-bold leading-5 text-indigo-800">
                <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-indigo-500" />
                {streamStatus || "AI 正在结合题目和你的代码思考……"}
              </div>
            </>
          ) : null}
        </div>
      ) : (
        <div className="mt-4 border border-dashed border-indigo-200 bg-white/60 px-3 py-4 text-center text-xs font-semibold leading-5 text-indigo-800">
          不知道怎么开始时，先点“理解题目”；写到一半卡住时，可以点“下一步提示”。
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <textarea
          aria-label="向 AI 询问当前题目"
          className="field min-h-20 min-w-0 flex-1 resize-y text-sm leading-6"
          disabled={pending}
          maxLength={AI_CHAT_MAX_QUESTION_CHARS}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
              event.preventDefault();
              if (!disabled) void ask("question");
            }
          }}
          placeholder="只问当前题目，例如：我写到这里了，下一步应该先检查什么？"
          value={question}
        />
        <button
          aria-label="发送当前题目的问题"
          className="btn btn-primary self-stretch px-4"
          disabled={disabled || !question.trim()}
          onClick={() => ask("question")}
          type="button"
        >
          <ArrowUp size={17} />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-indigo-700">
        <span>{question.length}/{AI_CHAT_MAX_QUESTION_CHARS} 字</span>
        {remainingSeconds > 0 ? (
          <span aria-live="polite">请 {remainingSeconds} 秒后再使用 AI</span>
        ) : (
          <span>
            {configuredCooldownSeconds > 0
              ? `每次使用间隔 ${configuredCooldownSeconds} 秒`
              : "使用间隔由管理员设置"}
          </span>
        )}
      </div>

      {error ? (
        <p
          className="mt-3 border border-rose-200 bg-white px-3 py-2 text-sm font-semibold text-rose-700"
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </section>
  );
}

function QuickButton({
  disabled,
  icon,
  label,
  onClick,
}: {
  disabled: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      className="inline-flex min-h-10 items-center justify-center gap-2 border border-indigo-200 bg-white px-3 py-2 text-xs font-black text-indigo-900 transition hover:-translate-y-0.5 hover:border-indigo-400 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {icon}
      {label}
    </button>
  );
}
