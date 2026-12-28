import type { ReactNode } from "react";
import { CalendarDays, Clock3, Files, LoaderCircle, UsersRound } from "lucide-react";
import { ProblemTypeBadge } from "@/components/ProblemTypeBadge";
import { UiBadge } from "@/components/UiBadge";

const statusLabels = {
  draft: ["草稿", "neutral"],
  published: ["已发布", "success"],
  ended: ["已结束", "neutral"],
  available: ["可参加", "success"],
  in_progress: ["进行中", "info"],
  submitted: ["已交卷", "success"],
  expired: ["已超时", "warning"],
  unsubmitted: ["未提交", "neutral"],
} as const;

type Props = {
  title: string;
  status: string;
  examType: string;
  archived?: boolean;
  description?: string | null;
  durationMin?: number | null;
  problemCount?: number;
  participants?: number;
  date: string;
  additional?: ReactNode;
  pending?: boolean;
};

// The caller chooses the viewable record and actions. A list row never starts
// an exam, submits answers, or changes publication status from a background tap.
export function ExamSummary({
  title, status, examType, description, durationMin, problemCount, participants,
  date, archived, additional, pending,
}: Props) {
  const [label, tone] = Object.hasOwn(statusLabels, status)
    ? statusLabels[status as keyof typeof statusLabels] : [status, "neutral" as const];
  return (
    <div className="exam-summary">
      <div className="exam-title">
        <h2>{title}</h2>
        <div className="exam-tags">
          <ProblemTypeBadge type={examType} />
          <UiBadge tone={tone}>{label}</UiBadge>
          {archived && <UiBadge tone="neutral">已归档</UiBadge>}
          {pending && <span role="status"><LoaderCircle aria-hidden className="ui-busy" size={15} />处理中</span>}
        </div>
      </div>
      {description && <p className="exam-description">{description}</p>}
      <div className="exam-facts">
        {problemCount !== undefined && <span><Files aria-hidden size={15} />
          {problemCount}{examType === "objective" ? " 组题" : " 道题"}
        </span>}
        {durationMin !== undefined && <span><Clock3 aria-hidden size={15} />
          {durationMin ? `${durationMin} 分钟` : "不限时"}
        </span>}
        {participants !== undefined && <span><UsersRound aria-hidden size={15} />{participants} 人参加</span>}
        <span><CalendarDays aria-hidden size={15} />{date}</span>
      </div>
      {additional}
    </div>
  );
}
