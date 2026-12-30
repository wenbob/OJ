import { PageHeading } from "@/components/PageHeading";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Clock3 } from "lucide-react";
import { UiBadge } from "@/components/UiBadge";
import { requirePageUser } from "@/lib/auth";
import { getAssignmentProgress } from "@/lib/learningAssignments";
import { prisma } from "@/lib/prisma";
import { getServerNow } from "@/lib/serverTime";

type PageProps = { params: Promise<{ id: string }> };

export default async function StudentAssignmentDetailPage({ params }: PageProps) {
  const user = await requirePageUser("student");
  const assignmentId = Number((await params).id);
  if (!Number.isInteger(assignmentId)) notFound();
  const assignment = await prisma.learningAssignment.findFirst({
    where: { id: assignmentId, studentId: user.id },
    include: { problems: {
      orderBy: { order: "asc" },
      include: { problem: { select: { archivedAt: true } } },
    } },
  });
  if (!assignment) notFound();
  const progress = getAssignmentProgress(assignment.problems);
  const now = getServerNow();
  const overdue = Boolean(
    assignment.status === "active" &&
      !progress.completed &&
      assignment.dueAt &&
      assignment.dueAt.getTime() < now,
  );

  return (
    <>
      <Link className="mb-4 inline-flex items-center gap-2 text-sm font-black text-steel" href="/student/assignments">
        <ArrowLeft size={16} /> 返回专项练习
      </Link>
      <section className="surface overflow-hidden">
        <div className="grid bg-ink-950 text-linen lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0 p-5 [overflow-wrap:anywhere] md:p-6">
            <PageHeading kind="assignment">{assignment.title}</PageHeading>
            <p className="mt-2 whitespace-pre-wrap text-sm font-semibold leading-6 text-[#d7d0c2]">
              {assignment.note || "老师暂未填写额外说明，按顺序完成下面的题目即可。"}
            </p>
            <p className={`mt-5 inline-flex items-center gap-2 text-sm font-black ${overdue ? "text-rose-300" : "text-[#f2d28c]"}`}>
              <Clock3 size={16} />
              {assignment.dueAt
                ? `${overdue ? "已超过截止时间，仍可继续补做" : "截止时间"}：${formatDate(assignment.dueAt)}`
                : "不限截止日期"}
            </p>
          </div>
          <div className="border-t border-white/10 p-6 lg:border-l lg:border-t-0">
            <p className="text-xs font-black uppercase tracking-[0.14em] text-[#bdb5a7]">完成进度</p>
            <p className="data-number mt-2 text-5xl font-black text-[#f2d28c]">{progress.percent}%</p>
            <p className="mt-2 text-sm font-bold text-[#d7d0c2]">
              已完成 {progress.completedCount}/{progress.problemCount} 题
            </p>
            <div role="progressbar" aria-label="本任务完成进度" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-[#d6a44a]" style={{ width: `${progress.percent}%` }} />
            </div>
          </div>
        </div>
      </section>

      <section className="surface mt-6 overflow-clip">
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-ink-950/10 bg-[#fffefa] px-5 py-3">
          <h2 className="text-xl font-bold">{assignment.status === "active" ? "按顺序完成" : "已归档题单"}</h2>
          <span className="text-sm font-bold tabular-nums text-steel">进度 {progress.completedCount} / {progress.problemCount}</span>
        </div>
        <div className="px-5 pb-3">
          <p className="mt-2 text-sm font-semibold text-ink-600">
            {assignment.status === "active" ? "从本页进入并提交 Accepted 才会计入，历史通过记录不会自动抵扣。" : "归档后可继续日常练习，任务进度保持不变。"}
          </p>
        </div>
        <div className="divide-y divide-ink-950/10">
          {assignment.problems.map((item, index) => {
            const completed = Boolean(item.completedAt);
            const href = item.problemId && item.problem && !item.problem.archivedAt
              ? assignment.status === "active"
                ? `/student/problems/${item.problemId}?assignment=${assignment.id}`
                : `/student/problems/${item.problemId}`
              : null;
            const content = (
              <>
                <span className={`flex h-10 w-10 flex-none items-center justify-center border font-black ${completed ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-ink-950/15 bg-white text-ink-700"}`}>
                  {completed ? <CheckCircle2 size={19} /> : index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-ink-950 [overflow-wrap:anywhere]">{item.problemTitle}</span>
                  <span className="mt-1 block text-xs font-bold text-ink-600 [overflow-wrap:anywhere]">
                    {item.problemCategory} · {item.problemDifficulty}
                  </span>
                </span>
                <UiBadge className="shrink-0" tone={!href ? "neutral" : completed ? "success" : assignment.status === "active" ? "accent" : "info"}>
                  {!href ? "题目已移除" : completed ? "已完成" : assignment.status === "active" ? "去完成" : "日常练习"}
                </UiBadge>
              </>
            );
            return href ? (
              <Link className="problem-entry problem-entry-native flex items-center gap-4 p-5" data-accepted={completed} href={href} key={item.id}>
                {content}
              </Link>
            ) : (
              <div className="flex items-center gap-4 bg-stone-50 p-5" key={item.id}>
                {content}
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}
