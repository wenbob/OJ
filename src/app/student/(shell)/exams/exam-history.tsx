import { ExamSummary } from "@/components/ExamSummary";
import { NavigationLink } from "@/components/NavigationLink";
import { ExamListHeading } from "./ExamListHeading";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { Pagination } from "@/components/Pagination";
import { calculateExamScore, getExamEndAt } from "@/lib/examScoring";
import { formatDate } from "@/lib/format";
import { readPaginationFromObject, buildPaginationMeta } from "@/lib/pagination";
import { studentExamAccess } from "@/lib/examAudience";
import { prisma } from "@/lib/prisma";

export async function StudentExamHistory({ userId, query }: {
  userId: number; query: Record<string, string | string[] | undefined>;
}) {
  const { page, pageSize, skip } = readPaginationFromObject(query);
  const where = { userId, exam: studentExamAccess(userId), OR: [{ status: { not: "in_progress" } }, { exam: { status: "ended" } }] };
  const [records, total] = await Promise.all([
    prisma.examRecord.findMany({ where, skip, take: pageSize,
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      include: { exam: { select: { id: true, title: true, examType: true, archivedAt: true, durationMin: true } } },
    }),
    prisma.examRecord.count({ where }),
  ]);
  const scores = await Promise.all(records.map(async (record) => record.status === "in_progress" ? null :
    (await calculateExamScore({ examId: record.examId, userId, submittedBefore: getExamEndAt(record.startedAt, record.exam.durationMin) })).totalScore));
  return <>
    <ExamListHeading history total={total} />
    <section className="mt-6 exam-stack" aria-label="历史考试">
      {records.map((record, index) => <article className="surface exam-row" key={record.id}>
        <ExamSummary title={record.exam.title} examType={record.exam.examType}
          status={record.status === "in_progress" ? "unsubmitted" : record.status}
          archived={!!record.exam.archivedAt} durationMin={record.exam.durationMin}
          date={`开始于 ${formatDate(record.startedAt)}${record.submittedAt ? ` · 交卷于 ${formatDate(record.submittedAt)}` : ""}`} />
        <div className="exam-actions exam-score">
          <strong>{scores[index] === null ? "待结算" : `${scores[index]} 分`}</strong>
          <NavigationLink className="btn btn-primary" href={`/student/exams/${record.examId}/result`}>查看成绩与复盘</NavigationLink>
        </div>
      </article>)}
      {records.length === 0 ? <div className="surface"><AcademyEmptyState kind="exam" title="暂无历史考试" description="完成考试后，成绩和复盘记录会显示在这里。" /></div> : null}
    </section>
    <Pagination basePath="/student/exams" {...buildPaginationMeta({ page, pageSize, total })} searchParams={{ view: "history" }} />
  </>;
}
