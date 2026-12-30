import { PageHeading } from "@/components/PageHeading";
import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { ObjectiveSubmissionBreakdown } from "@/components/ObjectiveSubmissionBreakdown";
import { ProblemTypeBadge } from "@/components/ProblemTypeBadge";
import "@/components/recordTable.css";
import { StatusBadge } from "@/components/StatusBadge";
import { requirePageUser } from "@/lib/auth";
import {
  calculateExamScore,
  expireExamRecordIfNeeded,
  getExamEndAt,
} from "@/lib/examScoring";
import { formatDate } from "@/lib/format";
import { studentExamAccess } from "@/lib/examAudience";
import { prisma } from "@/lib/prisma";
import { UiBadge } from "@/components/UiBadge";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function StudentExamResultPage({ params }: PageProps) {
  const user = await requirePageUser("student");
  const { id } = await params;
  const examId = Number(id);
  if (!Number.isInteger(examId)) notFound();

  const [exam, record] = await Promise.all([
    prisma.exam.findUnique({
      where: { id: examId, ...studentExamAccess(user.id) },
      select: {
        id: true,
        title: true,
        description: true,
        durationMin: true,
        status: true,
        examType: true,
        archivedAt: true,
      },
    }),
    expireExamRecordIfNeeded({ examId, userId: user.id }),
  ]);

  if (!exam || !record) notFound();

  const score = await calculateExamScore({
    examId,
    submittedBefore: getExamEndAt(record.startedAt, exam.durationMin),
    userId: user.id,
  });
  const isFinished = record.status === "submitted" || record.status === "expired";
  const reviewSubmissionIds = isFinished
    ? score.problemResults.flatMap((item) =>
        item.reviewSubmissionId === null ? [] : [item.reviewSubmissionId],
      )
    : [];
  const reviewSubmissions =
    reviewSubmissionIds.length > 0
      ? await prisma.submission.findMany({
          where: {
            examId,
            id: { in: reviewSubmissionIds },
            submissionType: "exam",
            userId: user.id,
          },
          select: {
            id: true,
            problemId: true,
            caseResults: {
              orderBy: { caseIndex: "asc" },
              select: {
                actualOutput: true,
                caseIndex: true,
                status: true,
              },
            },
          },
        })
      : [];
  const recordStatus = record.status === "submitted" ? "已交卷" : record.status === "expired" ? "已超时" : "进行中";
  const reviewSubmissionById = new Map(
    reviewSubmissions.map((submission) => [submission.id, submission]),
  );

  return (
    <>
      <section className="surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="arena-kicker">
              Exam Result
            </p>
            <PageHeading kind="exam" className="mt-2">{exam.title}</PageHeading>
            {exam.archivedAt ? <UiBadge className="mt-3">已归档，成绩和提交记录继续保留</UiBadge> : null}
            <div className="mt-3">
              <ProblemTypeBadge type={exam.examType} />
            </div>
            <p className="mt-3 max-w-3xl whitespace-pre-wrap leading-7 text-ink-700">
              {exam.description || "暂无考试说明"}
            </p>
          </div>
          <div className="rounded-xl bg-steel/5 p-4 text-right tabular-nums">
            <StatusBadge status={record.status} label={recordStatus} />
            <p className="mt-3 text-4xl font-black text-steel" aria-label={isFinished ? `总分 ${score.totalScore} 分` : "等待交卷"}>
              {isFinished ? score.totalScore : "-"} 分
            </p>
          </div>
        </div>

        <dl className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <InfoItem label="考试状态" value={exam.archivedAt ? "已归档" : exam.status === "ended" ? "已结束" : "已发布"} />
          <InfoItem label="记录状态" value={recordStatus} />
          <InfoItem label="开始时间" value={formatDate(record.startedAt)} />
          <InfoItem
            label="交卷时间"
            value={record.submittedAt ? formatDate(record.submittedAt) : "尚未交卷"}
          />
        </dl>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link className="btn btn-secondary" href="/student/exams?view=history">返回历史考试</Link>
          <Link className="btn btn-secondary" href={`/student/exam-submissions?examId=${examId}`}>查看本场提交与代码</Link>
        </div>

        {!isFinished ? (
          <div className="mt-6 border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-800">
            考试尚未结束。
            {exam.status === "published" ? (
              <Link className="ml-3 font-black text-steel" href={`/student/exams/${exam.id}/take`}>
                继续考试
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="surface mt-6 overflow-hidden">
        <div className="border-b border-ink-950/10 p-5">
          <h2 className="text-xl font-black">每题结果</h2>
        </div>
        <div className="record-table record-results overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse">
            <thead>
              <tr className="border-b border-ink-950/10 bg-white/55 text-left">
                <th className="table-head px-5 py-3">题目</th>
                <th className="table-head px-5 py-3">最高状态</th>
                <th className="table-head px-5 py-3">得分</th>
                <th className="table-head px-5 py-3">满分</th>
                <th className="table-head px-5 py-3">提交次数</th>
              </tr>
            </thead>
            <tbody>
              {score.problemResults.map((item) => {
                const reviewSubmission =
                  item.reviewSubmissionId === null
                    ? null
                    : reviewSubmissionById.get(item.reviewSubmissionId);
                const validReviewSubmission =
                  reviewSubmission?.problemId === item.problemId
                    ? reviewSubmission
                    : null;

                return (
                  <Fragment key={item.problemId}>
                    <tr className="border-b border-ink-950/10">
                      <td data-label="题目" className="px-5 py-4 font-black">{item.title}</td>
                      <td data-label="最高状态" className="px-5 py-4">
                        <StatusBadge status={item.bestStatus} />
                      </td>
                      <td data-label="得分" className="px-5 py-4 text-sm font-semibold text-ink-700">
                        {item.score}
                      </td>
                      <td data-label="满分" className="px-5 py-4 text-sm font-semibold text-ink-700">
                        {item.maxScore}
                      </td>
                      <td data-label="提交次数" className="px-5 py-4 text-sm font-semibold text-ink-700">
                        {item.submissionCount}
                      </td>
                    </tr>
                    {isFinished && validReviewSubmission ? (
                      <tr className="border-b border-ink-950/10 bg-linen/35">
                        <td className="px-5 pb-5" colSpan={5}>
                          <ObjectiveSubmissionBreakdown
                            caseResults={validReviewSubmission.caseResults}
                            detailHref={`/student/submissions/${validReviewSubmission.id}`}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function InfoItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-ink-950/10 bg-white/60 p-3">
      <dt className="text-xs font-black uppercase tracking-[0.12em] text-ink-600">
        {label}
      </dt>
      <dd className="mt-2 text-sm font-bold tabular-nums text-ink-950">{value}</dd>
    </div>
  );
}
