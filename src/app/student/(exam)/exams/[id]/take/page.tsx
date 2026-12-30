import { AcademyEmptyState } from "@/components/AcademyEmptyState";
import { PageHeading } from "@/components/PageHeading";
import { UiBadge } from "@/components/UiBadge";
import { ProblemContentSection as ProblemSection } from "@/components/ProblemContentSection";
import { notFound, redirect } from "next/navigation";
import { CopyProblemButton } from "@/components/CopyProblemButton";
import { ExamCountdown } from "@/components/ExamCountdown";
import { ExamGroupStatus } from "@/components/ExamAnswerSession";
import { ExamExitGuard } from "@/components/ExamExitGuard";
import { ExamSubmitButton } from "@/components/ExamSubmitButton";
import { NavigationLink } from "@/components/NavigationLink";
import { ObjectiveProblemContent } from "@/components/ObjectiveProblemContent";

import { ProblemSamples } from "@/components/ProblemSamples";
import { ProblemWorkspace } from "@/components/ProblemWorkspace";
import { ProblemSubmitForm } from "@/components/ProblemSubmitForm";
import { ProblemTypeBadge } from "@/components/ProblemTypeBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { requirePageUser } from "@/lib/auth";
import { getAiCooldownSeconds } from "@/lib/aiRuntimeSettings";
import { expireExamRecordIfNeeded, getExamEndAt } from "@/lib/examScoring";
import { formatDate } from "@/lib/format";
import {
  getPublicObjectiveItems,
  normalizeProblemType,
  parseObjectiveItems,
} from "@/lib/objectiveProblem";
import { getDisplaySamples } from "@/lib/problemSamples";
import { studentExamAccess } from "@/lib/examAudience";
import { getNextExamProblemHref } from "@/lib/nextProblem";
import { prisma } from "@/lib/prisma";
import { getDefaultCppTemplate } from "@/lib/settings";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    fromSubmission?: string | string[];
    problemId?: string | string[];
  }>;
};

