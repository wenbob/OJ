"use client";

import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { UiBadge } from "@/components/UiBadge";
import { NavigationLink } from "@/components/NavigationLink";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ExamSummary } from "@/components/ExamSummary";
import { formatDate } from "@/lib/format";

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
  const [message, setMessage] = useState("");
  const [pendingId, setPendingId] = useState<number | null>(null);

  async function mutate(url: string, options?: RequestInit) {
    setMessage("");
    setPendingId(Number(url.match(/exams\/(\d+)/)?.[1] ?? 0) || null);
    try {
      const response = await fetch(url, options);
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setMessage(data.error ?? "操作失败");
        return;
      }

      setMessage("操作成功");
      router.refresh();
    } catch {
      setMessage("网络异常，操作失败，请检查连接后重试");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <>
      {message ? (
        <p role={message === "操作成功" ? "status" : "alert"} className="exam-message">
          {message}
        </p>
      ) : null}
      <table className="exam-table">
        <thead className="sr-only"><tr>
          <th scope="col">考试信息</th>
          <th scope="col">操作</th>
        </tr></thead>
        <tbody>
          {exams.map(exam => (
            <tr className="exam-row" aria-busy={pendingId === exam.id} key={exam.id}>
              <td>
                <ExamSummary title={exam.title} status={exam.status} examType={exam.examType}
                  archived={!!exam.archivedAt} description={exam.description}
                  pending={pendingId === exam.id} participants={exam._count.records}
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
                  {!exam.archivedAt && <NavigationLink className="btn btn-primary" href={`${basePath}/exams/${exam.id}/practice`}>进入做题</NavigationLink>}
                  {!exam.archivedAt && exam.status !== "ended" && <NavigationLink className="btn btn-secondary" href={`${basePath}/exams/${exam.id}/edit`}>编辑</NavigationLink>}
                  <NavigationLink className="btn btn-secondary" href={`${basePath}/exams/${exam.id}/records`}>考试记录</NavigationLink>
                </div>
                <div className="exam-actions exam-management">
                  {!exam.archivedAt && exam.status === "published" ? (
                    <>
                    <button
                      className="btn btn-secondary px-3 py-2 text-sm"
                      disabled={pendingId === exam.id}
                      onClick={() =>
                        mutate(`/api/admin/exams/${exam.id}/unpublish`, {
                          method: "POST",
                        })
                      }
                      type="button"
                    >
                      取消发布
                    </button>
                    <button className="btn btn-danger px-3 py-2 text-sm" disabled={pendingId !== null} type="button" onClick={() => {
                      if (window.confirm(`确定结束考试《${exam.title}》吗？学生将不能继续作答，已收到的提交会继续评测并计分。`)) {
                        mutate(`/api/admin/exams/${exam.id}/end`, { method: "POST" });
                      }
                    }}>结束考试</button>
                    </>
                  ) : !exam.archivedAt && exam.status === "draft" ? (
                    <button
                      className="btn btn-primary px-3 py-2 text-sm"
                      disabled={pendingId === exam.id}
                      onClick={() => {
                        const expected = new URLSearchParams({
                          audienceRevision: String(exam.audience?.revision ?? 0),
                          problemCount: String(exam._count.problems),
                          paperRevision: exam.paperRevision ?? "",
                        });
                        if (exam.audience?.restricted) {
                          expected.set("audienceCount", String(exam.audience._count.members));
                        }
                        mutate(`/api/admin/exams/${exam.id}/publish?${expected}`, { method: "POST" });
                      }}
                      type="button"
                    >
                      发布
                    </button>
                  ) : null}
                  {exam.status === "ended" ? <button className="btn btn-secondary px-3 py-2 text-sm" disabled={pendingId !== null} type="button" onClick={() => {
                    const text = exam.archivedAt
                      ? `取消归档《${exam.title}》后，将回到未归档列表，考试仍保持已结束。`
                      : `归档《${exam.title}》后，将移入已归档列表，学生成绩、代码和提交记录继续保留。`;
                    if (window.confirm(text)) mutate(`/api/admin/exams/${exam.id}/archive`, { method: exam.archivedAt ? "DELETE" : "POST" });
                  }}>{exam.archivedAt ? "取消归档" : "归档"}</button> : null}
                  {!exam.archivedAt && exam.status === "draft" && exam._count.records === 0 && exam._count.submissions === 0 && exam._count.aiConversations === 0 && exam._count.archiveAudits === 0 ? <button
                    className="btn btn-danger px-3 py-2 text-sm"
                    disabled={pendingId === exam.id}
                    onClick={() => {
                      if (
                        !window.confirm(
                          `确定永久删除草稿《${exam.title}》及其题单吗？该草稿没有考试历史，删除后无法恢复。`,
                        )
                      ) {
                        return;
                      }
                      mutate(`/api/admin/exams/${exam.id}`, {
                        method: "DELETE",
                      });
                    }}
                    type="button"
                  >
                    删除草稿
                  </button> : null}
                </div>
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
