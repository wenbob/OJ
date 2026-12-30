// Shared server page for administrator and teacher shells.
import { LearningWorkspace } from "@/components/LearningWorkspace";
import { FilterLink } from "@/components/FilterChip";
import { UiBadge } from "@/components/UiBadge";
import { Suspense } from "react";
import { LearningSkeleton } from "../learning-skeleton";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Clock3, Target } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import {
  createAiProviderFingerprint,
  getEffectiveAiProviderConfig,
} from "@/lib/aiProvider";
import { isLearningWindow, type LearningWindow } from "@/lib/learningAnalytics";
import { prisma } from "@/lib/prisma";
import { getOrderedProblemCategories } from "@/lib/problemOrdering";
import {
  createTeacherInsightInput,
  hashTeacherInsightInput,
} from "@/lib/teacherLearningInsight";
import { getTeacherLearningStudentDetail } from "@/lib/teacherLearning";
import { getTeacherHistoryCategories } from "@/lib/teacherHistoryInsight";
import {
  getStaffBasePath,
  requireStaffPageUser,
  type StaffRole,
} from "@/lib/staffAccess";
import { AssignmentBuilder } from "./assignment-builder";
import { AssignmentHistory } from "./assignment-history";
import { LearningInsightPanel } from "./learning-insight-panel";

type PageProps = {
  params: Promise<{ studentId: string }>;
  searchParams: Promise<{ window?: string | string[] }>;
};

export async function StaffStudentLearningPage({
  params,
  role,
  searchParams,
}: PageProps & { role: StaffRole }) {
  const user = await requireStaffPageUser(role);
  const studentId = Number((await params).studentId);
  if (!Number.isInteger(studentId)) notFound();
  const rawWindow = (await searchParams).window;
  const selectedWindow = Array.isArray(rawWindow) ? rawWindow[0] : rawWindow;
  const window: LearningWindow = isLearningWindow(selectedWindow) ? selectedWindow : "30d";
  const detail = await getTeacherLearningStudentDetail(studentId, window);
  if (!detail) notFound();
  return (
    <Suspense key={[role, user.id, studentId, window].join(":")} fallback={<LearningSkeleton />}>
      <StudentDetail detail={detail} staffId={user.id} role={role} studentId={studentId} window={window} />
    </Suspense>
  );
}

