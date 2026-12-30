import { PageHeading } from "@/components/PageHeading";
import Link from "next/link";
import { ChevronDown, Code2, FileText } from "lucide-react";
import {
  formatObjectiveSubmittedAnswer,
  ObjectiveCaseFeedbackBadge,
  ObjectiveSubmissionBreakdown,
} from "@/components/ObjectiveSubmissionBreakdown";
import { SubmissionCodeActions } from "@/components/SubmissionCodeActions";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDate, formatRuntime } from "@/lib/format";

type SubmissionCaseResultItem = {
  id: number;
  caseIndex: number;
  status: string;
  input: string;
  expectedOutput: string;
  actualOutput: string | null;
  runtimeMs: number | null;
  errorMessage: string | null;
  studentDetailsHidden?: boolean;
};

type SubmissionDetail = {
  id: number;
  code: string;
  language: string;
  status: string;
  passedCount: number;
  totalCount: number;
  runtimeMs: number;
  submissionType?: string;
  errorMessage: string | null;
  createdAt: Date | string;
  user: {
    username: string;
  };
  problem: {
    id: number;
    title: string;
  };
  exam?: {
    id: number;
    title: string;
  } | null;
  caseResults: SubmissionCaseResultItem[];
};

export function SubmissionDetailView({
  submission,
  problemHref,
  continueHref,
  showCopyCode = true,
}: {
  submission: SubmissionDetail;
  problemHref: string;
  continueHref?: string;
  showCopyCode?: boolean;
}) {
  const isExamSubmission = submission.submissionType === "exam";
  const objective = submission.language === "Objective";

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <section className="surface min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <PageHeading kind="submission">提交详情</PageHeading>
          <span className="font-mono text-sm font-semibold text-ink-600">#{submission.id}</span>
        </div>
        <Link className="mt-2 inline-block py-1 text-lg font-bold text-steel [overflow-wrap:anywhere] hover:underline" href={problemHref}>
          {submission.problem.title}
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 border-y border-ink-950/10 py-3 text-sm tabular-nums">
          <StatusBadge status={submission.status} />
          <span className="inline-flex items-baseline gap-2">
            {objective ? "答对小题" : "通过测试点"}
            <strong className="text-xl">{submission.passedCount} / {submission.totalCount}</strong>
          </span>
          {!objective && <span>运行时间 <strong>{formatRuntime(submission.runtimeMs)}</strong></span>}
        </div>
        <dl className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <InfoItem label="提交用户" value={submission.user.username} />
          {isExamSubmission ? (
            <InfoItem
              label="所属考试"
              value={submission.exam?.title ?? "已删除考试"}
            />
          ) : (
            <InfoItem label="提交类型" value="日常刷题" />
          )}
          <InfoItem label={objective ? "题目类型" : "代码语言"} value={objective ? "选择判断" : submission.language} />
          <InfoItem label="提交时间" value={formatDate(submission.createdAt)} />
        </dl>

        {submission.errorMessage ? (
          <pre className="mt-4 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm leading-6 text-rose-800 [overflow-wrap:anywhere]">
            {submission.errorMessage}
          </pre>
        ) : null}
      </section>

      <section className="surface min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-950/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            {objective ? <FileText aria-hidden size={18} className="text-steel" /> : <Code2 aria-hidden size={18} className="text-steel" />}
            <h2 className="text-lg font-bold">
              {objective ? "提交答案" : "提交代码"}
            </h2>
          </div>
          {showCopyCode ? (
            <SubmissionCodeActions
              code={submission.code}
              continueHref={continueHref}
            />
          ) : null}
        </div>
        <pre tabIndex={0} aria-label={objective ? "本次提交的答案" : "本次提交的源代码"}
          className="max-h-[min(58dvh,560px)] max-w-full overflow-auto whitespace-pre bg-[#172833] p-4 text-[15px] leading-6 text-stone-100 focus-visible:-outline-offset-4 sm:p-5">
          {submission.code}
        </pre>
      </section>

      {objective ? (
        <section className="surface min-w-0 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <FileText className="text-steel" size={18} />
            <h2 className="text-lg font-bold">逐题结果与作答内容</h2>
          </div>

          <ObjectiveSubmissionBreakdown
            caseResults={submission.caseResults.map((caseResult) => ({
              actualOutput: caseResult.actualOutput,
              caseIndex: caseResult.caseIndex,
              status: caseResult.status,
            }))}
          />

          {submission.caseResults.length > 0 ? (
            <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
              {submission.caseResults.map((caseResult) => (
                <details
                  className="group min-w-0 rounded-[9px] border border-ink-950/10 bg-white/65 open:bg-white/90"
                  key={caseResult.id}
                >
                  <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 rounded-[9px] px-3 py-2 text-sm tabular-nums hover:bg-steel/5 motion-safe:transition-colors">
                    <ChevronDown size={16} aria-hidden className="text-steel group-open:rotate-180 motion-safe:transition-transform" />
                    <span className="text-sm font-black">
                      第 {caseResult.caseIndex} 题
                    </span>
                    <ObjectiveCaseFeedbackBadge status={caseResult.status} />
                    <span className="ml-auto min-w-0 text-sm font-semibold text-ink-700 [overflow-wrap:anywhere]">
                      我的答案：
                      {formatObjectiveSubmittedAnswer(caseResult.actualOutput)}
                    </span>
                  </summary>
                  <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 border-t border-ink-950/10 p-3 xl:grid-cols-2">
                    <CaseBlock title="题目" value={caseResult.input} />
                    <CaseBlock
                      title="我的答案"
                      value={formatObjectiveSubmittedAnswer(
                        caseResult.actualOutput,
                      )}
                    />
                    {caseResult.errorMessage ? (
                      <div className="xl:col-span-2">
                        <CaseBlock
                          title="判定信息"
                          tone="error"
                          value={caseResult.errorMessage}
                        />
                      </div>
                    ) : null}
                  </div>
                </details>
              ))}
            </div>
          ) : null}
        </section>
      ) : (
        <section className="surface min-w-0 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <FileText className="text-steel" size={18} />
            <h2 className="text-lg font-bold">测试点结果</h2>
          </div>

          {submission.caseResults.length > 0 ? (
            <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
              {submission.caseResults.map((caseResult) => (
                <details
                  className="group min-w-0 rounded-[9px] border border-ink-950/10 bg-white/65 open:bg-white/90"
                  key={caseResult.id}
                >
                  <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 rounded-[9px] px-3 py-2 text-sm tabular-nums hover:bg-steel/5 motion-safe:transition-colors">
                    <ChevronDown size={16} aria-hidden className="text-steel group-open:rotate-180 motion-safe:transition-transform" />
                    <span className="text-sm font-black">
                      #{caseResult.caseIndex}
                    </span>
                    <StatusBadge status={caseResult.status} />
                    <span className="ml-auto min-w-0 text-sm font-semibold text-ink-700 [overflow-wrap:anywhere]">
                      {caseResult.runtimeMs === null
                        ? "无运行时间"
                        : formatRuntime(caseResult.runtimeMs)}
                    </span>
                  </summary>
                  <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 border-t border-ink-950/10 p-3 xl:grid-cols-3">
                    {caseResult.studentDetailsHidden ? (
                      <div className="rounded-lg border border-steel/20 bg-steel/5 p-3 text-sm leading-6 text-steel xl:col-span-3">
                        正式提交的测试输入、标准输出、程序输出和详细运行错误不对学生公开；请使用公开样例或自定义输入调试。
                      </div>
                    ) : (
                      <>
                        <CaseBlock title="输入" value={caseResult.input} />
                        <CaseBlock title="标准输出" value={caseResult.expectedOutput} />
                        <CaseBlock
                          title="你的输出"
                          tone="actual"
                          value={caseResult.actualOutput ?? "（无输出）"}
                        />
                      </>
                    )}
                    {!caseResult.studentDetailsHidden && caseResult.errorMessage ? (
                      <div className="xl:col-span-3">
                        <CaseBlock
                          title="错误信息"
                          tone="error"
                          value={caseResult.errorMessage}
                        />
                      </div>
                    ) : null}
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <p className="mt-4 border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
              本次提交没有单测试点结果，通常是编译失败或旧数据。
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function InfoItem({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <dt className="text-[13px] font-medium text-ink-600">
        {label}
      </dt>
      <dd className="mt-1 text-sm font-semibold tabular-nums text-ink-950">{value}</dd>
    </div>
  );
}

function CaseBlock({
  title,
  value,
  tone = "default",
}: {
  title: string;
  value: string;
  tone?: "default" | "actual" | "error";
}) {
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-black text-ink-800">{title}</h3>
      <pre tabIndex={0} aria-label={title}
        className={`mt-2 max-h-72 overflow-auto whitespace-pre rounded-lg border p-3 text-[15px] leading-6 ${
          tone === "error"
            ? "border-rose-200 bg-rose-50 text-rose-700"
             : tone === "actual" ? "border-steel/25 bg-steel/5 text-ink-900"
              : "border-ink-950/10 bg-linen/70 text-ink-800"
        }`}
      >
        {value}
      </pre>
    </div>
  );
}
