"use client";

import { useState } from "react";
import Link from "next/link";
import {
  archiveTime,
  reasonOptions,
  outcome,
  sourceLabels,
  type ArchiveAttempt,
  type ArchiveRow,
  type HistoryResult,
} from "@/lib/archiveShared";
import type { compareCode } from "@/lib/learningTraining";
import { UiBadge } from "./UiBadge";
import { archiveUrl, Choice, levels, Pager, requestData, useArchive } from "./ArchiveTools";
type Props = { studentId: number; row: ArchiveRow; basePath: string; onNoteSaved?: () => void };
export function AttemptTimeline({ studentId, row, basePath, onNoteSaved }: Props) {
  const [page, setPage] = useState(1);
  const [left, setLeft] = useState(0),
    [right, setRight] = useState(0);
  const { data, status, reload } = useArchive<HistoryResult>(
    archiveUrl("history", studentId, { problemId: row.problemId, anchor: row.anchor, page }),
    { keepWhileReloading: true },
  );
  const programming = row.kind === "programming";
  const staff = basePath !== "/student";
  const a = left || data?.failedId || data?.firstId;
  const b = right || data?.acceptedId || (data?.latestId === a ? data?.firstId : data?.latestId);
  return (
    <section className="grid min-w-0 gap-4 border-t border-steel/20 bg-white/50 p-3 sm:p-5">
      {status}
      {data && (
        <>
          <h3 className="font-black text-ink-950">作答轨迹 · 共 {data.count} 次</h3>
          {data.stem && (
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words bg-white p-3 text-sm">
              {data.stem}
            </pre>
          )}
          {programming && a && b ? (
            <CodeReview studentId={studentId} problemId={row.problemId} left={a} right={b} />
          ) : null}
          <ol className="divide-y divide-ink-950/10">
            {data.attempts.map((attempt) => (
              <li key={attempt.anchor} className="grid min-w-0 gap-2 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <time>{archiveTime(attempt.at)}</time>
                  <span>
                    {sourceLabels[attempt.source]} · {attempt.stage ? levels[attempt.stage] : "阶段未标注"}
                  </span>
                  <UiBadge tone={attempt.status === "Accepted" ? "success" : "warning"}>
                    {outcome(attempt.status)}
                  </UiBadge>
                  {programming ? (
                    <span>
                      通过 {attempt.passed}/{attempt.total} 个测试点
                    </span>
                  ) : (
                    <span className="break-all">作答 {attempt.response || "—"}</span>
                  )}
                </div>
                {!!attempt.submissionId && (
                  <div className="flex flex-wrap gap-4 text-xs font-bold text-steel">
                    <Link href={`${basePath}/submissions/${attempt.submissionId}`} target="_blank">
                      提交 #{attempt.submissionId} ↗
                    </Link>
                    {programming && (
                      <>
                        <button onClick={() => setLeft(attempt.submissionId)}>设为左侧版本</button>
                        <button onClick={() => setRight(attempt.submissionId)}>设为右侧版本</button>
                      </>
                    )}
                  </div>
                )}
                {attempt.notes.map((n, i) => (
                  <p className="break-words bg-stone-100 p-2" key={i}>
                    <b>
                      {n.kind === "diagnosis" ? "教师确认" : "学生反思"} · {n.reason}
                    </b>{" "}
                    {n.note}
                  </p>
                ))}
                {!!attempt.submissionId && !["Accepted", "missing"].includes(attempt.status) && (
                  <Observation {...{ attempt, studentId, staff }} item={row.item} reload={() => {
                    reload();
                    onNoteSaved?.();
                  }} />
                )}
              </li>
            ))}
          </ol>
          <Pager page={page} pages={Math.ceil(data.count / 20)} change={setPage} />
        </>
      )}
    </section>
  );
}
function Observation({
  attempt,
  studentId,
  item,
  staff,
  reload,
}: {
  attempt: ArchiveAttempt;
  studentId: number;
  item: number;
  staff: boolean;
  reload: () => void;
}) {
  const mine = attempt.notes.find((n) => n.mine && n.kind === (staff ? "diagnosis" : "reflection"));
  const [reason, setReason] = useState(mine?.reason ?? ""),
    [note, setNote] = useState(mine?.note ?? "");
  const [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  async function save() {
    setSaving(true);
    setError("");
    try {
      await requestData(archiveUrl("note", studentId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId: attempt.submissionId, item, note, reason }),
      });
      reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <details>
      <summary className="cursor-pointer font-bold text-steel">{staff ? "标注错因" : "写下反思"}</summary>
      <div className="mt-2 grid gap-2">
        <p className="text-xs">
          {staff ? "教师与管理员可见，学生看不到这条备注。" : "反思对老师和管理员可见，请勿填写隐私信息。"}
        </p>
        <fieldset disabled={saving} className="grid min-w-0 gap-2">
          <Choice
            label="错因"
            options={Object.fromEntries(reasonOptions.map((v) => [v, v]))}
            value={reason}
            onChange={setReason}
            all="请选择"
          />
          <textarea
            aria-label="补充说明"
            className="field"
            maxLength={600}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="当时的思路、卡住的步骤或下次要检查的地方"
          />
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button className="btn btn-primary justify-self-start" disabled={!reason || saving} onClick={save}>
          保存错因
        </button>
      </div>
    </details>
  );
}

function CodeReview({
  studentId,
  problemId,
  left,
  right,
}: {
  studentId: number;
  problemId: number;
  left: number;
  right: number;
}) {
  const { data, status } = useArchive<Awaited<ReturnType<typeof compareCode>>>(
    archiveUrl("compare", studentId, { problemId, left, right }),
  );
  if (!data) return status;
  const sides = left === right ? [data.left] : [data.left, data.right];
  const lines = sides.map((s) => s.code.split(/\r?\n/));
  const lookup = lines.map((l) => new Set(l));
  return (
    <div className="min-w-0">
      <p className="mb-2 text-xs leading-5 text-ink-600">
        {sides.length === 1
          ? "单次代码"
          : "优先对照最近失败与最近通过，没有通过记录时参考首版。可在下方指定版本。浅色标出另一版中没有的代码行。"}
      </p>
      <div className={sides.length > 1 ? "grid min-w-0 gap-2 lg:grid-cols-2" : "grid min-w-0"}>
        {sides.map((s, i) => (
          <div key={s.id} className="min-w-0 bg-ink-950 p-3 text-xs text-white">
            <b>
              #{s.id} · {outcome(s.status)} · 通过 {s.passedCount}/{s.totalCount}
            </b>
            <pre className="mt-2 max-h-80 overflow-auto leading-5">
              {lines[i].length > 3000
                ? s.code
                : lines[i].map((l, index) => (
                    <span
                      key={index}
                      className={
                        sides.length > 1 && !lookup[1 - i].has(l)
                          ? "block w-max min-w-full bg-amber-200/20"
                          : "block"
                      }
                    >
                      <span className="mr-3 inline-block w-7 select-none text-right text-white/60">
                        {index + 1}
                      </span>
                      {l}
                    </span>
                  ))}
            </pre>
            {s.compiler && (
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-amber-100">
                {s.compiler}
              </pre>
            )}
          </div>
        ))}
      </div>
      {data.hints.length > 0 && (
        <div className="mt-2 bg-amber-50 p-3 text-sm">
          <b>待核实的线索</b> · 来自评测结果和代码差异，需结合题意确认。
          {data.hints.map((h) => (
            <p key={h.label} className="mt-1">
              {h.label} · {h.text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
