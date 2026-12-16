"use client";

import { useLayoutEffect, useState, useSyncExternalStore, type SetStateAction } from "react";
import type { Pick } from "@/lib/archiveShared";
import { cleanSheet, emptySheet, encodeSheet, readSheet, trainingDraftKey, type TrainingSheet } from "@/lib/trainingDraft";

const subscribe = () => () => {};
const browser = () => true;
const server = () => false;
function load(key: string) {
  try {
    const sheet = readSheet(key ? localStorage.getItem(key) : null);
    return { key, sheet, dirty: false, warning: "", restored: sheet.selection.length > 0 };
  } catch {
    return { key, sheet: emptySheet(), dirty: false, warning: "无法读取本机草稿，请重新选题。", restored: false };
  }
}

export function useTrainingDraft(staffId: number | undefined, basePath: string, studentId: number) {
  const hydrated = useSyncExternalStore(subscribe, browser, server);
  const key = hydrated ? trainingDraftKey(staffId, basePath, studentId) : "";
  const [state, setState] = useState(() => load(key));
  if (state.key !== key) setState(load(key));
  const { sheet, dirty } = state;
  // A visit without edits must not erase a draft in another tab.
  useLayoutEffect(() => {
    if (!key || !dirty || key !== state.key) return;
    let warning = "";
    try {
      if (sheet.selection.length) localStorage.setItem(key, encodeSheet(sheet));
      else localStorage.removeItem(key);
    } catch {
      warning = "本机无法保存草稿，刷新会丢失本次修改。";
    }
    if (warning !== state.warning) {
      queueMicrotask(() => setState(s => s.key === key && s.sheet === sheet ? { ...s, warning } : s));
    }
  }, [key, sheet, dirty, state.key, state.warning]);

  function update(change: (prev: TrainingSheet) => TrainingSheet) {
    setState(s => s.key !== key || !key ? s : { ...s, sheet: change(s.sheet), dirty: true, restored: false });
  }
  function select(value: SetStateAction<Pick[]>) {
    update(s => cleanSheet(typeof value === "function" ? value(s.selection) : value, s.locks));
  }
  function toggleLock(id: string) {
    update(s => cleanSheet(s.selection, s.locks.includes(id) ? s.locks.filter(k => k !== id) : [...s.locks, id]));
  }
  return {
    selection: sheet.selection,
    select,
    draft: { ready: !!key && key === state.key, locks: sheet.locks, toggleLock, warning: state.warning, restored: state.restored },
  };
}
export type TrainingDraft = ReturnType<typeof useTrainingDraft>["draft"];
