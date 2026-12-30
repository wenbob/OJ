import type { ReactNode } from "react";
import { AcademyIllustration } from "@/components/AcademyIllustration";
import { ArrowRight, ChevronRight } from "lucide-react";
import { NavigationLink } from "@/components/NavigationLink";
import { PageHeading } from "@/components/PageHeading";
import { describeTask, TaskDeadline, TaskLink, TaskProgress } from "@/components/StudentTaskPanel";
import { UiBadge } from "@/components/UiBadge";
import { UiIcon } from "@/components/UiIcon";
import type { StudentReviewSummary } from "@/lib/learningReview";
import { getServerNow } from "@/lib/serverTime";
import type { StudentTasks } from "@/lib/studentTasks";
import styles from "./StudentToday.module.css";

type TodayProps = {
  tasks: StudentTasks;
  review: StudentReviewSummary;
  problemCount: number;
  rank?: ReactNode;
  podium?: ReactNode;
  latest?: ReactNode;
};

function resumeHref(resume: NonNullable<StudentReviewSummary["resume"]>) {
  return `/student/problems/${resume.problemId}?fromSubmission=${resume.submissionId}`;
}

function focusFor({ tasks, review, problemCount }: TodayProps) {
  if (tasks.examBlocked) return {
    label: "模拟考试", title: "你有一场考试正在进行",
    detail: "请先完成考试，再继续今天的练习。", action: "查看考试", href: "/student/exams",
  };

  const task = tasks.next[0];
  if (task) return { ...describeTask(task), title: task.title };
  if (review.resume) return {
    label: "日常编程", title: review.resume.title, detail: "上次提交未通过，可以接着修改代码。",
    action: "继续编程", href: resumeHref(review.resume),
  };
  if (review.pendingProblemCount) return {
    label: "错题本", title: "先攻克一道错题", detail: `还有 ${review.pendingProblemCount} 道题从未通过。`,
    action: "去攻克", href: "/student/review?status=pending",
  };
  if (review.revisitProblemCount) return {
    label: "错题本", title: "回顾最近又做错的题", detail: `有 ${review.revisitProblemCount} 道题曾经通过，最近一次没有通过。`,
    action: "去复习", href: "/student/review?status=revisit",
  };
  return problemCount ? {
    label: "自主练习", title: "今天从一道新题开始", detail: `题库共 ${problemCount} 道题，可以按难度和题型挑选。`,
    action: "去选题", href: "/student/problems",
  } : {
    label: "自主练习", title: "暂时没有可练习的题目", detail: "等老师添加新题后再来看看。", action: "查看任务记录", href: "/student/assignments",
  };
}

export function StudentToday(props: TodayProps) {
  const { tasks, review } = props;
  const focus = focusFor(props);
  const task = tasks.examBlocked ? undefined : tasks.next[0];
  const date = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", month: "long", day: "numeric", weekday: "long",
  }).format(getServerNow());
  return (
    <section aria-label="学习待办" className={styles.today}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <PageHeading kind="practice">今日学习</PageHeading>
          <span className="text-sm text-ink-600">{date}</span>
        </div>
        {!tasks.examBlocked && (
          <NavigationLink className="text-sm font-bold text-steel" href="/student/assignments">
            <UiBadge tone={tasks.total ? "accent" : "success"}>{tasks.total ? `${tasks.total} 份待完成` : "暂无待办"}</UiBadge>
            全部任务 <ChevronRight aria-hidden="true" size={16} />
          </NavigationLink>
        )}
      </div>
      <div className={`training-home-grid ${styles.columns}`} data-exam={tasks.examBlocked}>
        <NavigationLink className={styles.focus} contentAs="div" contentClassName={styles.focusBody}
          href={focus.href} data-testid="student-primary-action" pendingLabel={`正在打开${focus.title}`}>
          <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
            <UiBadge tone="accent">{task ? "优先完成" : "下一步"}</UiBadge>
            <span>{focus.label}</span>
            {task && task.pendingCount > 1 && <span>· {task.pendingCount} 份</span>}
            {task && task.correctionCount > 0 && <span className="text-clay">· {task.correctionCount} 份待订正</span>}
          </div>
          <PageHeading as="h2" size="hero" className={styles.title} title={focus.title}>{focus.title}</PageHeading>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span>{focus.detail}</span>
            {task && <TaskDeadline task={task} />}
          </div>
          {task && (task.mode === "programming" || task.needsCorrection) && (
            <div className={styles.progress}>
              <TaskProgress completed={task.completedCount} total={task.itemCount}
                label={task.mode === "programming" ? "专项练习完成进度" : "最近一次答对题数"} />
            </div>
          )}
          <span className={styles.action}>{focus.action}<ArrowRight aria-hidden="true" size={18} /></span>
          <AcademyIllustration className={styles.focusArt} eager kind={tasks.examBlocked ? "exam" : task ? "assignment" : "practice"} />
        </NavigationLink>
        {!tasks.examBlocked && (
          <div className={`surface ${styles.side}`}>
            {tasks.next.slice(1).map(other => <TaskLink key={other.mode} task={other} />)}
            {task && review.resume && (
              <NavigationLink contentAs="div" contentClassName={styles.resume} href={resumeHref(review.resume)}>
                <span className="flex items-center gap-1 text-xs font-semibold text-steel">
                  <UiIcon kind="problem" size={15} />上次未通过的日常编程题
                </span>
                <strong className="min-w-0 truncate" title={review.resume.title}>{review.resume.title}</strong>
                <span className="flex items-center gap-1 text-sm font-bold text-steel">
                  继续编程 <ArrowRight aria-hidden="true" size={15} />
                </span>
              </NavigationLink>
            )}
            <div className={styles.review}>
              <div className={styles.reviewHeading}>
                <NavigationLink href="/student/review" className="inline-flex min-h-9 items-center gap-2 text-lg font-bold">
                  <UiIcon kind="review" size={20} />错题本 <ChevronRight aria-hidden="true" size={15} />
                </NavigationLink>
                <NavigationLink href="/student/learning" className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold">
                  我的做题档案 <ArrowRight aria-hidden="true" size={15} />
                </NavigationLink>
              </div>
              <div className={styles.counts}>
                <NavigationLink href="/student/review?status=pending">
                  <strong className="data-number">{review.pendingProblemCount}</strong>待攻克
                </NavigationLink>
                <NavigationLink href="/student/review?status=revisit">
                  <strong className="data-number">{review.revisitProblemCount}</strong>建议复习
                </NavigationLink>
              </div>
            </div>
            {props.latest}
          </div>
        )}
        {props.rank}
        {props.podium}
      </div>
    </section>
  );
}
