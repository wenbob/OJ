"use client";

import { LogIn } from "lucide-react";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useRef, useState, useTransition } from "react";
import { ActionButton, ActionStatus } from "@/components/ActionButton";

export function LoginForm({ reason }: { reason?: string }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [posting, setPending] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const pending = posting || navigating;

  const sending = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || pending) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "登录失败，请稍后再试。");
        return;
      }
      if (!["/student", "/teacher", "/admin"].includes(data?.redirectTo)) {
        setError("未能确认登录状态，请刷新页面核对。");
        return;
      }
      startNavigation(() => router.replace(data.redirectTo));
    } catch {
      setError("连接中断，请检查网络后重试。");
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return (
    <form className="mt-8 grid gap-5" onSubmit={submit}>
      {reason ? (
        <p className="border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900" role="status">
          {reason === "session_replaced"
            ? "该账号已在其他设备登录，请重新登录。"
            : "登录状态已失效，请重新登录。"}
        </p>
      ) : null}
      <label className="grid gap-2 text-sm font-bold text-ink-800">
        用户名
        <input
          className="field"
          required
          disabled={pending}
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
      </label>
      <label className="grid gap-2 text-sm font-bold text-ink-800">
        密码
        <input
          className="field"
          required
          disabled={pending}
          autoComplete="current-password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      {error && <ActionStatus state="error">{error}</ActionStatus>}
      <ActionButton className="w-full" type="submit" icon={<LogIn size={16} aria-hidden />}
        busy={pending} busyLabel="登录中">登录</ActionButton>
    </form>
  );
}
