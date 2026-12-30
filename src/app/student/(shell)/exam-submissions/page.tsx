import "@/components/recordTable.css";
import { InitialContent } from "@/components/InitialContent";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { PageHeading } from "@/components/PageHeading";
import Link from "next/link";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import { Pagination } from "@/components/Pagination";
import { StatusBadge } from "@/components/StatusBadge";
import { requirePageUser } from "@/lib/auth";
import { studentSubmissionAccess } from "@/lib/examAudience";
import { formatDate, formatRuntime } from "@/lib/format";
import {
  buildPaginationMeta,
  readPaginationFromObject,
} from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function StudentExamSubmissionsPage(props: PageProps) {
  return <InitialContent kind="submissions"><ExamSubmissionsContent {...props} /></InitialContent>;
}

async function ExamSubmissionsContent({ searchParams }: PageProps) {
  const user = await requirePageUser("student");
  const query = await searchParams;
  const { page, pageSize, skip } = readPaginationFromObject(query);
  const requestedExamId = Number(Array.isArray(query.examId) ? query.examId[0] : query.examId);
  const where = {
    ...studentSubmissionAccess(user.id),
    submissionType: "exam",
    ...(Number.isInteger(requestedExamId) && requestedExamId > 0 ? { examId: requestedExamId } : {}),
  };
  const [submissions, total] = await Promise.all([
    prisma.submission.findMany({
      where,
      include: {
        exam: {
          select: {
            id: true,
            title: true,
            status: true,
            archivedAt: true,
            records: {
              where: { userId: user.id },
              select: { status: true },
              take: 1,
            },
          },
        },
        problem: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
    }),
    prisma.submission.count({ where }),
  ]);
  const pagination = buildPaginationMeta({ page, pageSize, total });

  return (
    <>
      <section className="surface overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink-950/10 p-5">
          <div>
            <p className="arena-kicker">
              Exam Submissions
            </p>
            <PageHeading kind="submission" className="mt-2">模拟考试提交记录</PageHeading>
          </div>
          <Link className="btn btn-secondary" href="/student/submissions">
            查看日常提交
          </Link>
        </div>
        <div className="record-table overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse">
            <thead>
              <tr className="border-b border-ink-950/10 bg-white/55 text-left">
                <th className="table-head px-5 py-3">ID</th>
                <th className="table-head px-5 py-3">考试</th>
                <th className="table-head px-5 py-3">题目</th>
                <th className="table-head px-5 py-3">状态</th>
                <th className="table-head px-5 py-3">测试点</th>
                <th className="table-head px-5 py-3">运行时间</th>
                <th className="table-head px-5 py-3">提交时间</th>
                <th className="table-head px-5 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {submissions.map((submission) => (
                <tr className="border-b border-ink-950/10" key={submission.id}>
                  <td data-label="ID" className="px-5 py-4 text-sm font-black">{submission.id}</td>
                  <td data-label="考试" className="px-5 py-4 font-black">
                    {submission.exam ? (
                      <Link
                        className="hover:text-steel"
                        href={`/student/exams/${submission.exam.id}`}
                      >
                        {submission.exam.title}
                      </Link>
                    ) : (
                      "历史考试关联缺失"
                    )}
                  </td>
                  <td data-label="题目" className="px-5 py-4 font-black">
                    {submission.exam ? (
                      <Link
                        className="hover:text-steel"
                        href={submission.exam.status === "published" && !submission.exam.archivedAt && submission.exam.records[0]?.status === "in_progress"
                          ? `/student/exams/${submission.exam.id}/take?problemId=${submission.problem.id}`
                          : `/student/submissions/${submission.id}`}
                      >
                        {submission.problem.title}
                      </Link>
                    ) : (
                      submission.problem.title
                    )}
                  </td>
                  <td data-label="状态" className="px-5 py-4">
                    <StatusBadge status={submission.status} />
                  </td>
                  <td data-label="测试点" className="px-5 py-4 text-sm font-semibold text-ink-700">
                    {submission.passedCount}/{submission.totalCount}
                  </td>
                  <td data-label="运行时间" className="px-5 py-4 text-sm font-semibold text-ink-700">
                    {formatRuntime(submission.runtimeMs)}
                  </td>
                  <td data-label="提交时间" className="px-5 py-4 text-sm font-semibold text-ink-700">
                    {formatDate(submission.createdAt)}
                  </td>
                  <td data-label="操作" className="px-5 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <CopyCodeButton
                        endpoint={`/api/submissions/${submission.id}`}
                      />
                      {submission.exam?.status === "published" && !submission.exam.archivedAt && submission.exam.records[0]?.status === "in_progress" ? (
                        <Link
                          className="btn btn-primary px-3 py-2 text-sm"
                          href={`/student/exams/${submission.exam.id}/take?problemId=${submission.problem.id}&fromSubmission=${submission.id}`}
                        >
                          继续修改
                        </Link>
                      ) : null}
                      <Link
                        className="btn btn-secondary px-3 py-2 text-sm"
                        href={`/student/submissions/${submission.id}`}
                      >
                        查看详情
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
              {submissions.length === 0 ? (
                <tr>
                  <td
                    className="px-5 py-12 text-center text-sm font-semibold text-ink-600"
                    colSpan={8}
                  >
                    <AcademyEmptyState kind="exam" title="还没有模拟考试提交" description="参加考试并提交后，可以在这里查看历史记录。" href="/student/exams" action="查看模拟考试" />
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <Pagination
          basePath="/student/exam-submissions"
          page={pagination.page}
          pageSize={pagination.pageSize}
          searchParams={query}
          total={pagination.total}
          totalPages={pagination.totalPages}
        />
      </section>
    </>
  );
}
