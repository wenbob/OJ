"use client";

import { useEffect, useState } from "react";

// Each action honors its own server deadline. Do not keep a timer alive in
// the editor after the deadline or replay a submission on behalf of a user.
export function useJudgeCooldown() {
  const [deadline, setDeadline] = useState(0);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!deadline) return;
    let timer: number;
    const tick = () => {
      const ms = Math.max(0, deadline - Date.now());
      setSeconds(Math.ceil(ms / 1000));
      if (ms > 0) timer = window.setTimeout(tick, (ms % 1000) || 1000);
    };
    timer = window.setTimeout(tick, Math.max(0, Math.min(1000, deadline - Date.now())));
    return () => window.clearTimeout(timer);
  }, [deadline]);

  function start(value: unknown) {
    const duration = Number(value);
    if (!Number.isSafeInteger(duration) || duration <= 0 || duration > 3600) return;
    setSeconds(duration);
    setDeadline(Date.now() + duration * 1000);
  }

  return { seconds, start };
}
