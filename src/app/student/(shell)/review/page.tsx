import { PageHeading } from "@/components/PageHeading";
import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { UiBadge } from "@/components/UiBadge";
import { ProblemEntryLink } from "@/components/ProblemEntryLink";
import { FilterLink } from "@/components/FilterChip";
import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, BookOpenCheck, CheckCircle2, RotateCcw, Target, TriangleAlert } from "lucide-react";

import { Pagination } from "@/components/Pagination";
import { ProblemTypeBadge } from "@/components/ProblemTypeBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { requirePageUser } from "@/lib/auth";
import {
  getStudentLearningReview,
  type LearningReviewStatus,
} from "@/lib/learningReview";
import { readPaginationFromObject } from "@/lib/pagination";
import { isProblemType, type ProblemType } from "@/lib/objectiveProblem";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type ProgressStyle = CSSProperties & { "--progress": number };

const submittedAtFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const statusLabels = {
  all: "全部错题",
  pending: "待攻克",
  revisit: "建议复习",
  conquered: "已攻克",
} as const;

function readStatus(value: string | undefined): LearningReviewStatus | "all" {
  return value === "pending" || value === "revisit" || value === "conquered" ? value : "all";
}

function reviewHref({
  category,
  problemType,
  status,
}: {
  category?: string;
  problemType?: ProblemType;
  status?: LearningReviewStatus | "all";
}) {
  const params = new URLSearchParams();
  if (status && status !== "all") params.set("status", status);
  if (category) params.set("category", category);
  if (problemType) params.set("problemType", problemType);
  const query = params.toString();
  return query ? `/student/review?${query}` : "/student/review";
}

