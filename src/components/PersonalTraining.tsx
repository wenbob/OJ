"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { SearchStudents } from "@/app/admin/exams/exam-audience-picker";
import { archiveUrl, Choice, levels, Pager, requestData, useArchive } from "./ArchiveTools";
import { ObjectivePracticeBuilder } from "./ObjectivePracticeBuilder";
import { FilterButton } from "./FilterChip";
import { UiBadge } from "./UiBadge";
import {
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
  studentId: number;
  username: string;
  basePath: "/admin" | "/teacher";
  filters: ArchiveFilters;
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
  const { data, status } = useArchive<Student[]>(
    ids ? archiveUrl("recipients", props.studentId, { ids }) : "",
  );
  if (ids && !data) return status;
  const expected = new Set((ids ?? "").split(",").filter(Boolean).map(Number));
  expected.delete(props.studentId);
  if (expected.size !== (data?.length ?? 0) || data?.some((s) => !expected.has(s.id))) {
    return <p className="surface p-4 text-red-800" role="alert">分组名单已变化，请返回学情看板重新选择学生。</p>;
  }
  return (
    <TrainingBoard
      {...props}
      initial={data ?? []}
      problems={params.get("retest") === "1" ? (params.get("problems") ?? "") : ""}
    />
  );
}
function TrainingBoard({
  studentId,
  basePath,
  username,
  selection,
  select,
  filters,
  pending,
  busy,
  initial,
  problems,
}: Props & { initial: Student[]; problems: string }) {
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
  const [extra, setExtra] = useState(initial);
  const [receipt, setReceipt] = useState<{ message: string; sent: Pick[] }>();
  const [version, bump] = useState(0);
  const [page, setPage] = useState(1);
  const scopeKey = (value: ArchiveFilters) => JSON.stringify([value.kind, value.level, value.topic, value.groupTopics]);
  if (scopeKey(scope) !== scopeKey(filters)) {
    setScope(filters);
    changeType(undefined);
    setLevel(filters.level ?? "");
    setQuery({ search: "", focus });
    setPage(1);
  }
  function toggleStudent(student: Student) {
    setExtra((prev) => prev.some((s) => s.id === student.id)
      ? prev.filter((s) => s.id !== student.id) : [...prev, student]);
  }
  const args = {
    ...filters,
    kind: "",
    type,
    goal,
    size,
    ratio,
    targetLevel: level,
    ...query,
    page,
    version,
    problems: type === "programming" ? problems : "",
  };
  const { data, status } = useArchive<Awaited<ReturnType<typeof trainingChoices>>>(
    archiveUrl("choices", studentId, args),
  );
  const program = selection.filter((p) => !p.caseIndex),
    objective = selection.filter((p) => p.caseIndex);
  const selectedKeys = new Set(selection.map(pickKey));
  const additions = data?.suggested.filter((item) => !selectedKeys.has(pickKey(item))) ?? [];
  const firstTime = data?.suggested.slice(0, data.unsent).filter((item) => !selectedKeys.has(pickKey(item))) ?? [];
  function add(entries: Pick[]) {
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
  const reset = () => setPage(1);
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
    <fieldset disabled={!!pending} className="grid min-w-0 items-start gap-5 xl:grid-cols-[1.08fr_1fr]">
      <section className="surface grid min-w-0 gap-4 p-4 sm:p-5">
        <div>
          <p className="arena-kicker">Practice picks</p>
          <h2 className="mt-1 text-xl font-black">按学情选题</h2>
          <p className="mt-2 text-xs leading-5 text-ink-600">
            调整建议数量只更新候选题。点击「加入建议题目」才会加入题单，已选的题会保留。编程题排除该学生未完成专项中的题目。
          </p>
          <p className="mt-1 break-words text-xs leading-5 text-ink-600">
            按 {username} 的作业记录轮换，优先未发过的题，再选发得少、上次发得早的题。预览不计次数。
            {extra.length > 0 && "多人共用这份题单，下发后分别记入每人的记录。"}
          </p>
          {!!context.length && (
            <p className="mt-2 break-words text-sm text-steel">档案范围 · {context.join(" / ")}</p>
          )}
        </div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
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
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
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
        </form>
        {status}
        {data && (
          <>
            <div className="grid gap-2 bg-steel/5 p-3 text-sm">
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
                <div key={pickKey(p)} className="break-words">
                  <span>{p.title}</span>
                  <span className="ml-2 text-xs text-steel">{p.reason}</span>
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
                <p className="text-xs">暂无符合条件的建议，请调整范围或从下方手选。</p>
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
      <div className="grid min-w-0 gap-4">
        {receipt && (
          <div className="surface grid min-w-0 gap-2 p-4 text-sm">
            <p role="status" className="break-words font-semibold text-emerald-800">{receipt.message}</p>
            <div className="flex flex-wrap gap-3 text-steel">
              <Link href={`${basePath}/learning/${studentId}?view=tracking`}>查看任务进度</Link>
              <button onClick={() => {
                add(receipt.sent);
                setReceipt(undefined);
              }}>重新选入刚发的小题</button>
              <button onClick={() => setReceipt(undefined)}>关闭提示</button>
            </div>
          </div>
        )}
        <section className="surface grid min-w-0 gap-3 p-4 sm:p-5">
          <p className="arena-kicker">Selected questions</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-black">{username} 的题单</h2>
            <UiBadge tone="info">
              编程 {program.length} 道 · 客观 {objective.length} 小题
            </UiBadge>
          </div>
          {!selection.length && (
            <p className="text-sm text-ink-600">
              从建议题目、题库或做题档案中选题。可跨页勾选，刷新页面会清空待发清单。
            </p>
          )}
          {selection.map((p, i) => (
            <div
              className="flex min-w-0 flex-wrap items-center gap-2 border-t border-ink-950/10 pt-3 text-sm"
              key={pickKey(p)}
            >
              <div className="min-w-0 flex-1 break-words">
                <b>
                  {i + 1}. {p.title}
                </b>
                <p className="mt-1 text-xs text-ink-600">
                  {kindLabels[p.kind]} · {p.reason}
                </p>
              </div>
              <div className="flex">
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
                  onClick={() => select(selection.filter((x) => x !== p))}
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
            onPublished={(message) => {
              setReceipt({ message, sent: objective });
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
            pending={pending === "distribution"}
            busy={(value) => busy(value ? "distribution" : null)}
            onSent={() => {
              const sent = new Set(program.map(pickKey));
              select((prev) => prev.filter((p) => !sent.has(pickKey(p))));
              bump((x) => x + 1);
            }}
          />
        )}
      </div>
    </fieldset>
  );
}
function Distribution({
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
  onSent: () => void;
}) {
  const router = useRouter();
  const [mode, choose] = useState(program.length ? "task" : "objective");
  const [adding, show] = useState(false);
  const [title, setTitle] = useState("错题巩固"),
    [note, setNote] = useState(""),
    [due, setDue] = useState(""),
    [duration, durationMin] = useState("45");
  const [preview, confirm] = useState<{ input: string; exam?: LearningExamPreview } | null>(null);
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
  const draft = task
    ? {
        title, note, dueAt: due ? due + "+08:00" : null,
        assignments: studentIds.map((id) => ({ studentId: id, problemIds: ids })),
      }
    : {
        title, durationMin: Number(duration), problemIds: ids, examType: actualMode, studentIds,
        selectedItems: isObjective ? objective.map(({ problemId, caseIndex, submissionId, practiceId, position }) => ({
          problemId, caseIndex, submissionId: submissionId || undefined, practiceId, position,
        })) : undefined,
      };
  const input = JSON.stringify(draft);
  if (preview && preview.input !== input) confirm(null);
  if (error && error.input !== input) fail(null);
  const ready = preview?.input === input;
  const exam = ready ? preview.exam : undefined;
  const validDuration = Number.isSafeInteger(Number(duration)) && Number(duration) >= 1 && Number(duration) <= 2147483647;
  async function send() {
    if (pending) return;
    fail(null);
    if (task && !ready) {
      confirm({ input });
      return;
    }
    busy(true);
    try {
      const options = { method: "POST", headers: { "Content-Type": "application/json" } };
      if (task) {
        await requestData("/api/admin/learning/assignments/bulk", { ...options, body: input });
        confirm(null);
        onSent();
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
                {program.map((p) => <p key={p.problemId}>#{p.problemId} {p.title}</p>)}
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
          <p role="alert" className="text-red-800">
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
            ? ready ? "正在提交…" : "正在核对考试范围…"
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
