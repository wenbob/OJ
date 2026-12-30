"use client";

import { useLayoutEffect, useRef, useState } from "react";

export function useManagementEditor(initiallyOpen = false) {
  const [open, setOpen] = useState(initiallyOpen);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const scroll = useRef(0);

  function show(button: HTMLElement) {
    opener.current = button;
    scroll.current = window.scrollY;
    setOpen(true);
  }

  useLayoutEffect(() => {
    if (open) {
      panel.current?.scrollIntoView({ block: "start" });
      panel.current?.querySelector<HTMLElement>("input:not([type=hidden]),textarea")?.focus({ preventScroll: true });
    } else if (opener.current) {
      const trigger = opener.current;
      opener.current = null;
      window.scrollTo({ top: scroll.current, behavior: "instant" });
      trigger.focus({ preventScroll: true });
    }
  }, [open]);

  return { open, panel, show, hide: () => setOpen(false) };
}
