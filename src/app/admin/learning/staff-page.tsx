// Shared server page for administrator and teacher shells.
import { Suspense } from "react";
import { LearningSkeleton } from "./learning-skeleton";
import { FilterLink } from "@/components/FilterChip";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { PageHeading } from "@/components/PageHeading";

import { BookOpenCheck, Clock3, Users } from "lucide-react";
import { isLearningWindow, type LearningWindow } from "@/lib/learningAnalytics";
import { getTeacherLearningDashboard } from "@/lib/teacherLearning";
import {
  getStaffBasePath,
  requireStaffPageUser,
  type StaffRole,
} from "@/lib/staffAccess";
import { StudentLearningDirectory } from "./student-learning-directory";

type PageProps = {
  searchParams: Promise<{ window?: string | string[] }>;
};

export async function StaffLearningPage({
  role,
  searchParams,
}: PageProps & { role: StaffRole }) {
  const user = await requireStaffPageUser(role);
  const basePath = getStaffBasePath(role);
  const rawWindow = (await searchParams).window;
  const selectedWindow = Array.isArray(rawWindow) ? rawWindow[0] : rawWindow;
  const window: LearningWindow = isLearningWindow(selectedWindow)
    ? selectedWindow
    : "30d";
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <PageHeading kind="learning">教师学情看板</PageHeading>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-ink-600">编程统计周期</span>
          <WindowTabs basePath={basePath} current={window} />
        </div>
      </div>
      <Suspense key={[role, user.id, window].join(":")} fallback={<LearningSkeleton />}>
        <Dashboard staffId={user.id} basePath={basePath} window={window} />
      </Suspense>
    </>
  );
}

async function Dashboard({ staffId, basePath, window }: { staffId: number; basePath: string; window: LearningWindow }) {
  const dashboard = await getTeacherLearningDashboard(window);
  return (
    <div className="grid min-w-0 gap-3">
      <section aria-label="编程学情概览" className="surface grid min-w-0 grid-cols-3 divide-x divide-ink-950/10">
        <OverviewStat icon={<Users size={18} />} label="周期活跃学生" value={`${dashboard.summary.activeStudentCount}/${dashboard.summary.studentCount}`} />
        <OverviewStat icon={<Clock3 size={18} />} label="需要关注" value={dashboard.summary.needsAttentionCount} />
        <OverviewStat icon={<BookOpenCheck size={18} />} label="未完成专项练习" value={dashboard.summary.incompleteAssignmentCount} />
      </section>
      <p className="text-xs leading-5 text-ink-600">
        概览统计编程提交。进入学生档案，还可查找选择题、判断题和不同阶段的错题。
      </p>
      {dashboard.rows.length === 0 ? (
        <AcademyEmptyState compact icon="learning" title="暂无学生账号" description="有学生账号后，这里会展示提交与任务的学习情况。" />
      ) : (
        <StudentLearningDirectory
          basePath={basePath}
          staffId={staffId}
          rows={dashboard.rows.map((row) => ({
            assignmentCompletedCount: row.assignmentCompletedCount,
            assignmentProblemCount: row.assignmentProblemCount,
            directoryInitial: row.student.directoryInitial,
            needsAttention: row.needsAttention,
            hasLearningData: row.analytics.hasLearningData,
            issueLabels: row.analytics.issueLabels,
            lastTrainingAt:
              row.analytics.summary.lastTrainingAt?.toISOString() ?? null,
            pendingProblemCount: row.analytics.summary.pendingProblemCount,
            submissionCount: row.analytics.summary.submissionCount,
            topCategory: row.analytics.categories[0]?.category ?? null,
            uniqueAcceptedInWindow:
              row.analytics.summary.uniqueAcceptedInWindow,
            userId: row.student.id,
            username: row.student.username,
          }))}
          period={window}
        />
      )}
    </div>
  );
}

function WindowTabs({
  basePath,
  current,
}: {
  basePath: string;
  current: LearningWindow;
}) {
  return (
    <nav aria-label="统计周期" className="flex flex-wrap gap-2">
      {(["7d", "30d", "all"] as const).map((value) => (
        <FilterLink
          active={current === value} pendingLabel="正在加载学情"
          href={`${basePath}/learning?window=${value}`}
          key={value}
        >
          {value === "all" ? "全部" : value === "7d" ? "近 7 天" : "近 30 天"}
        </FilterLink>
      ))}
    </nav>
  );
}

export default function AdminLearningPage(props: PageProps) {
  return <StaffLearningPage {...props} role="admin" />;
}

function OverviewStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-1 px-2 py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-4">
      <div className="flex items-center gap-2 text-steel">
        <span aria-hidden="true" className="hidden md:block">{icon}</span>
        <span className="text-xs font-bold text-ink-600">{label}</span>
      </div>
      <p className="data-number break-all text-lg font-black text-ink-950 sm:text-2xl">{value}</p>
    </div>
  );
}
