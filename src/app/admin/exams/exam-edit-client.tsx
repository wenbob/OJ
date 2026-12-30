"use client";

import { FilterButton as CategoryButton } from "@/components/FilterChip";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { useEffect, useMemo, useRef, useState } from "react";
import { ProblemTypeBadge } from "@/components/ProblemTypeBadge";
import type { ProblemType } from "@/lib/objectiveProblem";
import { ExamFormClient } from "./exam-form-client";
import type { ExamRoster } from "./exam-audience-picker";

type ExamProblemItem = {
  id: number;
  problemId: number;
  order: number;
  score: number;
  problem: {
    id: number;
    title: string;
    difficulty: string;
    category: string;
    problemType: ProblemType;
  };
};

type ExamValue = {
  id: number;
  title: string;
  description: string | null;
  durationMin: number | null;
  status: string;
  examType: ProblemType;
  aiEnabled: boolean;
  roster: ExamRoster;
  problems: ExamProblemItem[];
};

type SearchProblem = {
  id: number;
  title: string;
  difficulty: string;
  category: string;
  problemType: ProblemType;
};

export function ExamEditClient({
  allowMarkdownImport,
  basePath,
  categories = [],
  exam,
}: {
  allowMarkdownImport: boolean;
  basePath: "/admin" | "/teacher";
  categories?: string[];
  exam: ExamValue;
}) {
  const router = useRouter();
  // Exam metadata and individual paper rows are persisted by separate endpoints.
  const [savedProblems, setSavedProblems] = useState(exam.problems);
  const [rowEdits, setRowEdits] = useState<Record<number, Pick<ExamProblemItem, "order" | "score">>>({});
  const problems = useMemo(
    () => savedProblems.map(item => rowEdits[item.id] ? { ...item, ...rowEdits[item.id] } : item),
    [savedProblems, rowEdits],
  );
  const unsavedIds = problems.filter(item => rowEdits[item.id]).map(item => item.id);
  const [keyword, setKeyword] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [categoryOptions, setCategoryOptions] = useState(categories);
  const [results, setResults] = useState<SearchProblem[]>([]);
  const [selectedProblemIds, setSelectedProblemIds] = useState<number[]>([]);
  const [message, setMessage] = useState("");
  const [operation, setOperation] = useState("");
  const pending = Boolean(operation);
  const draft = exam.status === "draft";
  const total = problems.every(item => Number.isInteger(item.score) && item.score > 0)
    ? problems.reduce((sum, item) => sum + item.score, 0) : "—";
  const [savingExam, setSavingExam] = useState(false);
  const [formExamType, setFormExamType] = useState(exam.examType);
  const [searching, setSearching] = useState(false);
  const searchRequest = useRef<AbortController | null>(null);
  useEffect(() => () => searchRequest.current?.abort(), []);
  const [orderValue, setOrderValue] = useState(
    String((problems.at(-1)?.order ?? 0) + 1),
  );
  const [scoreValue, setScoreValue] = useState("100");
  const existingProblemIds = useMemo(
    () => new Set(problems.map((problem) => problem.problemId)),
    [problems],
  );
  const selectableResults = results.filter(
    (problem) => !existingProblemIds.has(problem.id),
  );
  const visibleSelectedIds = selectedProblemIds.filter((id) =>
    selectableResults.some((problem) => problem.id === id),
  );
  const allSelectableSelected =
    selectableResults.length > 0 &&
    selectableResults.every((problem) => selectedProblemIds.includes(problem.id));

  async function runPendingAction(
    token: string,
    action: () => Promise<void>,
    networkError: string,
  ) {
    if (!draft || pending || savingExam) return;
    searchRequest.current?.abort();
    setSearching(false);
    setOperation(token);
    setMessage("");
    try {
      await action();
    } catch {
      setMessage(networkError);
    } finally {
      setOperation("");
    }
  }

  function resetSearch() {
    searchRequest.current?.abort();
    setSearching(false);
    setSelectedProblemIds([]);
    setResults([]);
    setMessage("");
  }

  async function search(
    nextKeyword = keyword,
    nextCategory = selectedCategory,
  ) {
    resetSearch();
    const controller = new AbortController();
    searchRequest.current = controller;
    setSearching(true);
    const query = new URLSearchParams();
    if (nextKeyword.trim()) query.set("keyword", nextKeyword.trim());
    if (nextCategory) query.set("category", nextCategory);
    query.set("problemType", exam.examType);
    try {
      const response = await fetch(
        `/api/admin/problems/search?${query.toString()}`,
        { signal: controller.signal, cache: "no-store" },
      );
      const data = await response.json();
      if (controller.signal.aborted) return;

      if (!response.ok || !Array.isArray(data.problems)) {
        setMessage(data.error ?? "搜索失败");
        return;
      }
      setResults(data.problems);
      if (Array.isArray(data.categories)) {
        setCategoryOptions(data.categories);
      }
    } catch {
      if (!controller.signal.aborted) setMessage("网络异常，搜索失败，请检查连接后重试");
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }

  function readAddValues() {
    const score = exam.examType === "objective" ? 1 : Number(scoreValue);
    const order =
      orderValue.trim() === ""
        ? (problems.at(-1)?.order ?? 0) + 1
        : Number(orderValue);
    if (!Number.isInteger(score) || score <= 0) {
      setMessage("题目分值必须为正整数");
      return null;
    }
    if (!Number.isInteger(order) || order < 0) {
      setMessage("排序值不能为负数");
      return null;
    }
    return { order, score };
  }

  async function addProblem(problemId: number) {
    const values = readAddValues();
    if (!values) {
      return;
    }

    await runPendingAction("add:" + problemId, async () => {
      const response = await fetch(`/api/admin/exams/${exam.id}/problems`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId,
          order: values.order,
          score: values.score,
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setMessage(data.error ?? "添加失败");
        return;
      }

      if (data.examProblem?.problemId !== problemId) throw new Error();
      setSavedProblems((current) =>
        [...current, data.examProblem].sort(
          (a, b) => a.order - b.order || a.id - b.id,
        ),
      );
      setOrderValue(String(values.order + 1));
      setSelectedProblemIds((current) =>
        current.filter((selectedId) => selectedId !== problemId),
      );
      setMessage("题目已添加到考试");
      router.refresh();
    }, "网络异常，添加失败，请检查连接后重试");
  }

  async function addSelectedProblems() {
    const values = readAddValues();
    if (!values) return;

    const problemIds = visibleSelectedIds;
    if (problemIds.length === 0) {
      setMessage("请先选择要添加的题目");
      return;
    }

    await runPendingAction("bulk", async () => {
      const response = await fetch(`/api/admin/exams/${exam.id}/problems`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemIds,
          order: values.order,
          score: values.score,
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setMessage(data.error ?? "批量添加失败");
        return;
      }

      const addedProblems = data.examProblems;
      if (!Array.isArray(addedProblems) || addedProblems.length !== visibleSelectedIds.length ||
          addedProblems.some(item => !item?.problem?.id)) throw new Error();
      setSavedProblems((current) =>
        [...current, ...addedProblems].sort(
          (a, b) => a.order - b.order || a.id - b.id,
        ),
      );
      setSelectedProblemIds([]);
      setOrderValue(String(values.order + addedProblems.length));
      setMessage(`已添加 ${addedProblems.length} ${exam.examType === "objective" ? "组客观题" : "道题"}到考试`);
      router.refresh();
    }, "网络异常，批量添加失败，请检查连接后重试");
  }

  function selectCategory(category: string) {
    setSelectedCategory(category);
    void search(keyword, category);
  }

  function toggleProblem(problemId: number) {
    if (existingProblemIds.has(problemId)) return;
    setSelectedProblemIds((current) =>
      current.includes(problemId)
        ? current.filter((selectedId) => selectedId !== problemId)
        : [...current, problemId],
    );
  }

  function toggleAllSelectableResults() {
    if (allSelectableSelected) {
      setSelectedProblemIds([]);
      return;
    }
    setSelectedProblemIds(selectableResults.map((problem) => problem.id));
  }

  function clearRowEdit(id: number) {
    setRowEdits(current => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function changeRow(item: ExamProblemItem, key: "order" | "score", value: number) {
    const saved = savedProblems.find(row => row.id === item.id);
    if (!saved || pending || savingExam || !draft) return;
    const edit = { order: item.order, score: item.score, [key]: value };
    setMessage("");
    if (saved.order === edit.order && saved.score === edit.score) {
      clearRowEdit(item.id);
    } else {
      setRowEdits(current => ({ ...current, [item.id]: edit }));
    }
  }

  async function removeProblem(item: ExamProblemItem) {
    if (
      !window.confirm(
        `确定要从考试中移除题目《${item.problem.title}》吗？该操作不会删除题库中的题目。`,
      )
    ) {
      return;
    }

    await runPendingAction("remove:" + item.id, async () => {
      const response = await fetch(
        `/api/admin/exams/${exam.id}/problems/${item.id}`,
        { method: "DELETE" },
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setMessage(data.error ?? "移除失败");
        return;
      }

      if (data.ok !== true) throw new Error();
      clearRowEdit(item.id);
      setSavedProblems((current) =>
        current.filter((problem) => problem.id !== item.id),
      );
      setMessage("题目已移除");
      router.refresh();
    }, "网络异常，移除失败，请检查连接后重试");
  }

  async function updateProblem(item: ExamProblemItem) {
    if (!Number.isInteger(item.order) || item.order < 0) {
      setMessage("排序值不能为负数");
      return;
    }
    if (!Number.isInteger(item.score) || item.score <= 0) {
      setMessage("题目分值必须为正整数");
      return;
    }

    await runPendingAction("save:" + item.id, async () => {
      const response = await fetch(
        `/api/admin/exams/${exam.id}/problems/${item.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order: item.order, score: item.score }),
        },
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setMessage(data.error ?? "保存题目设置失败");
        return;
      }

      if (data.examProblem?.id !== item.id || !data.examProblem?.problem ||
          data.examProblem.order !== item.order || !Number.isInteger(data.examProblem.score) ||
          data.examProblem.score <= 0 || (exam.examType === "programming" && data.examProblem.score !== item.score)) {
        throw new Error();
      }
      clearRowEdit(item.id);
      setSavedProblems((current) =>
        current
          .map((problem) =>
            problem.id === item.id ? data.examProblem : problem,
          )
          .sort((a, b) => a.order - b.order || a.id - b.id),
      );
      setMessage("《" + item.problem.title + "》的题目设置已保存");
      router.refresh();
    }, "网络异常，保存题目设置失败，请检查连接后重试");
  }

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <ExamFormClient
        basePath={basePath}
        onExamTypeChange={(type) => {
          resetSearch();
          setSelectedCategory("");
          setFormExamType(type);
        }}
        editingQuestions={pending}
        unsavedIds={unsavedIds}
        paper={savedProblems}
        onSavingChange={setSavingExam}
        initialRoster={exam.roster}
        initialValue={{
          id: exam.id,
          title: exam.title,
          description: exam.description ?? "",
          durationMin: exam.durationMin?.toString() ?? "",
          status: exam.status,
          examType: exam.examType,
          aiEnabled: exam.aiEnabled,
        }}
        lockExamType={problems.length > 0}
        mode="edit"
      />

      {formExamType !== exam.examType && (
        <p className="surface p-5 text-sm font-semibold text-steel" role="status">
          已更改考试类型，请先保存考试，再重新进入编辑页选择对应题型。
        </p>
      )}
      <fieldset
        aria-label="考试题目"
        className="surface min-w-0 p-5"
        disabled={pending || savingExam || formExamType !== exam.examType}
        hidden={formExamType !== exam.examType}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black">
              考试题目 · {problems.length} {exam.examType === "objective" ? "组" : "道"} · {total} 分
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <ProblemTypeBadge type={exam.examType} />
              <p className="text-sm font-semibold text-ink-600">
                {draft ? "从同类型题库选择，修改排序或分值后请逐题保存。" : "当前题单已锁定，仅可查看。"}
              </p>
            </div>
          </div>
          {allowMarkdownImport && !pending && !savingExam && exam.status === "draft" ? (
            <Link
              className="btn btn-secondary"
              href={`/admin/exams/${exam.id}/import`}
            >
              通过 Markdown 导入题目到考试
            </Link>
          ) : null}
        </div>

        {message ? (
          <p role={/失败|异常|必须|不能|请输入/.test(message) ? "alert" : "status"} className="mt-4 border border-ink-950/10 bg-white/70 px-3 py-2 text-sm font-semibold text-ink-700">
            {message}
          </p>
        ) : null}

        <h3 className="mt-5 font-bold">{draft ? "从题库选题" : "查阅同类题库"}</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          <CategoryButton
            active={selectedCategory === ""}
            onClick={() => selectCategory("")}
          >
            全部
          </CategoryButton>
          {categoryOptions.map((category) => (
            <CategoryButton
              active={selectedCategory === category}
              key={category}
              onClick={() => selectCategory(category)}
            >
              {category}
            </CategoryButton>
          ))}
        </div>

        <div
          className={`mt-5 grid gap-3 ${
            !draft ? "md:grid-cols-[minmax(0,1fr)_110px]" : exam.examType === "objective"
              ? "md:grid-cols-[minmax(0,1fr)_120px_110px]"
              : "md:grid-cols-[minmax(0,1fr)_120px_120px_110px]"
          }`}
        >
          <label className="grid gap-2 text-sm font-bold text-ink-800">
            搜索题目名称
            <input
              className="field"
              onChange={(event) => {
                resetSearch();
                setKeyword(event.target.value);
              }}
              placeholder="例如：A+B"
              value={keyword}
            />
          </label>
          {draft && <label className="grid gap-2 text-sm font-bold text-ink-800">
            排序
            <input
              className="field"
              onChange={(event) => setOrderValue(event.target.value)}
              type="number"
              value={orderValue}
            />
          </label>}
          {draft && exam.examType === "programming" ? (
            <label className="grid gap-2 text-sm font-bold text-ink-800">
              分值
              <input
                className="field"
                onChange={(event) => setScoreValue(event.target.value)}
                type="number"
                value={scoreValue}
              />
            </label>
          ) : null}
          <button
            className="btn btn-secondary self-end justify-center"
            aria-busy={searching}
            disabled={pending || searching}
            onClick={() => search()}
            type="button"
          >
            {searching ? "搜索中…" : "搜索"}
          </button>
        </div>

        {results.length > 0 ? (
          <div className="mt-4 grid gap-2">
            {draft && <div className="flex flex-wrap items-center justify-between gap-3 border border-ink-950/10 bg-white/55 p-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  className="btn btn-secondary px-3 py-2 text-sm"
                  disabled={pending || selectableResults.length === 0}
                  onClick={toggleAllSelectableResults}
                  type="button"
                >
                  {allSelectableSelected ? "取消全选当前结果" : "全选当前结果"}
                </button>
                <span className="text-sm font-bold text-ink-600">
                  已选择 {visibleSelectedIds.length} {exam.examType === "objective" ? "组客观题" : "道题"}
                </span>
              </div>
              <button
                className="btn btn-primary px-3 py-2 text-sm"
                disabled={pending || !visibleSelectedIds.length}
                aria-busy={operation === "bulk"}
                onClick={addSelectedProblems}
                type="button"
              >
                {operation === "bulk" ? "正在添加…" : "添加选中题目"}
              </button>
            </div>}
            {results.map((problem) => (
              <div
                className="flex flex-wrap items-center justify-between gap-3 border border-ink-950/10 bg-white/65 p-3"
                key={problem.id}
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                  {draft && <input
                    checked={selectedProblemIds.includes(problem.id)}
                    className="mt-1 h-4 w-4"
                    disabled={existingProblemIds.has(problem.id)}
                    onChange={() => toggleProblem(problem.id)}
                    type="checkbox"
                  />}
                  <span className="min-w-0">
                    <span className="block font-black">{problem.title}</span>
                    <span className="text-sm font-semibold text-ink-600">
                      {problem.category || "未分类"} / {problem.difficulty}
                      {existingProblemIds.has(problem.id) ? " / 已在考试中" : ""}
                    </span>
                    <span className="mt-2 block">
                      <ProblemTypeBadge type={problem.problemType} />
                    </span>
                  </span>
                </label>
                {draft && <button
                  className="btn btn-primary px-3 py-2 text-sm"
                  aria-busy={operation === "add:" + problem.id}
                  disabled={pending || existingProblemIds.has(problem.id)}
                  onClick={() => addProblem(problem.id)}
                  type="button"
                >
                  {operation === "add:" + problem.id ? "添加中…" : "添加到考试"}
                </button>}
              </div>
            ))}
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-ink-950/10 pt-4">
          <h3 className="font-bold">{draft ? "本场题单" : "本场题单 · 只读"}</h3>
          <p aria-live="polite" className="text-sm font-semibold text-steel">
            合计 {total} 分{exam.examType === "objective" ? " · 按小题分值汇总" : ""}
          </p>
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className={draft ? "w-full min-w-[720px] border-collapse" : "w-full min-w-[460px] border-collapse"}>
            <thead>
              <tr className="border-b border-ink-950/10 bg-white/55 text-left">
                <th className="table-head px-4 py-3">排序</th>
                <th className="table-head px-4 py-3">题目</th>
                <th className="table-head px-4 py-3">分类</th>
                <th className="table-head px-4 py-3">分值</th>
                {draft && <th className="table-head px-4 py-3 text-right">操作</th>}
              </tr>
            </thead>
            <tbody>
              {problems.map((item) => (
                <tr className={"border-b border-ink-950/10" + (rowEdits[item.id] ? " bg-amber-50" : "")} key={item.id}>
                  <td className="px-4 py-3">
                    {!draft ? item.order : <input
                      aria-label={item.problem.title + " 排序"}
                      className="field w-24"
                      onChange={event => changeRow(item, "order", event.currentTarget.valueAsNumber)}
                      type="number"
                      min={0}
                      value={Number.isFinite(item.order) ? item.order : ""}
                    />}
                  </td>
                  <td className="px-4 py-3 font-black">
                    {item.problem.title}
                    {rowEdits[item.id] && <span className="ml-2 inline-block text-xs font-semibold text-amber-800">未保存</span>}
                  </td>
                  <td className="px-4 py-3 text-sm font-semibold text-ink-700">
                    {item.problem.category || "未分类"}
                  </td>
                  <td className="px-4 py-3">
                    {!draft || exam.examType === "objective" ? item.score : <input
                      aria-label={item.problem.title + " 分值"}
                      className="field w-24"
                      onChange={event => changeRow(item, "score", event.currentTarget.valueAsNumber)}
                      type="number"
                      min={1}
                      value={Number.isFinite(item.score) ? item.score : ""}
                    />}
                    {exam.examType === "objective" ? (
                      <p className="mt-1 text-xs font-semibold text-ink-600">
                        小题分值合计
                      </p>
                    ) : null}
                  </td>
                  {draft && <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        className="btn btn-secondary px-3 py-2 text-sm"
                        disabled={pending}
                        id={"save-exam-row-" + item.id}
                        aria-busy={operation === "save:" + item.id}
                        onClick={() => updateProblem(item)}
                        type="button"
                      >
                        {operation === "save:" + item.id ? "保存中…" : "保存"}
                      </button>
                      <button
                        className="btn btn-danger px-3 py-2 text-sm"
                        disabled={pending}
                        aria-busy={operation === "remove:" + item.id}
                        onClick={() => removeProblem(item)}
                        type="button"
                      >
                        {operation === "remove:" + item.id ? "移除中…" : "移除"}
                      </button>
                    </div>
                  </td>}
                </tr>
              ))}
              {problems.length === 0 ? (
                <tr>
                  <td
                    className="px-5 py-10 text-center text-sm font-semibold text-ink-600"
                    colSpan={draft ? 5 : 4}
                  >
                    当前考试还没有题目。
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </fieldset>
    </div>
  );
}
