"use client";

import { useEffect, useState } from "react";

const change = "oj:programming-ai-cooldown";

export function useAiCooldown(accountId: number | undefined, audience: "student" | "staff") {
  const key = accountId ? `oj-ai-cooldown:${audience}-${accountId}:programming` : null;
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!key) return;
    function sync() {
      try {
        const value = Number(localStorage.getItem(key!));
        const current = Date.now();
        if (value > current && value <= current + 600_000) {
          setNow(current);
          setUntil(value);
        }
      } catch { /* The server always checks actual usage. */ }
    }
    function onStorage(event: StorageEvent) {
      if (event.key === key) sync();
    }
    const frame = requestAnimationFrame(sync);
    window.addEventListener("storage", onStorage);
    window.addEventListener(change, sync);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(change, sync);
    };
  }, [key]);

  useEffect(() => {
    if (until <= Date.now()) return;
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      if (current < until) timer = window.setTimeout(tick, (until - current) % 1000 || 1000);
      else document.removeEventListener("visibilitychange", tick);
    };
    timer = window.setTimeout(tick, Math.min(1000, until - Date.now()));
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [until]);

  function startCooldown(seconds: number, shared = true) {
    if (!Number.isInteger(seconds) || seconds <= 0 || seconds > 600) return;
    const current = Date.now();
    const end = current + seconds * 1_000;
    setNow(current);
    setUntil(end);
    if (key && shared) {
      try {
        localStorage.setItem(key, String(end));
        // The storage event only fires in other tabs.
        window.dispatchEvent(new Event(change));
      } catch { /* Keep this countdown in memory if storage is unavailable. */ }
    }
  }
  return { remainingSeconds: Math.max(0, Math.ceil((until - now) / 1_000)), hasCooldown: until > 0, startCooldown };
}

export function cooldownRemaining(data: {
  remainingCooldownSeconds?: number;
  cooldownSeconds?: number;
  retryAfterSeconds?: number;
}) {
  const value = data.remainingCooldownSeconds ?? data.cooldownSeconds ?? data.retryAfterSeconds;
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 600 ? value : 0;
}