export default async function StudentExamTakePage({
  params,
  searchParams,
}: PageProps) {
  const user = await requirePageUser("student");
  const { id } = await params;
  const query = await searchParams;
  const examId = Number(id);
  const requestedProblemId = Number(
    Array.isArray(query.problemId) ? query.problemId[0] : query.problemId,
  );
  const fromSubmissionValue = Array.isArray(query.fromSubmission)
    ? query.fromSubmission[0]
    : query.fromSubmission;
  const fromSubmissionId = fromSubmissionValue
    ? Number(fromSubmissionValue)
    : undefined;
  if (!Number.isInteger(examId)) notFound();

  const [exam, checkedRecord, studentProfile] = await Promise.all([
    prisma.exam.findUnique({
      where: { id: examId, ...studentExamAccess(user.id) },
      include: {
        problems: {
          include: {
            problem: {
              include: {
                testCases: {
                  where: { isSample: true },
                  orderBy: { id: "asc" },
                },
              },
            },
          },
          orderBy: [{ order: "asc" }, { id: "asc" }],
        },
      },
    }),
    expireExamRecordIfNeeded({ examId, userId: user.id }),
    prisma.studentProfile.findUnique({
      where: { userId: user.id },
      select: { aiAccessEnabled: true },
    }),
  ]);

  if (!exam) notFound();
  if (!checkedRecord) redirect(`/student/exams/${examId}`);
  if (checkedRecord.status !== "in_progress" || exam.status !== "published") {
    redirect(`/student/exams/${examId}/result`);
  }

  const endAt =
    getExamEndAt(checkedRecord.startedAt, exam.durationMin)?.toISOString() ??
    null;

  const problemIds = exam.problems.map((item) => item.problemId);
  const [latestSubmissions, defaultCodeTemplate, aiCooldownSeconds, savedAnswers] =
    await Promise.all([
      prisma.submission.findMany({
        where: {
          examId,
          userId: user.id,
          submissionType: "exam",
          problemId: { in: problemIds },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        distinct: ["problemId", "status"],
        select: {
          id: true,
          problemId: true,
          status: true,
          code: exam.examType === "objective",
          passedCount: true,
          totalCount: true,
          runtimeMs: true,
          createdAt: true,
        },
      }),
      getDefaultCppTemplate(),
      getAiCooldownSeconds("programming", "student"),
      exam.examType === "objective" ? prisma.objectiveExamAnswer.findMany({
        where: { examRecordId: checkedRecord.id }, select: { problemId: true, code: true },
      }) : [],
    ]);

  const latestByProblem = new Map<number, (typeof latestSubmissions)[number]>();
  const acceptedProblemIds = new Set<number>();
  latestSubmissions.forEach((submission) => {
    if (submission.status === "Accepted") {
      acceptedProblemIds.add(submission.problemId);
    }
    if (!latestByProblem.has(submission.problemId)) {
      latestByProblem.set(submission.problemId, submission);
    }
  });

  const savedByProblem = new Map(savedAnswers.map(row => [row.problemId, row.code]));
  const groups = exam.examType === "objective" ? exam.problems.map(item => {
    const items = parseObjectiveItems(item.snapshotObjectiveItems ?? item.problem.objectiveItems);
    return {
      problemId: item.problemId,
      count: items.length,
      labels: items.map(question => question.options.map(option => option.label)),
      saved: savedByProblem.get(item.problemId) ?? null,
      previous: latestByProblem.get(item.problemId)?.code ?? null,
    };
  }) : [];
  const serverNow = new Date().toISOString();
  const selectedItem =
    exam.problems.find((item) => item.problemId === requestedProblemId) ??
    exam.problems[0];
  const selectedProblem = selectedItem?.problem;
  const nextProblemHref = selectedProblem
    ? getNextExamProblemHref(user.role, exam, selectedProblem.id)
    : undefined;
  const selectedLatest = selectedProblem
    ? latestByProblem.get(selectedProblem.id)
    : null;
  const selectedProblemType = normalizeProblemType(
    selectedItem?.snapshotProblemType ?? selectedProblem?.problemType,
  );
  const objectiveItems =
    selectedProblem && selectedProblemType === "objective"
      ? getPublicObjectiveItems(
          parseObjectiveItems(selectedItem?.snapshotObjectiveItems ?? selectedProblem.objectiveItems),
        )
      : [];
  const samples = selectedProblem
    ? getDisplaySamples({
        sampleInput: selectedProblem.sampleInput,
        sampleOutput: selectedProblem.sampleOutput,
        testCases: selectedProblem.testCases.map((testCase) => ({
          id: testCase.id,
          input: testCase.input,
          output: testCase.output,
        })),
      })
    : [];
  const showProblemTabs = exam.problems.length > 1;

  return (
    <>
      <ExamExitGuard examId={exam.id} />
      <div className="ws-exam-top">
        <section className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="arena-kicker">
              Taking Exam
            </p>
            <PageHeading kind="exam" className="mt-2">{exam.title}</PageHeading>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <ProblemTypeBadge type={exam.examType} />
              <p className="text-sm font-semibold text-ink-600">
                {exam.durationMin
                  ? `考试时长：${exam.durationMin} 分钟`
                  : "不限时"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ExamCountdown
              endAt={endAt}
              examId={exam.id}
              serverNow={serverNow}
            />
            {exam.examType === "objective" ? (
              <span className="border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
                切题自动暂存。检查并交卷后还需确认。{exam.durationMin ? "超时按已保存的答案计分。" : ""}
              </span>
            ) : (
              <ExamSubmitButton examId={exam.id} />
            )}
          </div>
        </section>

        {showProblemTabs && selectedProblem ? (
          <nav
            aria-label="考试题目切换"
            className="surface mb-6"
            data-exam-problem-tabs
          >
            <div className="exam-problem-tabs-track">
              {exam.problems.map((item, index) => {
                const latest = latestByProblem.get(item.problemId);
                const active = item.problemId === selectedProblem.id;
                const isProgramming =
                  normalizeProblemType(
                    item.snapshotProblemType ?? item.problem.problemType,
                  ) === "programming";
                const isAccepted =
                  isProgramming && acceptedProblemIds.has(item.problemId);
                const statusLabel = groups[index]
                  ? <ExamGroupStatus group={groups[index]} />
                  : isAccepted ? "已通过" : latest ? "未通过" : "未提交";
                return (
                  <NavigationLink
                    aria-current={active ? "page" : undefined}
                    className={`exam-problem-tab ${
                      isAccepted ? "is-accepted" : "problem-hover-incomplete"
                    } ${active ? "is-active" : ""}`}
                    href={`/student/exams/${exam.id}/take?problemId=${item.problemId}`}
                    key={item.id}
                    pendingLabel={`正在打开第 ${index + 1} 题`}
                    contentClassName="exam-problem-tab-content"
                  >
                    <span className="exam-problem-tab-index">{index + 1}</span>
                    <span className="exam-problem-tab-title">
                      {item.snapshotTitle ?? item.problem.title}
                    </span>
                    <span className="exam-problem-tab-status">{statusLabel}</span>
                  </NavigationLink>
                );
              })}
            </div>
          </nav>
        ) : null}
      </div>

      {selectedProblem ? (
        <ProblemWorkspace accountId={user.id} role={user.role} problemId={selectedProblem.id}>
          <article className="surface min-w-0 p-5 md:p-6">
            <div className="flex flex-wrap items-center gap-3">
              <PageHeading as="h2" kind="problem">{selectedItem?.snapshotTitle ?? selectedProblem.title}</PageHeading>
              <UiBadge tone="neutral">{selectedProblem.difficulty}</UiBadge>
              <UiBadge tone="neutral">{selectedProblem.category || "未分类"}</UiBadge>
              <ProblemTypeBadge type={selectedProblemType} />
              <CopyProblemButton
                category={selectedProblem.category}
                dataRange={selectedProblem.dataRange}
                description={selectedProblem.description}
                difficulty={selectedProblem.difficulty}
                inputDescription={selectedProblem.inputDescription}
                outputDescription={selectedProblem.outputDescription}
                samples={samples}
                title={selectedItem?.snapshotTitle ?? selectedProblem.title}
                problemType={selectedProblemType}
                objectiveItems={objectiveItems}
              />
            </div>
            <ProblemSection headingLevel={3}
              title="题目描述"
              value={selectedProblem.description}
            />
            {selectedProblemType === "objective" ? (
              <ObjectiveProblemContent items={objectiveItems} />
            ) : (
              <>
                <ProblemSection headingLevel={3}
                  title="输入格式"
                  value={selectedProblem.inputDescription}
                />
                <ProblemSection headingLevel={3}
                  title="输出格式"
                  value={selectedProblem.outputDescription}
                />
                <ProblemSamples headingLevel={3} samples={samples} />
                <ProblemSection headingLevel={3}
                  title="数据范围"
                  value={selectedProblem.dataRange || "暂无"}
                />
                {selectedLatest && (
                  <section className="mt-5 border-t border-ink-950/10 pt-4">
                    <h3 className="font-bold">本题最近一次考试提交</h3>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-700">
                      <StatusBadge status={selectedLatest.status} />
                      <span>{selectedLatest.passedCount}/{selectedLatest.totalCount} 测试点</span>
                      <span>{selectedLatest.runtimeMs}ms</span>
                      <span>{formatDate(selectedLatest.createdAt)}</span>
                    </div>
                  </section>
                )}
              </>
            )}
          </article>

          <aside className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4 xl:self-start">
            {selectedLatest && selectedProblemType === "objective" && (
              <section className="surface p-5">
                <h2 className="text-lg font-black">本题最近一次考试提交</h2>
                <div className="mt-3 grid gap-2 text-sm font-semibold text-ink-700">
                  <span>答对 {selectedLatest.passedCount}/{selectedLatest.totalCount} 小题</span>
                </div>
              </section>
            )}
            <ProblemSubmitForm
              nextProblemHref={nextProblemHref}
              objectiveItems={objectiveItems}
              draftContext={{ userId: user.id, role: user.role, scope: "exam", examId: exam.id }}
              aiCooldownSeconds={aiCooldownSeconds ?? undefined}
              aiEnabled={
                selectedProblemType === "programming" &&
                exam.aiEnabled &&
                Boolean(studentProfile?.aiAccessEnabled)
              }
              aiStudentId={user.id}
              key={`exam-${exam.id}-problem-${selectedProblem.id}-${
                Number.isInteger(fromSubmissionId) ? fromSubmissionId : "draft"
              }`}
              defaultCodeTemplate={defaultCodeTemplate}
              detailHrefBase="/student/submissions"
              examId={exam.id}
              examEndsAt={endAt}
              examServerNow={serverNow}
              examGroups={groups}
              fromSubmissionId={
                Number.isInteger(fromSubmissionId)
                  ? fromSubmissionId
                  : undefined
              }
              problemType={selectedProblemType}
              problemId={selectedProblem.id}
              firstSample={samples[0]}
              sampleCount={samples.length}
              refreshOnSuccess
            />
          </aside>
        </ProblemWorkspace>
      ) : (
        <section className="surface p-10 text-center text-sm font-semibold text-ink-600">
          <AcademyEmptyState compact icon="exam" title="该考试暂未添加题目" description="当前没有可显示的考试题目。" />
        </section>
      )}
    </>
  );
}
