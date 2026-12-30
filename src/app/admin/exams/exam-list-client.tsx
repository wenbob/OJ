"use client";

import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { UiBadge } from "@/components/UiBadge";
import { NavigationLink } from "@/components/NavigationLink";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { useManagementConfirm } from "../_components/ManagementConfirm";
import { ExamSummary } from "@/components/ExamSummary";
import { formatDate } from "@/lib/format";

const labels = {
  publish: ["发布", "发布中…", "已发布"],
  unpublish: ["取消发布", "取消中…", "已恢复为草稿"],
  end: ["结束考试", "结束中…", "已结束"],
  archive: ["归档", "归档中…", "已归档，成绩与提交记录保留"],
  restore: ["取消归档", "恢复中…", "已取消归档，考试仍保持已结束"],
  delete: ["删除草稿", "删除中…", "草稿已删除"],
};
type Operation = keyof typeof labels;

type ExamListItem = {
  id: number;
  title: string;
  description: string | null;
  durationMin: number | null;
  status: string;
  examType: string;
  paperRevision: string | null;
  audience: { restricted: boolean; revision: number; _count: { members: number } } | null;
  archivedAt: string | null;
  createdAt: Date | string;
  createdBy: {
    role: string;
    username: string;
  } | null;
  _count: { problems: number; records: number; submissions: number; aiConversations: number; archiveAudits: number };
  archiveAudits: Array<{ action: string; operatorUsername: string; operatorRole: string; createdAt: string }>;
};

