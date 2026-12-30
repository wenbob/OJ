"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionButton } from "./ActionButton";

export function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const [failed, setFailed] = useState(false);
  async function logout() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", signal: AbortSignal.timeout(15_000) });
      if (!response.ok || !(await response.json())?.ok) throw new Error("Logout unconfirmed");
      router.replace("/login");
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <ActionButton variant="secondary" icon={<LogOut size={16} aria-hidden />}
      busy={pending} busyLabel="退出中" onClick={logout} aria-live="polite"
      title={failed ? "退出未确认，请重试" : undefined}>
      {failed ? "重试退出" : "退出"}
    </ActionButton>
  );
}
