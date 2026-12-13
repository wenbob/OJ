"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { SearchStudents } from "@/app/admin/exams/exam-audience-picker";
import { archiveUrl, Choice, levels, Pager, requestData, useArchive } from "./ArchiveTools";
import { ObjectivePracticeBuilder } from "./ObjectivePracticeBuilder";
import { FilterButton } from "./FilterChip";
import { UiBadge } from "./UiBadge";
import {
  errorFilters,
  sourceLabels,
  stateFilters,
  kindLabels,
  pickKey,
  trainingGoals,
  type ArchiveFilters,
  type Pick,
} from "@/lib/archiveShared";
import type { trainingChoices } from "@/lib/learningTraining";

type Student = { id: number; username: string };
type Props = {
  studentId: number;
  username: string;
  basePath: "/admin" | "/teacher";
  filters: ArchiveFilters;
  selection: Pick[];
  select: Dispatch<SetStateAction<Pick[]>>;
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
  initial,
  problems,
}: Props & { initial: Student[]; problems: string }) {
  const [type, changeType] = useState(
    filters.kind && filters.kind in types
      ? filters.kind
      : (selection.length && selection.every((p) => p.caseIndex)) ||
          ["blank", "invalid"].includes(filters.issue)
        ? "objective"
        : "programming",
  );
  const [goal, setGoal] = useState(trainingGoals[0]),
    [ratio, setRatio] = useState("50"),
    [size, setSize] = useState("6");
  const [level, setLevel] = useState(filters.level ?? "");
  const [query, setQuery] = useState({ search: "", focus: filters.topic ?? "" });
  const [version, bump] = useState(0);
  const [page, setPage] = useState(1);
  const args = {
    ...filters,
    kind: "",
    topic: "",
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
    errorFilters[filters.issue as keyof typeof errorFilters],
    stateFilters[filters.state as keyof typeof stateFilters],
    filters.first && "首次做错",
    filters.multiple && "多次做错",
    filters.q && "搜索 " + filters.q,
    filters.reason && "教师标注 " + filters.reason,
  ].filter(Boolean);
  return (
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[1.08fr_1fr]">
      <section className="surface grid min-w-0 gap-4 p-4 sm:p-5">
        <div>
          <p className="arena-kicker">Practice picks</p>
          <h2 className="mt-1 text-xl font-black">按学情选题</h2>
          <p className="mt-2 text-xs leading-5 text-ink-600">
            从档案里的错题寻找同类可用题。编程题排除已在该学生未完成专项中的题。建议仅供选题，实际下发以所选清单为准。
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
            onChange={setSize}
          />
        </div>
        <form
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
              {data.suggested.map((p) => (
                <div key={pickKey(p)} className="break-words">
                  <span>{p.title}</span>
                  <span className="ml-2 text-xs text-steel">{p.reason}</span>
                </div>
              ))}
              {data.suggested.length ? (
                <button className="btn btn-primary" onClick={() => add(data.suggested)}>
                  加入建议题目 · {data.suggested.length} 道
                </button>
              ) : (
                <p className="text-xs">暂无符合条件的建议，请调整范围或从下方手选。</p>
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
                const added = selection.some((x) => pickKey(x) === pickKey(p));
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
        <section className="surface grid min-w-0 gap-3 p-4 sm:p-5">
          <p className="arena-kicker">Selected questions</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-black">{username} 的题单</h2>
            <UiBadge tone="info">
              编程 {program.length} · 客观 {objective.length}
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
            items={objective}
            basePath={basePath}
            initialStudents={initial}
          />
        )}
        {!!selection.length && (
          <Distribution
            {...{ program, objective, studentId, username, basePath, initial }}
            onSent={() => {
              select((prev) => prev.filter((p) => p.caseIndex));
              bump((x) => x + 1);
            }}
          />
        )}
      </div>
    </div>
  );
}
function Distribution({
  program,
  objective,
  studentId,
  username,
  basePath,
  initial,
  onSent,
}: {
  program: Pick[];
  objective: Pick[];
  studentId: number;
  username: string;
  basePath: string;
  initial: Student[];
  onSent: () => void;
}) {
  const router = useRouter();
  const [mode, choose] = useState(program.length ? "task" : "objective");
  const [extra, setExtra] = useState(initial),
    [adding, show] = useState(false);
  const [title, setTitle] = useState("错题巩固"),
    [note, setNote] = useState(""),
    [due, setDue] = useState(""),
    [duration, durationMin] = useState("45");
  const [preview, confirm] = useState(""),
    [error, fail] = useState(""),
    [pending, busy] = useState(false);
  const actualMode = !program.length
    ? "objective"
    : !objective.length && mode === "objective"
      ? "task"
      : mode;
  const task = actualMode === "task";
  const ids = [...new Set((actualMode === "objective" ? objective : program).map((p) => p.problemId))];
  const studentIds = [studentId, ...extra.map((s) => s.id)];
  const input = JSON.stringify(
    task
      ? {
          title,
          note,
          dueAt: due ? due + "+08:00" : null,
          assignments: studentIds.map((id) => ({ studentId: id, problemIds: ids })),
        }
      : { title, durationMin: Number(duration), problemIds: ids, examType: actualMode, studentIds },
  );
  const ready = preview === input;
  async function send() {
    if (pending) return;
    fail("");
    if (!ready) {
      confirm(input);
      return;
    }
    busy(true);
    try {
      const result = await requestData<{ id: number }>(
        "/api/admin/learning/" + (task ? "assignments/bulk" : "exam-drafts"),
        { method: "POST", headers: { "Content-Type": "application/json" }, body: input },
      );
      confirm("");
      if (task) {
        onSent();
        window.history.pushState(null, "", location.pathname + "?view=tracking&created=1");
        router.refresh();
      } else router.push(basePath + "/exams/" + result.id + "/edit");
    } catch (err) {
      fail((err as Error).message);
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
        <p className="text-xs leading-5 text-ink-600">
          {task ? "专项只包含编程题，每人 1–10 道。" : "仅生成未发布草稿，可继续编辑、预览。"}
          {actualMode === "objective" &&
            "正式考试会纳入所选小题所属的完整大题。只考所选小题，请使用上方小测。"}
        </p>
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
              className="field mt-1 w-full"
              value={duration}
              onChange={(e) => durationMin(e.target.value)}
            />
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <b>接收人 · {username}</b>
          {extra.map((s) => (
            <button key={s.id} onClick={() => setExtra(extra.filter((x) => x.id !== s.id))}>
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
            toggle={(s) =>
              setExtra(extra.some((x) => x.id === s.id) ? extra.filter((x) => x.id !== s.id) : [...extra, s])
            }
          />
        )}
        {ready && (
          <div className="grid gap-1 bg-amber-50 p-3 leading-6">
            <b>
              {studentIds.length} 人 · {ids.length} {actualMode === "objective" ? "组完整客观题" : "道编程题"}
            </b>
            {ids.map((id) => (
              <p key={id}>
                #{id}{" "}
                {(actualMode === "objective" ? objective : program)
                  .find((p) => p.problemId === id)
                  ?.title.replace(/ · 第 \d+ 小题$/, "")}
              </p>
            ))}
            <button onClick={() => confirm("")} className="justify-self-start text-steel">
              取消确认
            </button>
          </div>
        )}
        {task && ids.length > 10 && (
          <p role="alert" className="text-red-800">
            已选 {ids.length} 道编程题，专项一次最多下发 10 道。
          </p>
        )}
        {error && (
          <p role="alert" className="text-red-800">
            {error}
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
            (!task && Number(duration) < 1)
          }
          onClick={send}
        >
          {pending
            ? "正在提交…"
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
