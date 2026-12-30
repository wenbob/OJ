"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useManagementConfirm } from "../_components/ManagementConfirm";
import type { ProblemType } from "@/lib/objectiveProblem";
import { examPaperRevision } from "@/lib/examPaperRevision";
import { ExamAudiencePicker, type ExamRoster } from "./exam-audience-picker";

type ExamFormValue = {
  id?: number;
  title: string;
  description: string;
  durationMin: string;
  status: string;
  examType: ProblemType;
  aiEnabled: boolean;
};

export function ExamFormClient({
  basePath,
  initialValue = {
    title: "",
    description: "",
    durationMin: "90",
    status: "draft",
    examType: "programming",
    aiEnabled: false,
  },
  lockExamType = false,
  paper,
  onExamTypeChange,
  onSavingChange,
  editingQuestions = false,
  unsavedIds = [],
  initialRoster = { restricted: false, revision: 0, students: [] },
  mode,
}: {
  basePath: "/admin" | "/teacher";
  initialValue?: ExamFormValue;
  lockExamType?: boolean;
  paper?: Parameters<typeof examPaperRevision>[0];
  onExamTypeChange?: (type: ProblemType) => void;
  onSavingChange?: (saving: boolean) => void;
  editingQuestions?: boolean;
  unsavedIds?: number[];
  initialRoster?: ExamRoster;
  mode: "create" | "edit";
}) {
  const router = useRouter();
  const [form, setForm] = useState(initialValue);
  const [roster, setRoster] = useState(initialRoster);
  const [message, setMessage] = useState("");
  const [uncertainTitle, setUncertainTitle] = useState("");
  const [saving, setPending] = useState(false);
  const [navigating, navigate] = useTransition();
  const pending = saving || navigating;
  const { confirmAction, confirmation } = useManagementConfirm();
  const nameField = useRef<HTMLInputElement>(null);
  const durationField = useRef<HTMLInputElement>(null);
  const scope = roster.restricted ? "指定 " + roster.students.length + " 名学生" : "全部学生";
  const coreLocked = mode === "edit" && initialValue.status !== "draft";
  const endedLocked = mode === "edit" && initialValue.status === "ended";
  const statusOptions =
    mode === "create"
      ? [{ label: "draft 草稿", value: "draft" }]
      : initialValue.status === "draft"
        ? [
            { label: "draft 草稿", value: "draft" },
            { label: "published 已发布", value: "published" },
          ]
        : initialValue.status === "published"
          ? [
              { label: "published 已发布", value: "published" },
              { label: "ended 已结束", value: "ended" },
            ]
          : [{ label: "ended 已结束", value: "ended" }];

  function update(field: keyof ExamFormValue, value: string | boolean) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function reportUnconfirmedCreation() {
    setUncertainTitle(form.title.trim());
    setMessage("网络异常，保存失败或回执未送达。考试可能已创建，请先核对考试列表，避免重复创建。");
  }

  async function submit() {
    if (pending || editingQuestions || unsavedIds.length) return;
    if (!form.title.trim()) {
      setMessage("考试名称不能为空");
      nameField.current?.focus();
      return;
    }
    const duration = Number(form.durationMin);
    if (!Number.isInteger(duration) || duration <= 0) {
      setMessage("考试时长必须大于 0 分钟");
      durationField.current?.focus();
      return;
    }

    if (!coreLocked && roster.restricted && !roster.students.length) {
      setMessage("请至少选择一名学生");
      return;
    }
    if (mode === "create" && uncertainTitle === form.title.trim() && !await confirmAction({
      title: "已核对考试列表？",
      details: "上次创建结果尚未确认。请先核对列表，只有未找到这份草稿时才需要再次创建。",
      objects: ["《" + uncertainTitle + "》", scope],
      action: "已核对，再次创建",
    })) return;
    if (!coreLocked && initialRoster.restricted && !roster.restricted &&
        !window.confirm("确定将指定学生考试改为全部学生可参加吗？")) return;
    if (!endedLocked && form.status === "ended" && !await confirmAction({
      title: "结束考试？",
      details: "学生将不能继续作答，已收到的提交会继续评测并计分。考试结束后不能重新发布。",
      objects: ["《" + form.title + "》", scope],
      action: "确认结束考试",
      destructive: true,
    })) return;
    setPending(true);
    onSavingChange?.(true);
    setMessage("");
    const url =
      mode === "create" ? "/api/admin/exams" : `/api/admin/exams/${form.id}`;
    try {
      const publishing = !coreLocked && form.status === "published";
      const response = await fetch(url, {
        method: mode === "create" ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title,
          description: form.description,
          durationMin: form.durationMin,
          status: form.status,
          examType: form.examType,
          aiEnabled: form.aiEnabled,
          problemCount: publishing ? paper?.length : undefined,
          paperRevision: publishing && paper ? await examPaperRevision(paper) : undefined,
          audience: coreLocked ? undefined : {
            mode: roster.restricted ? "selected" : "all",
            studentIds: roster.restricted ? roster.students.map((student) => student.id) : [],
            revision: roster.revision,
          },
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        if (mode === "create" && response.status >= 500) reportUnconfirmedCreation();
        else setMessage(typeof data?.error === "string" ? data.error : "保存失败");
        return;
      }

      const examId = data.exam?.id;
      if (!Number.isSafeInteger(examId) || examId <= 0 ||
          (mode === "edit" && examId !== form.id)) {
        if (mode === "create") reportUnconfirmedCreation();
        else setMessage("未能确认保存结果，请刷新考试列表核对");
        return;
      }
      navigate(() => router.push(
        mode === "create"
          ? `${basePath}/exams/${examId}/edit`
          : `${basePath}/exams`,
      ));
    } catch {
      if (mode === "create") reportUnconfirmedCreation();
      else setMessage("网络异常，保存失败，请检查连接后重试");
    } finally {
      setPending(false);
      onSavingChange?.(false);
    }
  }

  return (
    <section className="surface min-w-0 p-5">
      {confirmation}
      {message ? (
        <p role="alert" className="mb-4 border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
          {message}
          {uncertainTitle && (
            <a className="ml-2 font-bold underline" href={basePath + "/exams"} target="_blank" rel="noopener noreferrer">
              在新标签页核对考试列表
            </a>
          )}
        </p>
      ) : null}
      <fieldset className="grid min-w-0 gap-4" disabled={pending || editingQuestions}>
        <label className="grid gap-2 text-sm font-bold text-ink-800">
          考试名称
          <input
            ref={nameField}
            className="field"
            disabled={coreLocked}
            onChange={(event) => update("title", event.target.value)}
            value={form.title}
          />
        </label>
        <label className="grid gap-2 text-sm font-bold text-ink-800">
          考试说明
          <textarea
            className="field min-h-28"
            disabled={coreLocked}
            onChange={(event) => update("description", event.target.value)}
            value={form.description}
          />
        </label>
        <div className="grid items-start gap-4 md:grid-cols-3">
          <label className="grid gap-2 text-sm font-bold text-ink-800">
            考试类型
            <select
              className="field"
              disabled={lockExamType || coreLocked}
              onChange={(event) => {
                const type = event.target.value as ProblemType;
                update("examType", type);
                onExamTypeChange?.(type);
              }}
              value={form.examType}
            >
              <option value="programming">编程题考试</option>
              <option value="objective">选择判断考试</option>
            </select>
            {lockExamType ? (
              <span className="text-xs font-semibold text-ink-600">
                考试已有题目，移除全部题目后才能修改类型。
              </span>
            ) : null}
          </label>
          <label className="grid gap-2 text-sm font-bold text-ink-800">
            考试时长（分钟）
            <span className="flex items-center gap-2">
            <input
              aria-label="考试时长（分钟）"
              aria-describedby="exam-duration-help"
              ref={durationField}
              className="field"
              disabled={coreLocked}
              min={1}
              onChange={(event) => update("durationMin", event.target.value)}
              type="number"
              value={form.durationMin}
            />
              <span className="shrink-0 text-sm font-medium text-ink-600" aria-hidden>分钟</span>
            </span>
            <span id="exam-duration-help" className="text-xs font-normal text-ink-600">正式考试至少 1 分钟，后台练习不限时。</span>
          </label>
          <label className="grid gap-2 text-sm font-bold text-ink-800">
            状态
            <select
              className="field"
              disabled={endedLocked}
              onChange={(event) => update("status", event.target.value)}
              value={form.status}
            >
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ExamAudiencePicker value={roster} onChange={setRoster} locked={coreLocked} pending={pending} />
        {coreLocked ? (
          <p className="text-xs font-semibold text-ink-600">
            {endedLocked
              ? "考试已经结束，内容和开关均不可再修改。"
              : "已发布考试只能调整 AI 开关或结束考试；若尚无学生记录，可先在列表取消发布后再编辑内容。"}
          </p>
        ) : null}
        <label className="inline-flex items-center gap-3 text-sm font-bold text-ink-800">
          <input
            checked={form.aiEnabled}
            disabled={endedLocked}
            type="checkbox"
            onChange={(event) => update("aiEnabled", event.target.checked)}
          />
          本场考试开启 AI 思路
        </label>
        <p className="-mt-2 text-xs font-semibold text-ink-600">
          关闭后，学生考试答题页不会显示 AI 按钮；选择判断题默认不显示 AI。
        </p>
        {unsavedIds.length > 0 && (
          <p id="unsaved-exam-rows" role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
            题单还有 {unsavedIds.length} 行未保存。请先逐行保存排序和分值，再保存或发布考试。
            <button type="button" className="ml-2 font-bold underline"
              onClick={() => document.getElementById("save-exam-row-" + unsavedIds[0])?.focus()}>
              定位到未保存行
            </button>
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-950/10 pt-4">
        <p className="text-sm font-semibold text-ink-700">
          {form.examType === "objective" ? "选择判断" : "编程题"} · {scope}
          {mode === "create" ? " · 创建后为草稿" : !coreLocked && form.status === "published" ? " · 保存后立即发布并锁定题单" : ""}
        </p>
        <button
          className="btn btn-primary min-w-32 justify-center"
          aria-busy={pending}
          aria-describedby={unsavedIds.length ? "unsaved-exam-rows" : undefined}
          disabled={pending || endedLocked || unsavedIds.length > 0}
          onClick={submit}
          type="button"
        >
          {pending
            ? "保存中..."
            : endedLocked
              ? "考试已结束"
              : mode === "create"
                ? "创建考试"
                : "保存考试"}
        </button>
        </div>
      </fieldset>
    </section>
  );
}
