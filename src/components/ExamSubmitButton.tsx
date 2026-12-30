"use client";

import { useExamAnswers } from "@/components/ExamAnswerSession";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ActionButton, ActionStatus } from "@/components/ActionButton";

export function ExamSubmitButton({ examId }: { examId: number }) {
  const router = useRouter();
  const session = useExamAnswers();
  const [posting, setPending] = useState(false);
  const [navigating, navigate] = useTransition();
  const lock = useRef(false);
  const pending = posting || navigating;
  const [error, setError] = useState("");

  async function submitExam() {
    if (!window.confirm("确认交卷吗？交卷后不能继续提交代码。")) return;

    if (lock.current || pending) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/api/exams/${examId}/submit?trigger=manual`,
        {
          method: "POST", signal: AbortSignal.timeout(30_000),
          body: session?.payload(true),
        },
      );
      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "交卷失败");
        return;
      }

      if (data.resultHref !== `/student/exams/${examId}/result`) {
        setError("暂时无法确认交卷结果，请留在本页核对。");
        return;
      }
      navigate(() => router.push(data.resultHref));
    } catch {
      setError("网络异常，未确认交卷结果。请留在本页，恢复连接后重试。");
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <div className="grid gap-2">
      <ActionButton variant="danger" busy={pending} busyLabel="交卷中" onClick={submitExam}>
        交卷
      </ActionButton>
      {error && <ActionStatus state="warning">{error}</ActionStatus>}
    </div>
  );
}
