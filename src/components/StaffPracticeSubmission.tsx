import Link from "next/link";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDate, formatRuntime } from "@/lib/format";

// Keep the last practice result with the problem, outside the editor's grid.
export function StaffPracticeSubmission({ submission, href }: {
  submission: {
    status: string;
    passedCount: number;
    totalCount: number;
    runtimeMs: number;
    createdAt: Date;
    errorMessage?: string | null;
  };
  href: string;
}) {
  return (
    <div className="mt-4 border-y border-ink-950/10 py-2 text-xs font-semibold text-ink-600">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span>最近一次练习提交</span>
        <StatusBadge status={submission.status} />
        <span>{submission.passedCount}/{submission.totalCount} 测试点</span>
        <span>{formatRuntime(submission.runtimeMs)}</span>
        <span>{formatDate(submission.createdAt)}</span>
        <Link className="academy-text-link" href={href}>查看提交详情</Link>
      </div>
      {submission.errorMessage && (
        <details className="mt-2">
          <summary className="cursor-pointer text-rose-700">错误信息</summary>
          <pre className="mt-2 max-h-44 overflow-auto bg-rose-50 p-3 text-rose-700">{submission.errorMessage}</pre>
        </details>
      )}
    </div>
  );
}