async function StudentDetail({ detail, staffId, role, studentId, window }: {
  detail: NonNullable<Awaited<ReturnType<typeof getTeacherLearningStudentDetail>>>;
  staffId: number;
  role: StaffRole;
  studentId: number;
  window: LearningWindow;
}) {
  const basePath = getStaffBasePath(role);
  const categories = await getOrderedProblemCategories(
    prisma,
    "programming",
    detail.problems.map((problem) => problem.category),
  );
  const snapshot = await prisma.learningInsightSnapshot.findUnique({
    where: { studentId_window: { studentId, window } },
  });
  let currentHash: string | null = null;
  if (snapshot) {
    try {
      const aiProviderConfig = await getEffectiveAiProviderConfig("programming");
      const insightInput = createTeacherInsightInput({
        analytics: detail.analytics,
        history: await getTeacherHistoryCategories(studentId, window),
      });
      currentHash = hashTeacherInsightInput(
        insightInput,
        createAiProviderFingerprint(aiProviderConfig),
      );
    } catch {
      // Keep rules and assignments available, but flag unverifiable summaries as stale.
    }
  }
  const initialSummary = snapshot?.summary ?? null;
  const initialStale = Boolean(
    snapshot && (currentHash === null || snapshot.inputHash !== currentHash),
  );
  const suggestedTitle = "课后练习";

  return (
    <LearningWorkspace key={[role, staffId, studentId].join(":")} staffId={staffId} studentId={studentId} username={detail.student.username} basePath={basePath}>
      <section className="surface min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-black">编程题概览</h2>
            {!detail.analytics.hasLearningData ? (
              <IssueTag label="暂无编程记录" />
            ) : detail.analytics.issueLabels.length ? (
              detail.analytics.issueLabels.map((label) => <IssueTag key={label} label={label} />)
            ) : (
              <UiBadge tone="success">训练状态稳定</UiBadge>
            )}
          </div>
          <nav className="flex flex-wrap gap-2" aria-label="编程统计周期">
            {(["7d", "30d", "all"] as const).map((value) => (
              <FilterLink active={window === value} pendingLabel="正在加载学情" href={basePath + "/learning/" + studentId + "?window=" + value} key={value}>
                {value === "all" ? "全部" : value === "7d" ? "近 7 天" : "近 30 天"}
              </FilterLink>
            ))}
          </nav>
        </div>
        <div className="grid grid-cols-2 rounded-b-xl border-t border-ink-950/10 bg-steel/5 sm:grid-cols-4">
          <HeroStat label="周期提交" value={detail.analytics.summary.submissionCount} />
          <HeroStat label="周期唯一 AC" value={detail.analytics.summary.uniqueAcceptedInWindow} />
          <HeroStat label="累计待攻克" value={detail.analytics.summary.pendingProblemCount} />
          <HeroStat label="失败提交" value={detail.analytics.summary.failedSubmissionCount} />
        </div>
      </section>

      {!detail.analytics.hasLearningData ? (
        <section className="surface mt-4 p-7 text-center">
          <Clock3 className="mx-auto text-steel" size={32} />
          <h2 className="mt-3 text-xl font-black">尚未形成学情</h2>
          <p className="mt-2 text-sm font-semibold text-ink-600">该学生还没有编程题提交。选择题与判断题请查看做题档案。</p>
        </section>
      ) : (
        <div className="mt-4 grid min-w-0 gap-4 xl:grid-cols-2" role="group" aria-label="规则诊断">
          <section className="surface overflow-hidden">
            <SectionTitle title="持续卡题" />
            {detail.analytics.stuckProblems.length ? (
              <div className="divide-y divide-ink-950/10">
                {detail.analytics.stuckProblems.map((problem) => (
                  <Link className="arena-link-card flex items-center justify-between gap-4 p-4" href={`${basePath}/submissions/${problem.latestSubmissionId}`} key={problem.problemId}>
                    <span className="min-w-0 [overflow-wrap:anywhere]"><b className="block text-sm text-ink-950">{problem.title}</b><span className="mt-1 block text-xs font-bold text-ink-600">{problem.category} · 最近一次通过后失败 {problem.failedAfterLastAccepted} 次</span></span>
                    <AlertTriangle className="text-amber-700" size={18} />
                  </Link>
                ))}
              </div>
            ) : <p className="p-5 text-sm font-semibold text-ink-600">当前没有连续失败至少 3 次的卡题。</p>}
          </section>

          <section className="surface overflow-hidden">
            <SectionTitle title="最近失败题" />
            {detail.analytics.latestFailures.length ? (
              <div className="divide-y divide-ink-950/10">
                {detail.analytics.latestFailures.slice(0, 6).map((problem) => (
                  <Link className="arena-link-card flex items-center justify-between gap-4 p-4" href={`${basePath}/submissions/${problem.latestSubmissionId}`} key={problem.problemId}>
                    <span className="min-w-0 [overflow-wrap:anywhere]"><b className="block text-sm text-ink-950">{problem.title}</b><span className="mt-1 block text-xs font-bold text-ink-600">{problem.category} · {formatDate(problem.latestSubmissionAt)}</span></span>
                    <StatusBadge status={problem.latestStatus} />
                  </Link>
                ))}
              </div>
            ) : <p className="p-5 text-sm font-semibold text-ink-600">暂无未解决的最近失败题。</p>}
          </section>
        </div>
      )}

      <div className="mt-4 grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.08fr)_minmax(360px,0.92fr)]">
        <LearningInsightPanel
          key={`${studentId}-${window}-${snapshot?.inputHash ?? "empty"}-${initialStale}`}
          initialGeneratedAt={snapshot?.generatedAt.toISOString() ?? null}
          initialStale={initialStale}
          initialSummary={initialSummary}
          studentId={studentId}
          window={window}
        />

        <section className="surface overflow-hidden">
          <div className="flex items-start gap-3 border-b border-ink-950/10 p-5">
            <span className="mt-0.5 grid h-9 w-9 flex-none place-items-center bg-steel text-white">
              <Target size={18} />
            </span>
            <div>
              <h2 className="mt-1 text-xl font-black">推荐练习题</h2>
              <p className="mt-1 text-sm text-ink-600">优先推荐薄弱分类中未发过或下发较少的题。</p>
              <details className="mt-1 text-xs leading-5 text-ink-600">
                <summary className="cursor-pointer py-2 font-semibold text-steel">查看推荐依据</summary>
                下发次数相同时，优先选更早下发的题。统计包含该生所有保留的专项和已归档任务。
              </details>
            </div>
          </div>
          {detail.recommendations.problems.length ? (
            <ol className="divide-y divide-ink-950/10">
              {detail.recommendations.problems.map((problem, index) => (
                <li className="flex items-center gap-3 p-4" key={problem.id}>
                  <span className="data-number grid h-8 w-8 flex-none place-items-center bg-ink-950 text-sm font-black text-linen">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <b className="block text-sm text-ink-950 [overflow-wrap:anywhere]">{problem.title}</b>
                    <span className="mt-1 block text-[11px] font-bold text-ink-600">
                      {problem.category} · {problem.reason === "pending" ? "待攻克错题" : "从未尝试"} · 专项已发 {detail.assignmentCounts[problem.id] ?? 0} 次
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="p-6">
              <p className="text-sm font-black text-ink-800">当前没有自动推荐题目</p>
              <p className="mt-2 text-xs font-semibold leading-5 text-ink-600">可以直接在下方搜索现有编程题，手动组成专项练习。</p>
            </div>
          )}
        </section>
      </div>

      <div className="mt-4">
        <AssignmentBuilder
          operator={role + "-" + staffId}
          activeProblemIds={detail.activeProblemIds}
          assignmentCounts={detail.assignmentCounts}
          categories={categories}
          initialProblems={detail.recommendations.problems}
          studentId={studentId}
          suggestedTitle={suggestedTitle}
        />
      </div>
      <div className="mt-4" id="assignment-history">
        <AssignmentHistory
          operator={role + "-" + staffId}
          activeProblemIds={detail.activeProblemIds}
          assignments={detail.assignments.map((assignment) => ({
            completedCount: assignment.progress.completedCount,
            canManage:
              role === "admin" || assignment.createdById === staffId,
            createdAt: assignment.createdAt.toISOString(),
            creatorName: assignment.createdBy?.username ?? "原账号已删除",
            dueAt: assignment.dueAt?.toISOString() ?? null,
            id: assignment.id,
            note: assignment.note ?? "",
            problemCount: assignment.progress.problemCount,
            problems: assignment.problems.map((problem) => ({
              category: problem.problemCategory,
              completedAt: problem.completedAt?.toISOString() ?? null,
              difficulty: problem.problemDifficulty,
              id: problem.id,
              problemId: problem.problemId,
              title: problem.problemTitle,
            })),
            status: assignment.status,
            title: assignment.title,
          }))}
          categories={categories}
        />
      </div>
    </LearningWorkspace>
  );
}

export default function AdminStudentLearningPage(props: PageProps) {
  return <StaffStudentLearningPage {...props} role="admin" />;
}

function SectionTitle({ title }: { title: string }) {
  return <h2 className="border-b border-ink-950/10 px-4 py-3 text-xl font-black">{title}</h2>;
}

function HeroStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 px-4 py-2">
      <p className="text-xs font-bold text-ink-600">{label}</p>
      <p className="data-number text-xl font-black text-steel">{value}</p>
    </div>
  );
}

function IssueTag({ label }: { label: string }) {
  return <UiBadge tone="warning">{label}</UiBadge>;
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(value);
}
