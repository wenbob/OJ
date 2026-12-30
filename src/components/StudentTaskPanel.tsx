import { ArrowRight } from "lucide-react";
import { NavigationLink } from "@/components/NavigationLink";
import { PageHeading } from "@/components/PageHeading";
import { UiBadge } from "@/components/UiBadge";
import { practiceDate, practiceLabels } from "@/lib/objectivePracticeShared";
import type { StudentTask, StudentTasks } from "@/lib/studentTasks";

const labels = { programming: "编程专项", ...practiceLabels };

export function TaskProgress({ completed, total, label }: { completed: number; total: number; label: string }) {
  if (total < 1) return null;
  return (
    <div aria-label={label} aria-valuemax={total} aria-valuemin={0} aria-valuenow={completed}
      aria-valuetext={`${completed} / ${total} 题`} className="academy-progress-track" role="progressbar">
      <div className="academy-progress-value" style={{ width: `${completed / total * 100}%`,
        backgroundColor: completed === total ? "var(--arena-success)" : "var(--arena-steel)" }} />
    </div>
  );
}

export function StudentTaskPanel({ tasks }: { tasks: StudentTasks }) {
  if (!tasks.total) return null;
  const columns = tasks.next.length === 3 ? "lg:grid-cols-3" : tasks.next.length === 2 ? "md:grid-cols-2" : "";
  return (
    <section className="surface mt-5 min-w-0 overflow-hidden" aria-label="学习待办">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <PageHeading as="h2" kind="assignment" size="content">老师布置的任务</PageHeading>
          <UiBadge tone="accent">{tasks.total} 份待完成</UiBadge>
        </div>
        {!tasks.examBlocked && (
          <NavigationLink className="text-sm font-bold text-steel" href="/student/objective-practice">
            客观题复习与小测 <ArrowRight aria-hidden="true" size={15} />
          </NavigationLink>
        )}
      </div>
      <div className={`grid min-w-0 gap-px border-t border-ink-950/10 bg-ink-950/10 ${columns}`}>
        {tasks.next.map(task => <TaskLink key={task.mode} task={task} />)}
      </div>
    </section>
  );
}

export function describeTask(task: StudentTask) {
  const programming = task.mode === "programming";
  const href = programming ? `/student/assignments/${task.id}` : `/student/objective-practice/${task.id}`;
  const action = programming ? task.overdue ? "继续补做" : "继续练习" : task.needsCorrection ? "去订正" : "开始答题";
  const detail = programming ? "已完成 " + task.completedCount + "/" + task.itemCount + " 题"
    : task.needsCorrection ? "最近答对 " + task.completedCount + "/" + task.itemCount + " 题"
      : task.itemCount + " 题 · " + (task.mode === "quiz" ? "仅一次提交" : "可反复订正");
  return { href, action, detail, label: labels[task.mode] };
}

export function TaskDeadline({ task }: { task: StudentTask }) {
  if (!task.dueAt) return <span>无截止时间</span>;
  const iso = task.dueAt.toISOString();
  return (
    <time className={task.overdue ? "text-clay" : ""} dateTime={iso}>
      {practiceDate(iso)} {task.overdue ? "已逾期，可补做" : "截止"}
    </time>
  );
}

export function TaskLink({ task }: { task: StudentTask }) {
  const { href, action, detail, label } = describeTask(task);
  return (
    <NavigationLink href={href} contentAs="div" contentClassName="!grid w-full min-w-0 gap-1.5"
      className="block min-w-0 bg-[var(--arena-paper-strong)] px-4 py-3 transition-colors hover:bg-[var(--arena-info-bg)] focus-visible:-outline-offset-2 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-steel">
        <span>
          {label} · {task.pendingCount} 份
          {task.correctionCount > 0 && <span className="text-clay"> · {task.correctionCount} 份待订正</span>}
        </span>
        <span className="inline-flex items-center gap-1">{action} <ArrowRight aria-hidden="true" size={15} /></span>
      </div>
      <span className="line-clamp-2 min-w-0 font-bold [overflow-wrap:anywhere]">
        {task.needsCorrection && <span className="mr-2 text-sm text-clay">待订正</span>}
        {task.title}
      </span>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-600">
        <span>{detail}</span>
        <TaskDeadline task={task} />
      </div>
      {task.mode === "programming" && (
        <TaskProgress completed={task.completedCount} total={task.itemCount} label="专项练习完成进度" />
      )}
    </NavigationLink>
  );
}