export function ExamListClient({
  basePath,
  exams,
  archived,
}: {
  basePath: "/admin" | "/teacher";
  exams: ExamListItem[];
  archived: boolean;
}) {
  const router = useRouter();
  const { confirmAction, confirmation } = useManagementConfirm();
  const [notice, setNotice] = useState<{ id: number; text: string; failed: boolean } | null>(null);
  const [pending, setPending] = useState<{ id: number; action: Operation } | null>(null);
  const [refreshing, refresh] = useTransition();
  const inFlight = useRef(false);

  async function mutate(exam: ExamListItem, action: Operation) {
    if (inFlight.current || refreshing) return;
    const { id, title, audience, _count } = exam;
    const scope = audience?.restricted ? "指定 " + audience._count.members + " 名学生" : "全部学生";
    if (action === "end" || action === "delete") {
      const ending = action === "end";
      if (!await confirmAction({
        title: ending ? "结束考试？" : "永久删除这份草稿？",
        details: ending
          ? "学生将不能继续作答，已收到的提交会继续评测并计分。考试结束后不能重新发布。"
          : "该草稿没有考试历史。考试和题单将被永久删除，无法恢复。日常题库中的题目保留。",
        objects: ["《" + title + "》", scope + " · " + _count.problems + " 道题"],
        action: ending ? "确认结束考试" : "永久删除",
        destructive: true,
      })) return;
    }
    if (action === "archive" || action === "restore") {
      const text = action === "restore"
        ? "取消归档《" + title + "》后，将回到未归档列表，考试仍保持已结束。"
        : "归档《" + title + "》后，将移入已归档列表，学生成绩、代码和提交记录继续保留。";
      if (!window.confirm(text)) return;
    }

    let url = "/api/admin/exams/" + id;
    if (action !== "delete") url += "/" + (action === "restore" ? "archive" : action);
    if (action === "publish") {
      const expected = new URLSearchParams({
        audienceRevision: String(audience?.revision ?? 0),
        problemCount: String(_count.problems),
        paperRevision: exam.paperRevision ?? "",
      });
      if (audience?.restricted) expected.set("audienceCount", String(audience._count.members));
      url += "?" + expected;
    }

    inFlight.current = true;
    setNotice(null);
    setPending({ id, action });
    try {
      const response = await fetch(url, { method: action === "delete" || action === "restore" ? "DELETE" : "POST" });
      const data = await response.json();
      if (!response.ok) {
        setNotice({ id, failed: true, text: typeof data.error === "string" ? data.error : labels[action][0] + "失败" });
        return;
      }
      if (action === "delete" ? data.ok !== true : data.exam?.id !== id) throw new Error();

      setNotice({ id, failed: false, text: "《" + title + "》" + labels[action][2] });
      refresh(() => router.refresh());
    } catch {
      setNotice({ id, failed: true, text: "网络异常，操作失败，请检查连接后重试" });
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  function actionButton(exam: ExamListItem, action: Operation) {
    const busy = pending?.id === exam.id && pending.action === action;
    const danger = action === "end" || action === "delete";
    return (
      <button className={danger ? "btn btn-danger" : "btn btn-secondary"}
        type="button" aria-busy={busy} disabled={!!pending || refreshing}
        onClick={() => void mutate(exam, action)}>
        {labels[action][busy ? 1 : 0]}
      </button>
    );
  }

  const feedback = notice && (
    <p role={notice.failed ? "alert" : "status"} className="manage-response">
      <span>{notice.text}</span>
      {notice.failed && notice.text.startsWith("网络异常") && <span className="block">请先刷新核对考试状态，避免重复操作。</span>}
    </p>
  );
  return (
    <>
      {confirmation}
      {notice && !exams.some(exam => exam.id === notice.id) ? feedback : null}
      <table className="exam-table">
        <thead className="sr-only"><tr>
          <th scope="col">考试信息</th>
          <th scope="col">操作</th>
        </tr></thead>
        <tbody>
          {exams.map(exam => (
            <tr className="exam-row" aria-busy={pending?.id === exam.id} key={exam.id}>
              <td>
                <ExamSummary title={exam.title} status={exam.status} examType={exam.examType}
                  archived={!!exam.archivedAt} description={exam.description}
                  pending={pending?.id === exam.id} participants={exam._count.records}
                  durationMin={exam.durationMin} problemCount={exam._count.problems}
                  date={`创建于 ${formatDate(new Date(exam.createdAt))}`}
                  additional={<div className="exam-audience">
                    <UiBadge tone={exam.audience?.restricted ? "info" : "neutral"}>
                      {exam.audience?.restricted ? `指定 ${exam.audience._count.members} 人` : "全部学生"}
                    </UiBadge>
                    <span>出卷人　{exam.createdBy?.username ?? "未记录"}</span>
                    {exam.archiveAudits[0] && <span>
                      {exam.archiveAudits[0].action === "archive" ? "归档" : "取消归档"}　{exam.archiveAudits[0].operatorUsername} · {formatDate(new Date(exam.archiveAudits[0].createdAt))}
                    </span>}
                  </div>} />
              </td>
              <td className="exam-controls">
                <div className="exam-actions">
                  {!exam.archivedAt && exam.status !== "ended" && (
                    <NavigationLink className={exam.status === "draft" ? "btn btn-primary" : "btn btn-secondary"}
                      href={basePath + "/exams/" + exam.id + "/edit"}>编辑</NavigationLink>
                  )}
                  <NavigationLink className={exam.status === "draft" ? "btn btn-secondary" : "btn btn-primary"}
                    href={basePath + "/exams/" + exam.id + "/records"}>考试记录</NavigationLink>
                  {!exam.archivedAt && <NavigationLink className="btn btn-secondary" href={basePath + "/exams/" + exam.id + "/practice"}>进入做题</NavigationLink>}
                </div>
                <div className="exam-actions exam-management">
                  {!exam.archivedAt && exam.status === "published" ? (
                    <>
                      {actionButton(exam, "unpublish")}
                      {actionButton(exam, "end")}
                    </>
                  ) : null}
                  {!exam.archivedAt && exam.status === "draft" && actionButton(exam, "publish")}
                  {exam.status === "ended" && actionButton(exam, exam.archivedAt ? "restore" : "archive")}
                  {!exam.archivedAt && exam.status === "draft" && exam._count.records === 0 &&
                    exam._count.submissions === 0 && exam._count.aiConversations === 0 &&
                    exam._count.archiveAudits === 0 && actionButton(exam, "delete")}
                </div>
                {!exam.archivedAt && exam.status === "draft" && (
                  <p className="mt-2 text-xs text-ink-600">发布后锁定题单，{exam.audience?.restricted ? "指定学生" : "全部学生"}可参加。</p>
                )}
                {notice?.id === exam.id && feedback}
              </td>
            </tr>
          ))}
          {exams.length === 0 ? (
            <tr>
              <td
                className="px-5 py-12 text-center text-sm font-semibold text-ink-600"
                colSpan={2}
              >
                <AcademyEmptyState compact icon="exam" title={archived ? "暂无归档考试" : "暂无考试"} description={archived ? "已结束的考试归档后会显示在这里，历史成绩和提交继续保留。" : "先创建一场考试，再添加同一题型的题目。"} />
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </>
  );
}
