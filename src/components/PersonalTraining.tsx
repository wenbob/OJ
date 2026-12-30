"use client";

import { useState, useRef, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, LockKeyhole, LockKeyholeOpen, Plus, Shuffle, X } from "lucide-react";
import { SearchStudents } from "@/app/admin/exams/exam-audience-picker";
import { archiveUrl, Choice, levels, Pager, requestData, useArchive } from "./ArchiveTools";
import type { TrainingDraft } from "./useTrainingDraft";
import { matchesType, swapPicks } from "@/lib/trainingDraft";
import { IndividualOption, trainingHeaders, useIndividualPreview, type TrainingRules } from "./IndividualTraining";
import type { BulkLearningAssignmentConflict, BulkLearningAssignmentInvalidProblem, previewBulkAssignments } from "@/lib/learningAssignments";
import { ObjectivePracticeBuilder } from "./ObjectivePracticeBuilder";
import { FilterButton } from "./FilterChip";
import styles from "./PersonalTraining.module.css";
import { UiBadge } from "./UiBadge";
import {
  archiveTime,
  errorFilters,
  groupTopicValues,
  sourceLabels,
  stateFilters,
  kindLabels,
  pickKey,
  trainingGoals,
  type ArchiveFilters,
  type Pick,
} from "@/lib/archiveShared";
import type { trainingChoices } from "@/lib/learningTraining";
import type { LearningExamPreview } from "@/lib/learningExamPreview";

type Student = { id: number; username: string };
type Props = {
  staffId: number;
  studentId: number;
  username: string;
  basePath: "/admin" | "/teacher";
  filters: ArchiveFilters;
  draft: TrainingDraft;
  selection: Pick[];
  select: Dispatch<SetStateAction<Pick[]>>;
  pending: "practice" | "distribution" | null;
  busy: (value: "practice" | "distribution" | null) => void;
};
const goalOptions = Object.fromEntries(trainingGoals.map((v) => [v, v]));
const types = { programming: "编程题", objective: "全部客观题", choice: "选择题", judge: "判断题" };
export function PersonalTraining(props: Props) {
  const params = useSearchParams();
  const ids = params.get("students");
  const [edited, setEdited] = useState<{ ids: string | null; previous?: string | null; extra: Student[] }>();
  // Checkboxes are synchronous. Next can still report the previous URL until
  // replaceState finishes, so both URLs identify this edit during that render.
  const applied = edited && (edited.ids === ids || edited.previous === ids) ? edited : undefined;
  if (edited && !applied) setEdited(undefined);
  else if (applied?.ids === ids && applied.previous !== undefined) setEdited({ ids, extra: applied.extra });
  const { data, status } = useArchive<Student[]>(
    ids && !applied ? archiveUrl("recipients", props.studentId, { ids }) : "",
  );
  if (ids && !applied && !data) return status;
  const expected = new Set((ids ?? "").split(",").filter(Boolean).map(Number));
  expected.delete(props.studentId);
  if (!applied && (expected.size !== (data?.length ?? 0) || data?.some((s) => !expected.has(s.id)))) {
    return <p className="surface p-4 text-red-800" role="alert">分组名单已变化，请返回学情看板重新选择学生。</p>;
  }
  return (
    <TrainingBoard
      {...props}
      extra={applied?.extra ?? data ?? []}
      setExtra={extra => {
        // Only shrink a group link. A reload must not resurrect removed recipients
        // or persist students added manually to this one draft.
        const retained = ids?.split(",").filter(id =>
          Number(id) === props.studentId || extra.some(s => s.id === Number(id))).join(",") || null;
        setEdited({ ids: retained, previous: ids !== retained ? ids : undefined, extra });
        if (ids !== retained) {
          const q = new URLSearchParams(location.search);
          if (retained) q.set("students", retained);
          else q.delete("students");
          window.history.replaceState(null, "", location.pathname + "?" + q);
        }
      }}
      problems={params.get("retest") === "1" ? (params.get("problems") ?? "") : ""}
    />
  );
}
function LastDelivery({ item }: { item: Pick }) {
  if (!item.lastSent || !item.lastResult) return null;
  const state = { passed: "已答对", incorrect: "未答对", pending: "尚未作答" }[item.lastResult];
  return <span className="mt-1 block text-xs leading-5 text-ink-600">上次下发 {archiveTime(item.lastSent)} · {state}</span>;
}

