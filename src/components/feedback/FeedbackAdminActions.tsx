"use client";

import { ActionButton, ActionStatus } from "@/components/ActionButton";

import { useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FEEDBACK_LIMITS } from "@/lib/feedbackShared";

export function FeedbackAdminActions({ id, status }: { id: number; status: string }) {
  const router = useRouter();
  const [content, setContent] = useState("");
  const [pending, setPending] = useState<"reply" | "status" | null>(null);
  const [refreshing, startTransition] = useTransition();
  const sending = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function mutate(reply: boolean) {
    if (sending.current || refreshing) return;
    sending.current = true;
    setPending(reply ? "reply" : "status");
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/feedback/${id}${reply ? "/replies" : ""}`, {
        method: reply ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reply ? { content } : { status: status === "resolved" ? "pending" : "resolved" }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await response.json();
      if (!response.ok) { setError(data.error || "操作失败，请稍后重试"); return; }
      if (data.ok !== true) throw new Error("Missing receipt");
      if (reply) setContent("");
      setNotice(reply ? "回复已发送，反馈已标记为已处理。" : "处理状态已更新。");
      startTransition(() => router.refresh());
    } catch {
      setError("网络异常，填写内容已保留。请刷新核对是否已保存，再重试。");
    } finally {
      sending.current = false;
      setPending(null);
    }
  }

  return <section className="surface p-5 md:p-7" aria-labelledby="feedback-handle-title">
    <h2 id="feedback-handle-title" className="text-xl font-black">处理反馈</h2>
    <form className="mt-4" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void mutate(true); }}>
      <fieldset disabled={pending !== null || refreshing} className="min-w-0 space-y-4">
        <div>
          <label htmlFor="feedback-admin-reply" className="block text-sm font-bold text-ink-800">管理员回复</label>
          <textarea id="feedback-admin-reply" className="field mt-2 min-h-32 w-full resize-y" required maxLength={FEEDBACK_LIMITS.reply} value={content} onChange={(event) => setContent(event.target.value)} placeholder="说明处理结果，或提供解决方法" />
        </div>
        <div className="flex flex-wrap gap-3">
          <ActionButton type="submit" busy={pending === "reply"} busyLabel="正在回复">回复并标记已处理</ActionButton>
          <ActionButton variant="secondary" busy={pending === "status"} busyLabel="正在更新" onClick={() => void mutate(false)}>
            {status === "resolved" ? "重新打开" : "仅标记已处理"}
          </ActionButton>
        </div>
      </fieldset>
      {error && <ActionStatus state="warning">{error}</ActionStatus>}
      {notice && <ActionStatus state="success">{notice}</ActionStatus>}
    </form>
  </section>;
}