export default async function StudentReviewPage({ searchParams }: PageProps) {
  const user = await requirePageUser("student");
  const query = await searchParams;
  const selectedStatus = readStatus(firstValue(query.status));
  const selectedCategory = firstValue(query.category)?.trim() || "";
  const type = firstValue(query.problemType);
  const selectedType = isProblemType(type) ? type : undefined;
  const { page, pageSize } = readPaginationFromObject(query);
  const { entries, summary, weakCategories, pagination } = await getStudentLearningReview(user.id, {
    category: selectedCategory, problemType: selectedType, status: selectedStatus, page, pageSize,
  });
  const isSelected = (category: string, problemType: ProblemType) =>
    category === selectedCategory && (selectedType === undefined || selectedType === problemType);

  return (
    <>
      <section className="surface overflow-hidden">
        <div className="grid lg:grid-cols-[1.15fr_0.85fr]">
          <div className="min-w-0 p-5 md:p-6">
              <PageHeading kind="review" className="text-ink-950">
                错题本与薄弱知识点
              </PageHeading>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-600">
                日常和考试按整题统计，选择判断按整组统计。曾通过、最近一次未通过的题会标为“建议复习”，历史通过和积分保留。小题记录可在做题档案中查看。
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link className="btn btn-primary" href={reviewHref({ status: "pending", category: selectedCategory, problemType: selectedType }) + "#review-list-heading"}>
                  <Target size={17} />
                  优先处理待攻克
                  <ArrowRight size={16} />
                </Link>
                <Link className="btn btn-secondary" href="/student/learning">
                  我的做题档案
                </Link>
                <Link className="btn btn-secondary" href="/student/objective-practice">
                  客观题复习与小测
                </Link>
                <Link className="btn btn-secondary" href="/student/problems">
                  <BookOpenCheck size={17} />
                  继续挑战新题
                </Link>
              </div>
          </div>

          <div className="scoreboard-strip grid grid-cols-2 content-center">
            <ReviewStat label="待攻克" value={summary.pendingProblemCount} />
            <ReviewStat label="建议复习" value={summary.revisitProblemCount} />
            <ReviewStat label="已攻克" value={summary.conqueredProblemCount} />
            <ReviewStat label="曾经出错" value={summary.mistakeProblemCount} />
          </div>
        </div>
      </section>

      <section className="mt-7" aria-labelledby="weak-category-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-ink-950" id="weak-category-heading">
              薄弱知识点
            </h2>
          </div>
          <p className="text-xs font-bold text-ink-600">
            已尝试题通过率 = 历史通过题数 ÷ 已尝试题数
          </p>
        </div>

        {weakCategories.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {weakCategories.map((category, index) => (
              <Link
                className={`arena-link-card surface block min-w-0 p-4 ${
                  isSelected(category.category, category.problemType)
                    ? "border-steel bg-steel/5 ring-1 ring-steel/20"
                    : ""
                }`}
                href={reviewHref({ category: category.category, problemType: category.problemType, status: selectedStatus })}
                key={`${category.problemType}:${category.category}`}
                scroll={false}
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[10px] font-black uppercase tracking-[0.14em] text-clay">
                    知识点 {String(index + 1).padStart(2, "0")}
                  </p>
                  <span className="data-number text-xl font-black text-steel">
                    {category.passRatePercent}%
                  </span>
                </div>
                <h3 className="mt-1 truncate text-base font-black text-ink-950" title={category.category}>
                  {category.category}
                </h3>
                <ProblemTypeBadge type={category.problemType} />
                <div className="mt-3 h-2 overflow-hidden border border-ink-950/10 bg-ink-950/5 p-px">
                  <div
                    className="progress-fill h-full bg-steel"
                    style={{ "--progress": category.passRatePercent / 100 } as ProgressStyle}
                  />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-bold text-ink-600">
                  <span>通过 {category.acceptedProblemCount}/{category.attemptedProblemCount}</span>
                  <span>待攻克 {category.pendingProblemCount} 题</span>
                  <span>建议复习 {category.revisitProblemCount} 题</span>
                  <span>失败尝试 {category.totalFailedAttemptCount} 次</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="surface flex items-center gap-4 p-6 text-sm font-semibold text-ink-600">
            <CheckCircle2 className="flex-none text-moss" size={24} />
            目前还没有薄弱知识点。继续完成新题，这里会随历史提交自动更新。
          </div>
        )}
      </section>

      <section className="surface mt-7 overflow-hidden" aria-labelledby="review-list-heading">
        <div className="border-b border-ink-950/10 p-5 md:p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="scroll-mt-24 text-xl font-bold text-ink-950" id="review-list-heading">
                错题清单
              </h2>
            </div>
            <p className="text-sm font-bold text-ink-600">
              已尝试 {summary.attemptedProblemCount} 题 · 历史通过 {summary.acceptedProblemCount} 题 · 失败尝试 {summary.totalFailedAttemptCount} 次
            </p>
          </div>

          <nav aria-label="错题状态" className="mt-4 flex flex-wrap gap-2">
            {(["all", "pending", "revisit", "conquered"] as const).map((status) => (
              <FilterLink
                key={status}
                pendingLabel="正在筛选错题"
                scroll={false}
                active={selectedStatus === status}
                href={reviewHref({ category: selectedCategory, problemType: selectedType, status })}
              >
                {statusLabels[status]}
              </FilterLink>
            ))}
          </nav>
          {selectedStatus !== "all" && (
            <p role="status" className="mt-3 rounded-md bg-[var(--arena-info-bg)] px-3 py-2 text-sm text-steel">
              <strong className="mr-2">{statusLabels[selectedStatus]} · {pagination.total} 题</strong>
              {selectedStatus === "pending" ? "还未通过，先从上次提交继续。" : selectedStatus === "revisit" ? "曾经通过，最近一次未通过，历史积分保留。" : "最近一次已通过，可以回看解法。"}
            </p>
          )}

          {weakCategories.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <FilterLink
                pendingLabel="正在筛选错题"
                scroll={false}
                active={!selectedCategory && !selectedType}
                href={reviewHref({ status: selectedStatus })}
              >
                全部分类
              </FilterLink>
              {weakCategories.map(({ category, problemType }) => (
                <FilterLink
                  pendingLabel="正在筛选错题"
                  scroll={false}
                  active={isSelected(category, problemType)}
                  href={reviewHref({ category, problemType, status: selectedStatus })}
                  key={`${problemType}:${category}`}
                >
                  {category} · {problemType === "objective" ? "选择判断" : "编程题"}
                </FilterLink>
              ))}
            </div>
          ) : null}
        </div>

        {entries.length > 0 ? (
          <div className="grid gap-3 p-4 md:p-5 lg:grid-cols-2">
            {entries.map((entry) => {
              const continueHref = entry.resumeSubmissionId
                ? `/student/problems/${entry.problemId}?fromSubmission=${entry.resumeSubmissionId}`
                : `/student/problems/${entry.problemId}`;
              return (
                <article className="problem-entry flex min-w-0 flex-col rounded-xl border border-ink-950/10 p-4" data-accepted={entry.status === "conquered"} key={entry.problemId}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <ReviewStatus status={entry.status} />
                        <ProblemTypeBadge type={entry.problemType} />
                      </div>
                      <h3 className="mt-2 break-words text-lg font-bold text-ink-950" id={`review-problem-title-${entry.problemId}`}>{entry.title}</h3>
                      <p className="mt-0.5 text-xs font-bold text-ink-600">
                        {entry.category} · {entry.difficulty}
                      </p>
                    </div>
                    {entry.status !== "conquered" ? (
                      <TriangleAlert className="text-clay" size={21} />
                    ) : (
                      <CheckCircle2 className="text-moss" size={21} />
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-ink-950/10 py-3 text-xs font-bold text-ink-600">
                    <span>
                      总尝试 <strong className="data-number ml-1 text-sm text-ink-950">{entry.attemptCount}</strong> 次
                    </span>
                    <span>
                      失败 <strong className="data-number ml-1 text-sm text-clay">{entry.failedAttemptCount}</strong> 次
                    </span>
                    <span className="flex items-center gap-2">
                      最近结果 <StatusBadge status={entry.latestStatus} />
                    </span>
                    <time className="lg:ml-auto" dateTime={entry.latestSubmittedAt.toISOString()}>
                      {submittedAtFormatter.format(entry.latestSubmittedAt)}
                    </time>
                  </div>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                    <ProblemEntryLink aria-describedby={`review-problem-title-${entry.problemId}`} className="btn btn-secondary" href={continueHref}>
                      <RotateCcw size={16} />
                      {entry.resumeSubmissionId ? (entry.problemType === "objective" ? "继续作答" : "继续编程") : "重新挑战"}
                    </ProblemEntryLink>
                    <Link
                      className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-steel underline-offset-4 hover:underline"
                      aria-describedby={`review-problem-title-${entry.problemId}`}
                      href={`/student/submissions/${entry.latestSubmissionId}`}
                    >
                      查看最近提交
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <AcademyEmptyState
            kind="practice"
            title={summary.mistakeProblemCount === 0 ? "暂时没有错题" : "该筛选下没有题目"}
            description={summary.mistakeProblemCount === 0 ? "目前没有未通过的提交。继续挑战新题，遇到问题时再回来集中复盘。" : "可以切换状态或分类，查看其他错题。"}
            href="/student/problems"
            action="去挑战新题"
          />
        )}

        <Pagination
          basePath="/student/review"
          page={pagination.page}
          pageSize={pagination.pageSize}
          searchParams={query}
          total={pagination.total}
          totalPages={pagination.totalPages}
        />
      </section>
    </>
  );
}

function ReviewStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border-b border-r border-white/10 p-5 md:p-6">
      <p className="text-xs font-black uppercase tracking-[0.14em] text-[#bdb5a7]">{label}</p>
      <p className="data-number mt-2 text-3xl font-black text-[#f2d28c]">{value}</p>
    </div>
  );
}

function ReviewStatus({ status }: { status: LearningReviewStatus }) {
  if (status === "revisit") {
    return (
      <>
        <UiBadge tone="warning">{statusLabels.revisit}</UiBadge>
        <UiBadge tone="info">曾通过</UiBadge>
      </>
    );
  }
  return (
    <UiBadge tone={status === "pending" ? "accent" : "success"}>
      {statusLabels[status]}
    </UiBadge>
  );
}
