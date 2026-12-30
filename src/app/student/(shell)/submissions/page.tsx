import "@/components/recordTable.css";
import { InitialContent } from "@/components/InitialContent";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { PageHeading } from "@/components/PageHeading";
import Link from "next/link";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import { Pagination } from "@/components/Pagination";
import { StatusBadge } from "@/components/StatusBadge";
import { requirePageUser } from "@/lib/auth";
import { formatDate, formatRuntime } from "@/lib/format";
import {
  buildPaginationMeta,
  readPaginationFromObject,
} from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function StudentSubmissionsPage(props: PageProps) {
  return <InitialContent kind="submissions"><SubmissionsContent {...props} /></InitialContent>;
}

async function SubmissionsContent({ searchParams }: PageProps) {
  const user = await requirePageUser("student");
  const query = await searchParams;
  const { page, pageSize, skip } = readPaginationFromObject(query);
  const value = typeof query.problemId === "string" ? query.problemId : "";
  const problemId = /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2_147_483_647
    ? Number(value) : undefined;
  const where = { userId: user.id, submissionType: "practice", problemId };
  const [submissions, total] = await Promise.all([
    prisma.submission.findMany({
      where,
      select: {
        id: true, status: true, passedCount: true, totalCount: true,
        language: true, runtimeMs: true, createdAt: true,
        problem: { select: { id: true, title: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: pageSize,
    }),
    prisma.submission.count({ where }),
  ]);
  const pagination = buildPaginationMeta({ page, pageSize, total });

  return (
    <>
      <section className="surface min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink-950/10 p-5">
          <div>
            <p className="arena-kicker">日常练习 · 共 {total} 条</p>
            <PageHeading kind="submission" className="mt-2">日常刷题提交记录</PageHeading>
          </div>
          <Link className="btn btn-secondary" href="/student/exam-submissions">
            查看考试提交
          </Link>
        </div>
        {problemId && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-steel/15 bg-steel/5 px-5 py-2 text-sm font-semibold">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              当前题目 #{problemId} {submissions[0]?.problem.title}
            </span>
            <Link className="btn btn-secondary" href={`/student/submissions?pageSize=${pageSize}`}>清空题目筛选</Link>
          </div>
        )}
        <div className="record-table overflow-x-auto">
          <table className="w-full border-collapse" aria-label="本人日常刷题提交记录">
            <thead>
              <tr className="border-b border-ink-950/10 bg-white/55 text-left">
                <th className="table-head px-5 py-3">题目</th>
                <th className="table-head px-5 py-3">状态</th>
                <th className="table-head px-5 py-3">提交时间</th>
                <th className="table-head px-5 py-3">通过数</th>
                <th className="table-head px-5 py-3">运行时间</th>
                <th className="table-head px-5 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {submissions.map((submission) => (
                <tr className="border-b border-ink-950/10" key={submission.id}>
                  <td data-label="题目" className="px-5 py-3 font-bold">
                    <Link
                      className="inline-block py-2 text-steel hover:underline"
                      href={`/student/problems/${submission.problem.id}`}
                    >
                      {submission.problem.title}
                    </Link>
                  </td>
                  <td data-label="状态" className="col-span-full px-5 py-3">
                    <StatusBadge status={submission.status} />
                  </td>
                  <td data-label="提交时间" className="px-5 py-3 text-sm text-ink-700">
                    <time dateTime={submission.createdAt.toISOString()}>{formatDate(submission.createdAt)}</time>
                  </td>
                  <td data-label="通过数" className="px-5 py-3 text-sm font-semibold text-ink-700">
                    {submission.passedCount}/{submission.totalCount}
                    <span className="sr-only">{submission.language === "Objective" ? " 小题" : " 测试点"}</span>
                  </td>
                  <td data-label="运行时间" className="px-5 py-3 text-sm text-ink-700">
                    {submission.language === "Objective" ? "—" : formatRuntime(submission.runtimeMs)}
                  </td>
                  <td data-label="操作" className="px-5 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <CopyCodeButton
                        endpoint={`/api/submissions/${submission.id}`}
                        idleLabel={submission.language === "Objective" ? "复制答案" : "复制代码"}
                      />
                      <Link
                        className="btn btn-primary px-3 py-2 text-sm"
                        href={`/student/problems/${submission.problem.id}?fromSubmission=${submission.id}`}
                      >
                        继续修改
                      </Link>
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
                    colSpan={6}
                  >
                    <AcademyEmptyState kind="practice"
                      title={problemId ? "本题没有日常提交记录" : "还没有日常刷题提交"}
                      description={problemId ? "考试提交请前往考试记录查看。" : "完成一次提交后，可以在这里查看结果和继续修改。"}
                      href={problemId ? "/student/submissions" : "/student/problems"}
                      action={problemId ? "查看全部日常提交" : "去日常刷题"} />
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <Pagination
          basePath="/student/submissions"
          page={pagination.page}
          pageSize={pagination.pageSize}
          searchParams={problemId ? { problemId: String(problemId) } : {}}
          total={pagination.total}
          totalPages={pagination.totalPages}
        />
      </section>
    </>
  );
}