function TrainingBoard({
  staffId,
  draft,
  studentId,
  basePath,
  username,
  selection,
  select,
  filters,
  pending,
  busy,
  extra,
  setExtra,
  problems,
}: Props & { extra: Student[]; setExtra: (value: Student[]) => void; problems: string }) {
  const groups = groupTopicValues(filters.groupTopics);
  const focus = filters.topic ?? groups.at(-1) ?? "";
  const [preferredType, changeType] = useState<string>();
  const type = preferredType ?? (
    filters.kind && Object.hasOwn(types, filters.kind)
      ? filters.kind
      : (selection.length && selection.every((p) => p.caseIndex)) ||
          ["blank", "invalid"].includes(filters.issue)
        ? "objective"
        : "programming"
  );
  const [goal, setGoal] = useState(trainingGoals[0]),
    [ratio, setRatio] = useState("50"),
    [size, setSize] = useState("6");
  const [level, setLevel] = useState(filters.level ?? "");
  const [query, setQuery] = useState({ search: "", focus });
  const [scope, setScope] = useState(filters);
  const [receipt, setReceipt] = useState<{ message: string; sent: Pick[] }>();
  const [version, bump] = useState(0);
  const [page, setPage] = useState(1);
  const [changing, setChanging] = useState(false);
  const [swapMessage, setSwapMessage] = useState("");
  const [replaced, setReplaced] = useState<string[]>([]);
  const [suggestionBatch, setBatch] = useState<{ scope: string; omit: string[] }>({ scope: "", omit: [] });
  const [recent, setRecent] = useState<{ scope: string; keys: string[] }>({ scope: "", keys: [] });
  const sheetRef = useRef<HTMLElement>(null);
  const visible = useSearchParams().get("view") === "training";
  const [changedFilters, flag] = useState(false);
  const [clearing, clear] = useState(false);
  const scopeKey = (value: ArchiveFilters) => JSON.stringify([value.kind, value.level, value.topic, value.groupTopics]);
  if (scopeKey(scope) !== scopeKey(filters)) {
    setScope(filters);
    flag(false);
    setSwapMessage("");
    changeType(undefined);
    setLevel(filters.level ?? "");
    setQuery({ search: "", focus });
    setPage(1);
  }
  function toggleStudent(student: Student) {
    setExtra(extra.some(s => s.id === student.id)
      ? extra.filter(s => s.id !== student.id) : [...extra, student]);
  }
  const rules: TrainingRules = {
    operator: basePath.slice(1) + "-" + staffId,
    filters: { ...filters, kind: "", type, goal, size, ratio, targetLevel: level, ...query },
    locks: draft.locks,
  };
  const swapScope = JSON.stringify([rules.filters, version]);
  const omitted = suggestionBatch.scope === swapScope ? suggestionBatch.omit : [];
  const args = {
    ...rules.filters, page, version, problems: type === "programming" ? problems : "",
    omit: omitted.length ? JSON.stringify(omitted) : "",
  };
  const { data, status } = useArchive<Awaited<ReturnType<typeof trainingChoices>>>(
    archiveUrl("choices", studentId, args),
  );
  const program = selection.filter((p) => !p.caseIndex),
    objective = selection.filter((p) => p.caseIndex);
  const selectedKeys = new Set(selection.map(pickKey));
  const additions = data?.suggested.filter((item) => !selectedKeys.has(pickKey(item))) ?? [];
  const firstTime = data?.suggested.slice(0, data.unsent).filter((item) => !selectedKeys.has(pickKey(item))) ?? [];
  const eligible = selection.filter(p => matchesType(p, type) && !draft.locks.includes(pickKey(p)));
  function changeSuggestions() {
    const current = data?.suggested.map(pickKey) ?? [];
    const excluded = [...new Set([...current, ...selectedKeys, ...omitted])];
    setBatch({ scope: swapScope, omit: current.length && omitted.length < 200 ? excluded.slice(0, 200) : [] });
  }
  async function swap() {
    if (changing || pending || !eligible.length) return;
    const sameFamily = selection.filter(p => !!p.caseIndex === (type !== "programming")).map(pickKey);
    if (sameFamily.length > 200) {
      setSwapMessage("换题支持同一题型最多 200 道，请先减少题目。");
      return;
    }
    setChanging(true);
    setReplaced([]);
    busy("distribution");
    setSwapMessage("");
    try {
      const seen = recent.scope === swapScope ? recent.keys : [];
      const omit = [...new Set([...sameFamily, ...seen])].slice(0, 200);
      const result = await requestData<{ suggested: Pick[] }>(archiveUrl("choices", studentId, {
        ...rules.filters, size: Math.min(eligible.length, 10), omit: JSON.stringify(omit),
      }));
      const { count, selection: next } = swapPicks({ selection, locks: draft.locks }, type, result.suggested);
      if (count) {
        setReplaced(next.filter((p, i) => pickKey(p) !== pickKey(selection[i])).map(pickKey));
        select(next);
      }
      setRecent({ scope: swapScope, keys: count ? omit : [] });
      setSwapMessage(count
        ? "已换 " + count + " 道" + (count < eligible.length ? "，其余题目已保留。每次最多换 10 道。" : "，已锁定的题保持原位。")
        : "当前范围没有其他新题，已保留原题。可放宽筛选或再点一次重新轮换。");
    } catch (err) {
      setSwapMessage((err as Error).message + "，原题单已保留。");
    } finally {
      setChanging(false);
      busy(null);
    }
  }
  function add(entries: Pick[]) {
    clear(false);
    setSwapMessage("");
    select((old) => {
      const map = new Map(old.map((p) => [pickKey(p), p]));
      for (const p of entries) if (!map.has(pickKey(p))) map.set(pickKey(p), p);
      return [...map.values()];
    });
  }
  function move(i: number, to: number) {
    const copy = [...selection];
    copy.splice(to, 0, ...copy.splice(i, 1));
    select(copy);
  }
  const reset = () => { setSwapMessage(""); setPage(1); };
  const context = [
    filters.stage && "做题阶段 " + levels[filters.stage],
    filters.level && "原题级别 " + levels[filters.level],
    filters.from && filters.from + " 起",
    filters.to && filters.to + " 止",
    sourceLabels[filters.source as keyof typeof sourceLabels],
    ...(filters.alsoIssue || "").split(",").concat(filters.issue).map((issue) =>
      issue === "repeat" ? "反复做错 ≥ " + (filters.min || 3) + " 次" : errorFilters[issue as keyof typeof errorFilters],
    ),
    ...groups.map((name) => name || "未分类"),
    filters.withError && "仅范围内曾错",
    stateFilters[filters.state as keyof typeof stateFilters],
    filters.first && "首次做错",
    filters.multiple && "多次做错 ≥ " + (filters.min || 3) + " 次",
    filters.q && "搜索 " + filters.q,
    filters.reason && "教师标注 " + filters.reason,
  ].filter(Boolean);
  return (
    <fieldset disabled={!!pending} className="relative grid min-w-0 items-start gap-4 pb-16 lg:grid-cols-[1.08fr_1fr] lg:pb-0">
      <section className="surface grid min-w-0 gap-4 p-4 sm:p-5">
        <div>
          <h2 className="text-xl font-black">按学情选题</h2>
          <p className="mt-1 text-xs leading-5 text-ink-600">调整建议数量后，点击「加入建议题目」。已选题目会保留。</p>
          <details className="mt-1 text-xs leading-5 text-ink-600">
            <summary className="cursor-pointer font-semibold text-steel">推荐和换题规则</summary>
            <p className="mt-1 break-words">
              按 {username} 的作业记录轮换，先选未发过的题，再选发得少、上次发得早的题。编程题排除未完成专项中的题目。
              预览和换题都不计下发次数。换一组建议只修改候选，题单中的「换一批」会替换未锁定的同类题。
            </p>
          </details>
          {!!context.length && (
            <p className="mt-2 break-words text-sm text-steel">档案范围 · {context.join(" / ")}</p>
          )}
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-2 [&>label:first-child]:col-span-2 sm:[&>label:first-child]:col-span-1">
          <Choice
            label="训练目标"
            value={goal}
            options={goalOptions}
            all=""
            onChange={(v) => {
              setGoal(v);
              reset();
            }}
          />
          <Choice
            label="题型"
            value={type}
            options={types}
            all=""
            onChange={(v) => {
              changeType(v);
              reset();
            }}
          />
          <Choice
            label="目标级别"
            value={level}
            options={levels}
            onChange={(v) => {
              setLevel(v);
              reset();
            }}
          />
          <Choice
            label="原错题占比"
            value={ratio}
            all=""
            options={{ "0": "仅新题", "30": "约三成", "50": "约一半", "70": "约七成", "100": "仅原错题" }}
            onChange={(v) => {
              setRatio(v);
              reset();
            }}
          />
          <Choice
            label="建议数量"
            all=""
            value={size}
            options={Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, i + 1 + " 题"]))}
            onChange={(value) => {
              setSize(value);
              reset();
            }}
          />
        </div>
        <form
          key={scopeKey(filters)}
          className="grid min-w-0 gap-2"
          onChange={() => flag(true)}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            flag(false);
            setQuery({ focus: String(f.get("focus")).trim(), search: String(f.get("search")).trim() });
            reset();
          }}
        >
          <input
            className="field w-full min-w-0"
            name="focus"
            aria-label="训练方向"
            placeholder="知识点或分类（选填）"
            defaultValue={query.focus}
            maxLength={60}
          />
          <div className="flex min-w-0 gap-2">
            <input
              type="search"
              className="field min-w-0 flex-1"
              name="search"
              aria-label="搜索可用题库"
              defaultValue={query.search}
              maxLength={100}
              placeholder="题号、题名、题干"
            />
            <button className="btn btn-secondary" type="submit">
              筛选题库
            </button>
          </div>
          {changedFilters && <span className="text-xs text-clay" role="status">点击「筛选题库」应用输入内容，当前推荐仍按原条件生成。</span>}
        </form>
        {status}
        {data && (
          <>
            <div className="grid min-w-0 gap-2 rounded-lg bg-[var(--arena-info-bg)] p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold">建议题目</h3>
                {!!(data.suggested.length || omitted.length) && (
                  <button className="btn btn-secondary" onClick={changeSuggestions}>
                    <Shuffle size={14} />{!data.suggested.length || omitted.length >= 200 ? "重新浏览建议" : "换一组建议"}
                  </button>
                )}
              </div>
              <p className="text-xs leading-5 text-ink-600">更换建议只更新这里的候选，已选题单保持不变。</p>
              {problems && type === "programming" && (
                <button
                  className="btn btn-secondary"
                  disabled={!data.available.length}
                  onClick={() => add(data.available)}
                >
                  加入可用复测原题 · {data.available.length} 道
                </button>
              )}
              <p className="font-bold">{query.focus || data.focus.join(" · ") || "当前没有明确的薄弱方向"}</p>
              {data.suggested.length > 0 && (
                <p className="text-xs font-semibold leading-5 text-steel" role="status">
                  本次推荐 {data.suggested.length} 道 · 未发过 {data.unsent} 道 · 曾发过 {data.suggested.length - data.unsent} 道
                  {data.unsent < data.suggested.length && "。未发过的题不足，可减少数量或放宽筛选。"}
                </p>
              )}
              {data.suggested.map((p) => (
                <div key={pickKey(p)} className={`rounded-md bg-white/70 px-3 py-2 [overflow-wrap:anywhere] ${omitted.length ? styles.replaced : ""}`}>
                  <span>{p.title}</span>
                  <span className="ml-2 text-xs text-steel">{p.reason}</span>
                  <LastDelivery item={p} />
                </div>
              ))}
              {data.suggested.length > 0 && (
                <p className="text-xs leading-5 text-ink-600" role="status">
                  目标 {size} 道，找到 {data.suggested.length} 道，已在题单中 {data.suggested.length - additions.length} 道。
                  {data.suggested.length < Number(size) && "候选不足，可调整范围或手动补题。"}
                </p>
              )}
              {data.suggested.length ? (
                <button className="btn btn-primary" disabled={!additions.length} onClick={() => add(additions)}>
                  {additions.length ? "加入建议题目 · " + additions.length + " 道" : "建议题目已全部加入"}
                </button>
              ) : (
                <p className="text-xs">{omitted.length ? "本轮建议已看完，点击重新浏览。已选题单会保留。" : "暂无符合条件的建议，请调整范围或从下方手选。"}</p>
              )}
              {firstTime.length > 0 && firstTime.length < additions.length && (
                <button className="btn btn-secondary" onClick={() => add(firstTime)}>
                  只加入未发过的题 · {firstTime.length} 道
                </button>
              )}
            </div>
            <div>
              <h3 className="font-black">手选题库 · {data.total}</h3>
              <p className="mt-1 text-xs text-ink-600">
                此处可补充其他题目。原题占比和档案范围只限制上方建议。
              </p>
            </div>
            <ul className="divide-y divide-ink-950/10">
              {data.rows.map((p) => {
                const added = selectedKeys.has(pickKey(p));
                return (
                  <li key={pickKey(p)} className="flex min-w-0 items-center gap-2 py-3">
                    <div className="min-w-0 flex-1 break-words">
                      <b className="text-sm">
                        #{p.problemId} {p.title}
                      </b>
                      <p className="mt-1 text-xs leading-5 text-ink-600">
                        {kindLabels[p.kind]} · {p.level ? levels[p.level] : p.difficulty} · {p.category} ·{" "}
                        {p.reason}
                      </p>
                      <LastDelivery item={p} />
                    </div>
                    <button
                      className="btn btn-secondary shrink-0"
                      aria-label={"加入 " + p.title}
                      disabled={added}
                      onClick={() => add([p])}
                    >
                      {added ? "已选" : <Plus size={16} />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <Pager page={data.page} pages={Math.ceil(data.total / 12)} change={setPage} />
          </>
        )}
      </section>
      <div className="grid min-w-0 gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:pr-1">
        {receipt && (
          <div className="surface grid min-w-0 gap-2 p-4 text-sm">
            <p role="status" className="break-words font-semibold text-emerald-800">{receipt.message}</p>
            <div className="flex flex-wrap gap-3 text-steel">
              <Link href={`${basePath}/learning/${studentId}?view=tracking`}>查看任务进度</Link>
              <button onClick={() => {
                add(receipt.sent.map(p => ({ ...p, lastSent: undefined, lastResult: undefined, reason: "已于刚才下发" })));
                setReceipt(undefined);
              }}>重新选入刚发的小题</button>
              <button onClick={() => setReceipt(undefined)}>关闭提示</button>
            </div>
          </div>
        )}
        <section ref={sheetRef} tabIndex={-1} className="surface grid min-w-0 scroll-mt-4 gap-3 p-4 outline-none sm:p-5" data-training-sheet>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-black">{username} 的题单</h2>
            <UiBadge tone="info">
              编程 {program.length} 道 · 客观 {objective.length} 小题
            </UiBadge>
          </div>
          <p className="text-xs leading-5 text-ink-600" role="status">
            {draft.warning || (draft.restored ? "已恢复本机题单。请重新核对接收人和下发设置。" :
              selection.length ? "题目、顺序和锁定状态已存到本机。下发前需要重新核对。" :
                "从推荐、题库或做题档案选题。题单按当前账号和学生自动保存在本机。")}
          </p>
          {!!selection.length && (
            <div className="grid gap-1.5 rounded-lg bg-[var(--arena-accent-bg)] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn btn-secondary" disabled={!eligible.length || changing} aria-busy={changing} onClick={swap}>
                  <Shuffle size={15} className={changing ? "ui-busy" : undefined} />{changing ? "正在换题…" : "换一批"}
                </button>
                <span className="text-xs font-semibold text-steel">已锁定 {draft.locks.length} 道</span>
                <button className="ml-auto text-sm text-clay" onClick={() => clear(!clearing)}>{clearing ? "取消清空" : "清空题单"}</button>
              </div>
              {clearing && <button className="btn btn-secondary" onClick={() => { select([]); clear(false); setSwapMessage(""); }}>确认清空全部 {selection.length} 道题</button>}
              <p className="text-xs leading-5 text-ink-600">按当前筛选替换未锁定的{types[type as keyof typeof types]}，本次最多 {Math.min(10, eligible.length)} 道。</p>
              {!!eligible.length && swapMessage && <p className="text-sm font-semibold text-steel" role="status">{swapMessage}</p>}
            </div>
          )}
          {selection.map((p, i) => (
            <div
              className={`flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-ink-950/10 p-3 text-sm ${swapMessage && replaced.includes(pickKey(p)) ? styles.replaced : ""}`}
              key={pickKey(p)}
            >
              <div className="min-w-0 basis-full [overflow-wrap:anywhere] sm:flex-1">
                {draft.locks.includes(pickKey(p)) && <UiBadge tone="info" className="mr-2">已锁定</UiBadge>}
                <b>
                  {i + 1}. {p.title}
                </b>
                <p className="mt-1 text-xs text-ink-600">
                  {kindLabels[p.kind]} · {p.reason}
                </p>
                <LastDelivery item={p} />
              </div>
              <div className="ml-auto flex [&>button]:grid [&>button]:size-9 [&>button]:place-items-center [&>button]:rounded-md [&>button:enabled:hover]:bg-steel/10 [@media(pointer:coarse)]:[&>button]:size-11">
                <button className="rounded-md p-2 text-steel aria-pressed:bg-steel/10 aria-pressed:ring-1 aria-pressed:ring-steel/30"
                  aria-pressed={draft.locks.includes(pickKey(p))} title={draft.locks.includes(pickKey(p)) ? "解锁" : "锁定，换题时保留"}
                  aria-label={(draft.locks.includes(pickKey(p)) ? "解锁 " : "锁定 ") + p.title}
                  onClick={() => { draft.toggleLock(pickKey(p)); setSwapMessage(""); }}>
                  {draft.locks.includes(pickKey(p)) ? <LockKeyhole size={16} /> : <LockKeyholeOpen size={16} />}
                </button>
                <button
                  className="p-2"
                  disabled={!i}
                  aria-label={"上移 " + p.title}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  className="p-2"
                  disabled={i === selection.length - 1}
                  aria-label={"下移 " + p.title}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown size={16} />
                </button>
                <button
                  className="p-2 text-clay"
                  aria-label={"移除 " + p.title}
                  onClick={() => { clear(false); setSwapMessage(""); select(selection.filter((x) => x !== p)); }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          ))}
        </section>
        {!!objective.length && (
          <ObjectivePracticeBuilder
            studentId={studentId}
            username={username}
            items={objective}
            rules={rules}
            onPublished={(message) => {
              setReceipt({ message, sent: objective });
              clear(false);
              setSwapMessage("");
              changeType(type);
              select((prev) => prev.filter((p) => !p.caseIndex));
              bump((x) => x + 1);
            }}
            extra={extra}
            toggle={toggleStudent}
            pending={pending === "practice"}
            setPending={(value) => busy(value ? "practice" : null)}
          />
        )}
        {!!selection.length && (
          <Distribution
            {...{ program, objective, studentId, username, basePath, extra, toggleStudent }}
            rules={rules}
            pending={!changing && pending === "distribution"}
            busy={(value) => busy(value ? "distribution" : null)}
            onSent={(items) => {
              clear(false);
              setSwapMessage("");
              const sent = new Set(items.map(pickKey));
              select((prev) => prev.filter((p) => !sent.has(pickKey(p))));
              bump((x) => x + 1);
            }}
          />
        )}
      </div>
      {visible && !!selection.length && createPortal(
        <div className="pointer-events-none fixed inset-x-4 bottom-[max(12px,env(safe-area-inset-bottom))] z-20 text-center lg:hidden">
          <button type="button" disabled={!!pending} className="btn btn-primary pointer-events-auto w-full max-w-xs shadow-lg"
            onClick={() => { sheetRef.current?.focus({ preventScroll: true }); sheetRef.current?.scrollIntoView({ block: "start" }); }}>
            查看题单 · 已选 {selection.length} 道
          </button>
        </div>,
        document.body,
      )}
    </fieldset>
  );
}
type ProgramPreview = Awaited<ReturnType<typeof previewBulkAssignments>>;
type ProgramInput = { title: string; note: string; dueAt: string | null; assignments: { studentId: number; problemIds: number[] }[] };

async function taskRequest(rules: TrainingRules, body: ProgramInput, revision?: string) {
  const response = await fetch("/api/admin/learning/assignments/bulk", {
    method: "POST", headers: trainingHeaders(rules),
    body: JSON.stringify({ ...body, action: revision ? "publish" : "preview", revision }),
  }).catch(() => null);
  const result = await response?.json().catch(() => null);
  if (!response?.ok || !result) {
    const conflicts = result?.conflicts?.map((student: BulkLearningAssignmentConflict) =>
      student.username + " 的未完成题目 " + student.problems.map(p => "#" + p.problemId + " " + p.title).join("、"));
    const invalid = result?.invalidProblems?.map((p: BulkLearningAssignmentInvalidProblem) =>
      "#" + p.problemId + " " + p.title + (p.reason === "missing" ? " 不存在" : " 已下架"));
    throw new Error([result?.error || (revision ? "未收到下发确认，请先查看任务进度。" : "未取得预览，请检查网络后重试。"),
      ...(conflicts ?? []), ...(invalid ?? [])].join("\n"));
  }
  return result as ProgramPreview & { createdCount?: number };
}

function Distribution({
  rules,
  program,
  objective,
  studentId,
  username,
  basePath,
  extra,
  toggleStudent,
  pending,
  busy,
  onSent,
}: {
  program: Pick[];
  objective: Pick[];
  studentId: number;
  username: string;
  basePath: string;
  extra: Student[];
  toggleStudent: (s: Student) => void;
  pending: boolean;
  busy: (value: boolean) => void;
  onSent: (items: Pick[]) => void;
  rules: TrainingRules;
}) {
  const router = useRouter();
  const [mode, choose] = useState(program.length ? "task" : "objective");
  const [adding, show] = useState(false);
  const [title, setTitle] = useState("错题巩固"),
    [note, setNote] = useState(""),
    [due, setDue] = useState(""),
    [duration, durationMin] = useState("45");
  const [preview, confirm] = useState<{
    input: string;
    exam?: LearningExamPreview;
    program?: ProgramPreview & { payload: ProgramInput };
  } | null>(null);
  const individual = useIndividualPreview();
  const [error, fail] = useState<{ input: string; message: string } | null>(null);
  const actualMode = !program.length
    ? "objective"
    : !objective.length && mode === "objective"
      ? "task"
      : mode;
  const task = actualMode === "task";
  const isObjective = actualMode === "objective";
  const groups = new Map<number, number[]>();
  for (const { problemId, caseIndex } of objective) {
    if (!groups.has(problemId)) groups.set(problemId, []);
    groups.get(problemId)!.push(caseIndex);
  }
  const ids = isObjective ? [...groups.keys()] : program.map((p) => p.problemId);
  const studentIds = [studentId, ...extra.map((s) => s.id)];
  const separate = task && extra.length > 0 && individual.individual;
  const programDraft = {
    title, note, dueAt: due ? due + "+08:00" : null,
    assignments: studentIds.map((id) => ({ studentId: id, problemIds: ids })),
  };
  const draft = task ? programDraft : {
        title, durationMin: Number(duration), problemIds: ids, examType: actualMode, studentIds,
        selectedItems: isObjective ? objective.map(({ problemId, caseIndex, submissionId, practiceId, position }) => ({
          problemId, caseIndex, submissionId: submissionId || undefined, practiceId, position,
        })) : undefined,
      };
  const input = JSON.stringify([draft, separate ? rules : null]);
  if (preview && preview.input !== input) confirm(null);
  if (error && error.input !== input) fail(null);
  const ready = preview?.input === input;
  const exam = ready ? preview.exam : undefined;
  const validDuration = Number.isSafeInteger(Number(duration)) && Number(duration) >= 1 && Number(duration) <= 2147483647;
  async function send() {
    if (pending) return;
    fail(null);
    busy(true);
    try {
      const options = { method: "POST", headers: trainingHeaders(rules) };
      if (task) {
        if (!ready || !preview.program) {
          const payload = separate ? {
            ...programDraft,
            assignments: (await individual.generate(studentId, program, extra, rules)).map(row => ({
              studentId: row.studentId, problemIds: row.items.map(p => p.problemId),
            })),
          } : programDraft;
          const result = await taskRequest(rules, payload);
          if (!result.revision || result.preview.length !== studentIds.length) throw new Error("未取得完整题单，请重新预览。");
          confirm({ input, program: { ...result, payload } });
          return;
        }
        const response = await taskRequest(rules, preview.program.payload, preview.program.revision);
        if (response.createdCount !== studentIds.length) throw new Error("未收到完整确认，请先查看任务进度。");
        confirm(null);
        onSent(program);
        const params = new URLSearchParams(location.search);
        params.set("view", "tracking");
        params.set("created", "1");
        window.history.pushState(null, "", location.pathname + "?" + params);
        router.refresh();
      } else if (!exam) {
        const result = await requestData<{ preview: LearningExamPreview }>("/api/admin/learning/exam-drafts", {
          ...options, body: JSON.stringify({ ...draft, action: "preview" }),
        });
        if (!result.preview?.revision) throw new Error("未取得考试范围，请刷新后重试");
        confirm({ input, exam: result.preview });
      } else {
        const result = await requestData<{ id: number }>("/api/admin/learning/exam-drafts", {
          ...options, body: JSON.stringify({ ...draft, action: "create", revision: exam.revision }),
        });
        confirm(null);
        onSent(isObjective ? objective : program);
        router.push(basePath + "/exams/" + result.id + "/edit");
      }
    } catch (err) {
      confirm(null);
      fail({ input, message: (err as Error).message });
    } finally {
      busy(false);
    }
  }
  return (
    <section className="surface min-w-0 p-4 sm:p-5">
      <h3 className="mb-4 font-black">{program.length ? "编程专项与定向考试" : "定向考试"}</h3>
      <fieldset disabled={pending} className="grid min-w-0 gap-3 text-sm">
        <div className="flex flex-wrap gap-2">
          {!!program.length && (
            <>
              <FilterButton active={task} onClick={() => choose("task")}>
                编程专项
              </FilterButton>
              <FilterButton active={actualMode === "programming"} onClick={() => choose("programming")}>
                编程考试
              </FilterButton>
            </>
          )}
          {!!objective.length && (
            <FilterButton active={actualMode === "objective"} onClick={() => choose("objective")}>
              客观考试 · 整组
            </FilterButton>
          )}
        </div>
        <div className="grid min-w-0 gap-1 rounded-lg bg-steel/5 p-3" aria-live="polite">
          <b>{isObjective
            ? `已选 ${objective.length} 道小题，来自 ${groups.size} 组客观题`
            : `已选 ${program.length} 道编程题`}</b>
          {isObjective && (
            <p className="text-xs leading-5 text-ink-600">
              正式考试按整组出题，同组只计一次。只考所选小题，请用上方「小测」。
            </p>
          )}
          <p className="text-xs leading-5 text-ink-600">
            {task ? "专项只包含编程题，每人 1–10 道。" : "预览后生成草稿，需另行发布。"}
          </p>
        </div>
        <label>
          {task ? "专项标题" : "考试标题"}
          <input
            className="field mt-1 w-full"
            value={title}
            maxLength={60}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {task ? (
          <>
            <label>
              教师说明
              <textarea
                className="field mt-1 w-full"
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <label>
              截止时间（北京时间，选填）
              <input
                className="field mt-1 w-full min-w-0"
                type="datetime-local"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
          </>
        ) : (
          <label>
            时长（分钟）
            <input
              type="number"
              min={1}
              max={2147483647}
              step={1}
              className="field mt-1 w-full"
              value={duration}
              onChange={(e) => durationMin(e.target.value)}
            />
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <b className="break-all">{objective.length ? "共用接收人" : "接收人"}（{studentIds.length}） · {username}</b>
          {extra.map((s) => (
            <button key={s.id} className="break-all" aria-label={"移除接收人 " + s.username} onClick={() => toggleStudent(s)}>
              {s.username} ×
            </button>
          ))}
          <button className="text-steel" onClick={() => show(!adding)}>
            {adding ? "收起名单" : "调整接收人"}
          </button>
        </div>
        {adding && (
          <SearchStudents
            excludeId={studentId}
            selected={extra}
            toggle={toggleStudent}
          />
        )}
        {task && extra.length > 0 && <IndividualOption active={separate} setActive={individual.setIndividual}
          count={program.length} locked={program.filter(p => rules.locks.includes(pickKey(p))).length} />}
        {individual.progress && <p role="status" className="text-steel">{individual.progress}</p>}
        {ready && (
          <div className="grid min-w-0 gap-2 rounded-lg bg-amber-50 p-3 leading-6 [overflow-wrap:anywhere]">
            {exam ? (
              <>
                <b className="text-base" role="status">
                  实考 {exam.totalItems} 道{isObjective ? "小题" : "编程题"} · 共 {exam.totalScore} 分
                </b>
                {isObjective && exam.totalItems > objective.length && (
                  <p className="text-sm font-bold text-clay">
                    整组出题将额外包含 {exam.totalItems - objective.length} 道未勾选的小题。
                  </p>
                )}
                <p className="text-xs text-ink-600">
                  {duration} 分钟 · {exam.students.length} 人 · {exam.students.map((s) => s.username).join("、")}
                </p>
                <ol className="max-h-80 divide-y divide-ink-950/10 overflow-y-auto">
                  {exam.problems.map((p) => (
                    <li className="py-2" key={p.problemId}>
                      <p>#{p.problemId} {p.title}</p>
                      {isObjective && (
                        <p className="text-xs leading-5 text-ink-600">
                          已选第 {groups.get(p.problemId)?.join("、")} 小题 · 整组 {p.itemCount} 题 · {p.score} 分
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <>
                <b>{studentIds.length} 人 · {program.length} 道编程题</b>
                <div className="grid max-h-80 gap-3 overflow-y-auto">
                  {!separate && <b>接收人 · {preview.program?.preview.map(r => r.username).join("、")}</b>}
                  {preview.program?.preview.slice(0, separate ? undefined : 1).map(row => (
                    <div key={row.studentId}>
                      {separate && <b>{row.username} · {row.problems.length} 道</b>}
                      {row.problems.map(p => <p key={p.problemId}>#{p.problemId} {p.title}</p>)}
                    </div>
                  ))}
                </div>
              </>
            )}
            <button onClick={() => confirm(null)} className="justify-self-start text-steel">
              取消确认
            </button>
          </div>
        )}
        {task && ids.length > 10 && (
          <p role="alert" className="text-red-800">
            已选 {ids.length} 道编程题，专项一次最多下发 10 道。
          </p>
        )}
        {!task && ids.length > 100 && (
          <p role="alert" className="text-red-800">一场考试最多 100 {isObjective ? "组客观题" : "道编程题"}，请减少题目。</p>
        )}
        {!task && !validDuration && (
          <p role="alert" className="text-red-800">请填写有效的正整数分钟数。</p>
        )}
        {error && (
          <p role="alert" className="max-h-56 overflow-y-auto whitespace-pre-line break-words text-red-800">
            {error.message}
          </p>
        )}
        <button
          className="btn btn-primary"
          disabled={
            pending ||
            !title.trim() ||
            !ids.length ||
            ids.length > (task ? 10 : 100) ||
            studentIds.length > 100 ||
            (!task && !validDuration)
          }
          onClick={send}
        >
          {pending
            ? ready ? "正在提交…" : task ? "正在核对题单…" : "正在核对考试范围…"
            : ready
              ? task
                ? "确认下发编程专项"
                : "确认生成定向考试草稿"
              : task
                ? "预览编程专项"
                : "预览考试范围"}
        </button>
      </fieldset>
    </section>
  );
}
