"use client";

import { useEffect, useRef, useState } from "react";
import { pickKey, type Pick } from "@/lib/archiveShared";
import type { PracticeStudent } from "@/lib/objectivePracticeShared";
import { archiveUrl, requestData } from "./ArchiveTools";

export type TrainingRules = {
  operator: string;
  filters: Record<string, string>;
  locks: string[];
};
export function trainingHeaders(rules: TrainingRules) {
  return { "Content-Type": "application/json", "X-OJ-Staff": rules.operator };
}

export type IndividualRow = { studentId: number; items: Pick[] };

export function useIndividualPreview() {
  const [individual, setIndividual] = useState(false);
  const [progress, show] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function generate(studentId: number, selected: Pick[], extra: PracticeStudent[], rules: TrainingRules) {
    const request = new AbortController();
    controller.current = request;
    try {
      return await individualRows(studentId, selected, extra, rules, show, request.signal);
    } catch (err) {
      if (request.signal.aborted) throw new Error("已停止生成，本批未下发。");
      throw err;
    } finally {
      controller.current = null;
      show("");
    }
  }
  return { individual, setIndividual, progress, generate };
}

export function IndividualOption({ active, setActive, count, locked }: {
  active: boolean;
  setActive: (value: boolean) => void;
  count: number;
  locked: number;
}) {
  return (
    <div className="grid gap-1.5 rounded-lg border border-steel/20 bg-steel/5 p-3">
      <label className="flex cursor-pointer items-center gap-2 font-bold">
        <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />
        按每位学生的薄弱点分别组题
      </label>
      <p className="text-xs leading-5 text-ink-600">
        {active ? <>当前学生保留所选 {count} 题，其他学生共用锁定的 {locked} 题，其余按各自学情和当前筛选推荐。
          {locked === count && "全部已锁定，每个人将收到相同题目。"}
          {count > 10 && "分别组题每人最多 10 题，请减少题量。"}
        </> : "所有接收人共用上方题单。勾选后可逐人预览，确认前不会下发。"}
      </p>
    </div>
  );
}

export function objectiveSource({ submissionId, caseIndex, problemId, practiceId, position }: Pick) {
  return { submissionId, caseIndex, problemId, practiceId, position };
}

export async function individualRows(
  studentId: number,
  selected: Pick[],
  extra: PracticeStudent[],
  rules: TrainingRules,
  progress: (message: string) => void,
  signal: AbortSignal,
): Promise<IndividualRow[]> {
  if (!selected.length || selected.length > 10 || !extra.length || extra.length > 99)
    throw new Error("分别组题支持 2–100 名学生，每人 1–10 题。");
  const objective = !!selected[0].caseIndex;
  // Locks and mixed selections do not change the requested kind for open slots.
  const kind = rules.filters.type;
  const type = objective ? (kind === "choice" || kind === "judge" ? kind : "objective") : "programming";
  const locked = selected.filter(p => rules.locks.includes(pickKey(p))).map(pickKey);
  const rows = [{ studentId, items: selected }];
  const size = selected.length - locked.length;
  // Reuse the same ranking and staff checks, one student at a time. No writes
  // until the teacher has inspected every list and confirmed the complete batch.
  for (const student of extra) {
    signal.throwIfAborted();
    progress("正在组题 " + (rows.length + 1) + " / " + (extra.length + 1) + " · " + student.username);
    const { suggested } = size ? await requestData<{ suggested: Pick[] }>(
      archiveUrl("individual", student.id, { ...rules.filters, type, size, omit: JSON.stringify(locked) }),
      { signal, headers: trainingHeaders(rules) },
    ) : { suggested: [] };
    if (suggested.length < size) {
      throw new Error(student.username + " 只有 " + (locked.length + suggested.length) + " 道可用题，目标 " +
        selected.length + " 道。请放宽条件、减少题量或调整接收人，本批未下发。");
    }
    let next = 0;
    const items = selected.map(p => locked.includes(pickKey(p))
      // A common item comes from the bank, never another student's attempt.
      ? { ...p, submissionId: 0, practiceId: undefined, position: undefined, reason: "统一锁定" }
      : suggested[next++]);
    rows.push({ studentId: student.id, items });
  }
  return rows;
}
