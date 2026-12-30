import { InitialContent } from "@/components/InitialContent";
import { ExamSummary } from "@/components/ExamSummary";
import { NavigationLink } from "@/components/NavigationLink";
import { ExamListHeading } from "./ExamListHeading";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { StartExamButton } from "@/components/StartExamButton";
import { requirePageUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { studentExamAccess } from "@/lib/examAudience";
import { prisma } from "@/lib/prisma";
import { StudentExamHistory } from "./exam-history";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function StudentExamsPage(props: PageProps) {
  return <InitialContent kind="exams"><ExamsContent {...props} /></InitialContent>;
}

async function ExamsContent({ searchParams }: PageProps) {
  const user = await requirePageUser("student");
  const query = await searchParams;
  if (query.view === "history") return <StudentExamHistory userId={user.id} query={query} />;
  const exams = await prisma.exam.findMany({
    where: { status: "published", archivedAt: null, ...studentExamAccess(user.id) },
    orderBy: { createdAt: "desc" },
    include: {
      records: {
        where: { userId: user.id },
        select: { status: true },
        take: 1,
      },
      _count: { select: { problems: true } },
    },
  });

  return (
    <>
      <ExamListHeading total={exams.length} />
      <section className="mt-6 exam-stack" aria-label="考试列表">
        {exams.map(exam => {
          const status = exam.records[0]?.status;
          return (
            <div className={`surface exam-row ${status === "in_progress" ? "border-l-4 border-l-steel bg-sky-50/50" : ""}`} key={exam.id}>
              <ExamSummary title={exam.title} examType={exam.examType}
                status={status ?? "available"} description={exam.description}
                problemCount={exam._count.problems} durationMin={exam.durationMin}
                date={`创建于 ${formatDate(exam.createdAt)}`} />
              <div className="exam-actions">
                <NavigationLink className="btn btn-secondary" href={`/student/exams/${exam.id}`}>查看详情</NavigationLink>
                <StartExamButton examId={exam.id} initialStatus={status} />
              </div>
            </div>
          );
        })}
        {exams.length === 0 ? (
          <div className="surface">
            <AcademyEmptyState kind="exam" title="暂无已发布考试" description="等待老师安排新的挑战，先通过日常训练保持手感。" href="/student/problems" action="继续日常刷题" />
          </div>
        ) : null}
      </section>
    </>
  );
}
