"use client";

import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { UiBadge } from "@/components/UiBadge";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import { ProblemTypeBadge } from "@/components/ProblemTypeBadge";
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
        <p className="mx-5 mt-4 border border-ink-950/10 bg-white/70 px-3 py-2 text-sm font-semibold text-ink-700">
          {message}
        </p>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-collapse">
          <thead>
            <tr className="border-b border-ink-950/10 bg-white/55 text-left">
              <th className="table-head px-5 py-3">考试名称</th>
              <th className="table-head px-5 py-3">状态</th>
              <th className="table-head px-5 py-3">类型</th>
              <th className="table-head px-5 py-3">题目数</th>
              <th className="table-head px-5 py-3">参加人数</th>
              <th className="table-head px-5 py-3">时长</th>
              <th className="table-head px-5 py-3">创建时间</th>
              <th className="table-head px-5 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {exams.map((exam) => (
              <tr className="border-b border-ink-950/10" key={exam.id}>
                <td className="px-5 py-4">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <p className="font-black">{exam.title}</p>
                    <UiBadge tone={exam.audience?.restricted ? "info" : "neutral"}>
                      {exam.audience?.restricted ? `指定 ${exam.audience._count.members} 人` : "全部学生"}
                    </UiBadge>
                    <UiBadge
                      className="inline-flex max-w-48 border border-clay/25 bg-clay/10 px-2 py-1 text-[10px] font-black text-clay"
                      title={
                        exam.createdBy
                          ? `出卷人：${exam.createdBy.username}`
                          : "出卷人：未记录"
                      }
                    >
                      <span className="truncate">
                        出卷人：{exam.createdBy?.username ?? "未记录"}
                      </span>
                    </UiBadge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm font-semibold text-ink-600">
                    {exam.description || "暂无说明"}
                  </p>
                  {exam.archiveAudits[0] ? <p className="mt-2 text-xs font-semibold text-ink-600">
                    {exam.archiveAudits[0].action === "archive" ? "归档" : "取消归档"}：{exam.archiveAudits[0].operatorUsername} · {formatDate(new Date(exam.archiveAudits[0].createdAt))}
                  </p> : null}
                </td>
                <td className="px-5 py-4">
                  <StatusBadge status={exam.status} />
                  {exam.archivedAt ? <UiBadge className="ml-2">已归档</UiBadge> : null}
                </td>
                <td className="px-5 py-4">
                  <ProblemTypeBadge type={exam.examType} />
                </td>
                <td className="px-5 py-4 text-sm font-semibold text-ink-700">
                  {exam._count.problems}{exam.examType === "objective" ? " 组" : ""}
                </td>
                <td className="px-5 py-4 text-sm font-semibold text-ink-700">{exam._count.records}</td>
                <td className="px-5 py-4 text-sm font-semibold text-ink-700">
                  {exam.durationMin ? `${exam.durationMin} 分钟` : "不限时"}
                </td>
                <td className="px-5 py-4 text-sm font-semibold text-ink-700">
                  {formatDate(new Date(exam.createdAt))}
                </td>
                <td className="px-5 py-4 text-right">
                  <div className="flex flex-wrap justify-end gap-2">
                    {!exam.archivedAt ? <Link
                      className="btn btn-secondary px-3 py-2 text-sm"
                      href={`${basePath}/exams/${exam.id}/practice`}
                    >
                      进入做题
                    </Link> : null}
                    {!exam.archivedAt && exam.status !== "ended" ? <Link
                      className="btn btn-secondary px-3 py-2 text-sm"
                      href={`${basePath}/exams/${exam.id}/edit`}
                    >
                      编辑
                    </Link> : null}
                    <Link
                      className="btn btn-secondary px-3 py-2 text-sm"
                      href={`${basePath}/exams/${exam.id}/records`}
                    >
                      考试记录
                    </Link>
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
                      <button className="btn btn-secondary px-3 py-2 text-sm" disabled={pendingId !== null} type="button" onClick={() => {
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
                  colSpan={8}
                >
                  <AcademyEmptyState compact icon="exam" title={archived ? "暂无归档考试" : "暂无考试"} description={archived ? "已结束的考试归档后会显示在这里，历史成绩和提交继续保留。" : "先创建一场考试，再添加同一题型的题目。"} />
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
