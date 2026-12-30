import { PageHeading } from "@/components/PageHeading";
import Link from "next/link";
import { Archive, ArrowRight, CheckCircle2, Target } from "lucide-react";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { requirePageUser } from "@/lib/auth";
import { practiceDate } from "@/lib/objectivePracticeShared";
import { getStudentTasks, type StudentTasks } from "@/lib/studentTasks";
import { StudentTaskPanel, TaskProgress } from "@/components/StudentTaskPanel";

export default async function StudentAssignmentsPage() {
  const user = await requirePageUser("student");
  const tasks = await getStudentTasks(user.id, true);
  const { active, completed, archived, examBlocked, total } = tasks;
  const hasProgramming = active.length + completed.length + archived.length > 0;

  return (
    <>
      <section className="surface overflow-hidden">
        <div className="grid bg-ink-950 text-linen md:grid-cols-[1fr_auto]">
          <div className="p-5 md:p-6">
            <PageHeading kind="assignment">专项练习</PageHeading>
            <p className="mt-2 max-w-2xl text-sm font-semibold leading-6 text-[#d7d0c2]">
              编程专项要从任务入口重新通过。客观题复习单可反复订正，小测只能提交一次。
            </p>
          </div>
          <div className="grid min-w-0 grid-cols-2 border-t md:min-w-64 border-white/10 md:border-l md:border-t-0">
            <HeaderStat label="编程专项待完成" value={active.length} />
            <HeaderStat label={examBlocked ? "考试期间暂停" : "客观题待完成"} value={examBlocked ? "—" : total - active.length} />
          </div>
        </div>
      </section>

      <StudentTaskPanel tasks={tasks} />
      {examBlocked && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--arena-warning-bg)] px-4 py-2 text-sm text-[var(--arena-warning)]">
          客观题任务已暂停，交卷后可继续查看复习单和小测。
          <Link href="/student/exams" className="inline-flex min-h-11 items-center gap-1 font-bold hover:underline">查看考试 <ArrowRight aria-hidden size={15} /></Link>
        </div>
      )}
      {!total && !examBlocked && (
        <Link className="surface arena-link-card mt-5 flex flex-wrap items-center justify-between gap-3 p-4" href="/student/objective-practice">
          <span className="font-bold text-steel">客观题复习与小测</span>
          <span className="inline-flex items-center gap-2 text-sm text-ink-700">查看全部任务与作答记录 <ArrowRight size={15} /></span>
        </Link>
      )}

      {!hasProgramming && !total && !examBlocked ? (
        <section className="surface mt-6">
          <AcademyEmptyState kind="assignment" title="暂时没有编程专项" description="继续完成日常刷题，老师会根据你的训练情况安排更有针对性的练习。" href="/student/problems" action="先去日常刷题" />
        </section>
      ) : hasProgramming ? (
        <div className="mt-7 grid gap-8">
          <AssignmentGroup assignments={active} title="进行中" />
          <AssignmentGroup assignments={completed} title="已完成" />
          <AssignmentGroup assignments={archived} title="已归档" />
        </div>
      ) : null}
    </>
  );
}

function AssignmentGroup({
  assignments,
  title,
}: {
  assignments: StudentTasks["active"];
  title: string;
}) {
  if (assignments.length === 0) return null;
  return (
    <section>
      <div className="mb-3 flex items-center gap-2">
        {title === "已完成" ? <CheckCircle2 className="text-emerald-700" size={19} /> : null}
        {title === "已归档" ? <Archive className="text-ink-500" size={19} /> : null}
        {title === "进行中" ? <Target className="text-clay" size={19} /> : null}
        <h2 className="text-xl font-black text-ink-950">编程专项 · {title}</h2>
        <span className="text-xs font-black text-ink-500">{assignments.length} 份</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {assignments.map((assignment) => (
          <Link
            className="arena-link-card surface flex min-w-0 flex-col p-4 sm:p-5"
            href={`/student/assignments/${assignment.id}`}
            key={assignment.id}
          >
            <div className="mb-4 flex flex-1 items-start justify-between gap-4">
              <div className="min-w-0">
                <h3 className="[overflow-wrap:anywhere] text-lg font-bold text-ink-950">{assignment.title}</h3>
                <p className={`mt-1 text-sm font-semibold ${title === "进行中" && assignment.overdue ? "text-[var(--arena-warning)]" : "text-ink-600"}`}>
                  {assignment.dueAt ? `${practiceDate(assignment.dueAt.toISOString())} ${title === "进行中" && assignment.overdue ? "已逾期，可补做" : "截止"}` : "不限截止日期"}
                </p>
              </div>
              <span className="data-number text-2xl font-black text-steel">
                {assignment.progress.percent}%
              </span>
            </div>
            <TaskProgress label={`${assignment.title}完成进度`} total={assignment.progress.problemCount} completed={assignment.progress.completedCount} />
            <div className="mt-3 flex items-center justify-between text-xs font-bold text-ink-600">
              <span>
                {assignment.progress.completedCount}/{assignment.progress.problemCount} 题完成
              </span>
              <span className="inline-flex items-center gap-1 text-clay">
                查看任务 <ArrowRight size={14} />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function HeaderStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex min-h-28 flex-col justify-center border-r border-white/10 px-5 last:border-r-0">
      <span className="data-number text-3xl font-black text-[#f2d28c]">{value}</span>
      <span className="mt-1 text-xs font-bold text-[#d7d0c2]">{label}</span>
    </div>
  );
}
