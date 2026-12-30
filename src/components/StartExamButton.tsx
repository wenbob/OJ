"use client";

import { NavigationLink } from "@/components/NavigationLink";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ActionButton, ActionStatus } from "@/components/ActionButton";

export function StartExamButton({
  examId,
  initialStatus,
}: {
  examId: number;
  initialStatus?: string;
}) {
  const router = useRouter();
  const [posting, setPending] = useState(false);
  const [navigating, navigate] = useTransition();
  const lock = useRef(false);
  const pending = posting || navigating;
  const [error, setError] = useState("");

  if (initialStatus === "submitted" || initialStatus === "expired") {
    return (
      <NavigationLink className="btn btn-primary" href={`/student/exams/${examId}/result`}>
        查看结果
      </NavigationLink>
    );
  }

  async function startExam() {
    if (lock.current || pending) return;
    lock.current = true;
    setPending(true);
    setError("");

    try {
      const response = await fetch(`/api/exams/${examId}/start`, {
        method: "POST", signal: AbortSignal.timeout(30_000),
      });
      const data = await response.json();

      if (!response.ok) {
        if (data.resultHref === `/student/exams/${examId}/result`) {
          navigate(() => router.push(data.resultHref));
          return;
        }
        setError(data.error ?? "开始考试失败");
        return;
      }

      if (data.redirectTo !== `/student/exams/${examId}/take`) {
        setError("暂时无法确认开考状态，请先核对考试列表。");
        return;
      }
      navigate(() => router.push(data.redirectTo));
    } catch {
      setError("网络异常，无法开始考试，请检查连接后重试");
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <div className="grid gap-2">
      <ActionButton busy={pending} busyLabel="正在进入" onClick={startExam}>
        {initialStatus === "in_progress" ? "继续考试" : "开始考试"}
      </ActionButton>
      {error && <ActionStatus state="warning">{error}</ActionStatus>}
    </div>
  );
}
