import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { PageHeading } from "@/components/PageHeading";
import { Pagination } from "@/components/Pagination";
import { UiBadge } from "@/components/UiBadge";
import { requirePageUser } from "@/lib/auth";
import { practiceList } from "@/lib/objectivePractice";
import { PracticeError } from "@/lib/objectivePracticeSource";
import { practiceDate, practiceLabels } from "@/lib/objectivePracticeShared";
import { readPaginationFromObject } from "@/lib/pagination";

export default async function StudentObjectivePractice({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageUser("student");
  const { page } = readPaginationFromObject(await searchParams);
  const list = await practiceList(user.id, Math.min(page, 1_000_000)).catch(error => {
    if (error instanceof PracticeError && error.status === 403) return null;
    throw error;
  });
  if (!list) return <PracticeUnavailable />;
  return (
    <div className="grid min-w-0 gap-5">
      <section className="surface p-5 sm:p-7">
        <PageHeading kind="review">客观题复习与小测</PageHeading>
        <p className="mt-2 text-sm leading-6 text-ink-600">
          复习单可以反复订正，小测只能提交一次。任务结果不计入天梯积分或正式考试成绩。
        </p>
      </section>
      {!list.tasks.length ? (
        <section className="surface">
          <AcademyEmptyState kind="assignment" title="还没有客观题任务"
            description="老师下发的选择题和判断题会显示在这里。" href="/student/problems?problemType=objective" action="去练习选择判断题" />
        </section>
      ) : (
        <section className="surface min-w-0 divide-y divide-ink-950/10">
          {list.tasks.map(task => (
            <Link href={`/student/objective-practice/${task.id}`} key={task.id}
              className="arena-link-card flex min-w-0 flex-wrap items-center justify-between gap-4 p-5">
              <div className="grid min-w-0 gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <UiBadge tone={task.mode === "quiz" ? "warning" : "info"}>{practiceLabels[task.mode]}</UiBadge>
                  <UiBadge tone={task.completedAt ? "success" : task.closed || task.paused ? "neutral" : "accent"}>
                    {task.completedAt ? "已完成" : task.closed ? "已截止" : task.paused ? "已暂停" : task.attemptCount ? "待订正" : "待作答"}
                  </UiBadge>
                  {task.attemptCount > 0 && <span className="text-sm font-semibold tabular-nums text-ink-700">最近答对 {task.correctCount}/{task.itemCount}</span>}
                </div>
                <h2 className="text-lg font-bold [overflow-wrap:anywhere]">{task.title}</h2>
                <p className="text-xs font-semibold text-ink-600">
                  {task.itemCount} 题 · {task.totalScore} 分 · {task.dueAt ? `${practiceDate(task.dueAt)} 截止（北京时间）` : "无截止时间"}
                </p>
              </div>
              <span className="flex flex-wrap items-center gap-3 text-sm font-bold text-steel">
                {task.attemptCount ? !task.completedAt && !task.closed && !task.paused ? "继续订正" : "查看作答" : task.closed || task.paused ? "查看任务" : "开始答题"} <ArrowRight size={16} />
              </span>
            </Link>
          ))}
          {list.totalPages > 1 && <Pagination basePath="/student/objective-practice" {...list} />}
        </section>
      )}
    </div>
  );
}

function PracticeUnavailable() {
  return <section className="surface"><AcademyEmptyState compact kind="exam" title="正在参加考试" description="请先完成正式考试，再来查看复习任务。" /></section>;
}
