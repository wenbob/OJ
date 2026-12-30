"use client";

import { Check, Copy, LoaderCircle, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "@/lib/copyToClipboard";

type CopyCodeButtonProps = {
  code?: string;
  getText?: () => string;
  endpoint?: string;
  className?: string;
  idleLabel?: string;
  ariaLabel?: string;
};

export function CopyCodeButton({
  code, getText,
  endpoint,
  className = "btn btn-secondary px-3 py-2 text-sm whitespace-nowrap",
  idleLabel = "复制代码",
  ariaLabel,
}: CopyCodeButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "error" | "loading">(
    "idle",
  );

  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copyCode() {
    if (status === "loading") return;
    window.clearTimeout(timer.current);
    setStatus("loading");

    try {
      let nextCode = getText?.() ?? code;

      if (!nextCode && endpoint) {
        const response = await fetch(endpoint, { signal: AbortSignal.timeout(15_000) });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error ?? "获取代码失败");
        }
        nextCode = data.submission?.code;
      }

      if (!nextCode) {
        throw new Error("没有可复制的代码");
      }

      await copyToClipboard(nextCode);
      setStatus("copied");
      timer.current = window.setTimeout(() => setStatus("idle"), 1200);
    } catch {
      setStatus("error");
      timer.current = window.setTimeout(() => setStatus("idle"), 2400);
    }
  }

  const label =
    status === "loading"
      ? "复制中"
      : status === "copied"
        ? "已复制"
        : status === "error"
          ? "复制失败"
          : idleLabel;

  const Icon = { idle: Copy, loading: LoaderCircle, copied: Check, error: TriangleAlert }[status];
  return (
    <button aria-label={status === "idle" ? ariaLabel : label} className={`copy-action ${className}`}
      aria-live="polite" aria-busy={status === "loading"} data-result={status}
      disabled={status === "loading"} title={status === "error" ? "请选中文字手动复制" : undefined}
      onClick={copyCode} type="button">
      <Icon aria-hidden size={15} className={status === "loading" ? "ui-busy" : undefined} />
      <span className="copy-label" data-width={idleLabel}>{label}</span>
    </button>
  );
}
