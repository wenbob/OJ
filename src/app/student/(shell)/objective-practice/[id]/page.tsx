import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeading } from "@/components/PageHeading";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { UiBadge } from "@/components/UiBadge";
import { requirePageUser } from "@/lib/auth";
import { practiceDetail } from "@/lib/objectivePractice";
import { PracticeError } from "@/lib/objectivePracticeSource";
import { practiceDate, practiceLabels } from "@/lib/objectivePracticeShared";
import { PracticeSheet } from "./practice-sheet";

export default async function PracticeTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser("student");
  const task = await practiceDetail(user.id, Number((await params).id)).catch(error => {
    if (error instanceof PracticeError && error.status === 404) notFound();
    if (error instanceof PracticeError && error.status === 403) return null;
    throw error;
  });
  if (!task) {
    return <section className="surface"><AcademyEmptyState compact kind="exam" title="正在参加考试" description="请先完成正式考试，再来查看复习任务。" /></section>;
  }
  return (
    <div className="grid min-w-0 gap-4">
      <Link href="/student/objective-practice" className="inline-flex items-center gap-1 justify-self-start text-sm font-bold text-steel">
        <ArrowLeft size={15} />返回客观题任务
      </Link>
      <section className="surface grid min-w-0 gap-3 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <UiBadge tone="info">{practiceLabels[task.mode]}</UiBadge>
          <span className="text-xs font-bold text-ink-600">{task.itemCount} 题 · 共 {task.totalScore} 分</span>
          {task.dueAt && <span className="text-xs text-ink-600">{practiceDate(task.dueAt)} 截止（北京时间）</span>}
        </div>
        <PageHeading kind="review" className="break-words">{task.title}</PageHeading>
        <p className="text-sm text-ink-600">{task.mode === "quiz" ? "小测只能提交一次，请检查后再提交。" : "复习单可以反复订正，全部答对后完成。"}</p>
        {task.note && <p className="whitespace-pre-wrap break-words border-l-2 border-clay pl-3 text-sm leading-6">{task.note}</p>}
      </section>
      <PracticeSheet task={task} studentId={user.id} key={`${user.id}-${task.id}-${task.attemptCount}`} />
    </div>
  );
}
