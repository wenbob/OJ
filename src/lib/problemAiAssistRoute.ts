import { NextRequest, NextResponse } from "next/server";
import { AI_CHAT_QUICK_PROMPTS } from "./aiChat";
import { getPracticeApproach, practiceApproachForLevel } from "./practiceTeaching";
import { readEditorChange, readPracticeTopics } from "./practiceFollowUp";
import { describePracticeProgress, describePracticeRevision } from "./practiceRevision";
import {
  AI_ASSIST_MAX_ASSISTANT_MESSAGE_CHARS,
  AI_ASSIST_MAX_CODE_BYTES,
  AI_ASSIST_MAX_HISTORY_MESSAGES,
  AI_ASSIST_MAX_QUESTION_CHARS,
  AI_ASSIST_MAX_USER_MESSAGE_CHARS,
  buildAiAssistPrompt,
  repeatsPracticeAdvice,
  isAiAssistTimeoutError,
  requestAiAdvice,
  type AiAssistProviderTelemetry,
  type AiAssistHistoryMessage,
  type AiAssistMode,
  type AiCoachContext,
  type PracticeGuide,
} from "@/lib/aiAssist";
import {
  createAiProviderFingerprint,
  getEffectiveAiProviderConfig,
  type AiProviderRuntimeConfig,
} from "@/lib/aiProvider";
import {
  AiUsageAuditError,
  completeAiUsageTurn,
  createPendingAiUsageTurn,
  emptyAiProviderTelemetry,
  failAiUsageTurn,
  findExistingAiUsageTurn,
  isValidAiClientId,
  mergeAiProviderTelemetry,
  normalizeAiClientId,
} from "@/lib/aiUsageAudit";
import {
  createAiAssistAdviceCacheKey,
  getCachedAiAssistAdvice,
  setCachedAiAssistAdvice,
} from "@/lib/aiAssistCache";
import {
  encodeAiAssistStreamEvent,
  splitAiAssistAdvice,
  type AiAssistStreamEvent,
} from "@/lib/aiAssistStream";
import {
  reserveAiAssistRequest,
} from "@/lib/aiAssistRateLimit";
import { getAiCooldownSeconds } from "@/lib/aiRuntimeSettings";
import { requireApiUser } from "@/lib/auth";
import { isExamSubmissionOnTime } from "@/lib/examScoring";
import { normalizeProblemType } from "@/lib/objectiveProblem";
import { studentExamAccess } from "@/lib/examAudience";
import { prisma } from "@/lib/prisma";
import {
  PayloadTooLargeError,
  REQUEST_LIMITS,
  ensureTextWithinByteLimit,
  readJsonWithLimit,
} from "@/lib/requestLimits";
import {
  aiProgrammingPromptSettingKeys,
  boolSetting,
  getDefaultCppTemplate,
  getSetting,
} from "@/lib/settings";
import { sanitizeSubmissionForStudent } from "@/lib/submissionVisibility";

function readMode(value: unknown): AiAssistMode | null {
  if (value === "hint") return "overview";
  if (
    value === "overview" ||
    value === "next_step" ||
    value === "code_review" ||
    value === "question"
  ) {
    return value;
  }
  return null;
}

function readHistory(value: unknown) {
  if (value === undefined || value === null) {
    return { error: null, history: [] as AiAssistHistoryMessage[] };
  }
  if (!Array.isArray(value) || value.length > AI_ASSIST_MAX_HISTORY_MESSAGES) {
    return { error: "AI 对话记录不合法", history: [] as AiAssistHistoryMessage[] };
  }

  const history: AiAssistHistoryMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") {
      return { error: "AI 对话记录不合法", history: [] as AiAssistHistoryMessage[] };
    }
    const record = item as Record<string, unknown>;
    const role = record.role;
    const content = typeof record.content === "string" ? record.content.trim() : "";
    const maxChars =
      role === "user"
        ? AI_ASSIST_MAX_USER_MESSAGE_CHARS
        : AI_ASSIST_MAX_ASSISTANT_MESSAGE_CHARS;
    if (
      (role !== "user" && role !== "assistant") ||
      !content ||
      content.length > maxChars
    ) {
      return { error: "AI 对话记录不合法", history: [] as AiAssistHistoryMessage[] };
    }
    history.push({ role, content });
  }

  return { error: null, history };
}

class AiAssistExecutionError extends Error {
  constructor(
    error: unknown,
    readonly providerCallCount: number,
    readonly telemetry: AiAssistProviderTelemetry,
  ) {
    super(error instanceof Error ? error.message : "AI 服务异常");
    this.name = error instanceof Error ? error.name : "Error";
  }
}

async function requestValidAiAdvice(
  prompt: string,
  config: AiProviderRuntimeConfig,
  onProviderRequest: () => void,
  coach?: AiCoachContext,
) {
  const maxAttempts = 2;
  let lastError: unknown;
  let providerCallCount = 0;
  let telemetry = { ...emptyAiProviderTelemetry };
  let retryInstruction =
    "上一次回答没有通过安全检查。请不要抄写、引用或改写学生的任何一行源码，不要出现代码符号、代码语句或完整表达式。只用行号和自然语言说明问题与下一步。";
  if (coach) {
    retryInstruction = "上一次回答没有通过安全检查。重新用两句简短的口语表达，共不超过 90 字。" +
      (coach.mode === "code_review" && coach.guide.draft !== "empty"
        ? "定位有把握时只在开头写一次真实行号，然后说一种具体情形和一个自查方法。"
        : "不用行号，不分步骤，只讲眼前的一个重点。") +
      "只用汉字、数字和中文标点。比较关系用中文词语，不出现字母、运算符、变量名、源代码、替换写法、最终答案或测试结果。";
    if (coach.guide.change) retryInstruction += "这次略过修改经过，只核对当前版本，最多标注一个尚有问题的行号。";
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const attemptPrompt =
        attempt === 1
          ? prompt
          : `${prompt}

重新回答要求：${retryInstruction}`;
      const advice = (
        await requestAiAdvice(attemptPrompt, config, (value) => {
          telemetry = mergeAiProviderTelemetry(telemetry, value);
        }, () => {
          onProviderRequest();
          providerCallCount += 1;
        }, coach)
      ).trim();
      if (!advice) {
        throw new Error("AI 这次没有返回清楚的思路，请稍后再试。");
      }
      if (coach?.previousReplies?.length && repeatsPracticeAdvice(advice, coach.previousReplies)) {
        retryInstruction += "刚才的回复和对话中已有的提示相同。换一个角度，用一个具体情境问学生如何自查，不要重述之前的结论。";
        throw new Error("AI 这次没有返回清楚的思路，请稍后再试。");
      }
      return { advice, providerCallCount, telemetry };
    } catch (error) {
      lastError = error;
      if (
        error instanceof Error &&
        error.message.includes("还没写出最终思路")
      ) {
        retryInstruction =
          "上一次把时间都用在思考，没有写出最终正文。这次不要展开长推理，直接给出不超过 300 字的最终提示。仍然不能抄写源码或提供代码。";
      }
      if (attempt >= maxAttempts || !isRetryableAiAssistError(error)) {
        throw new AiAssistExecutionError(error, providerCallCount, telemetry);
      }
    }
  }

  throw new AiAssistExecutionError(lastError, providerCallCount, telemetry);
}

function isRetryableAiAssistError(error: unknown) {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes("没有返回清楚的思路") ||
    error.message.includes("还没写出最终思路") ||
    error.message.includes("返回格式异常") ||
    error.message.includes("请求失败：5")
  );
}

function safeAiAssistErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (isAiAssistTimeoutError(error)) {
    return "AI 服务响应超时，请稍后再试。";
  }
  if (message.includes("未配置")) return "AI 服务暂未配置，请联系老师。";
  if (message.includes("没有返回清楚的思路")) {
    return "AI 这次没有返回清楚的思路，请稍后再试。";
  }
  if (message.includes("还没写出最终思路")) {
    return "AI 还在思考这道题，这次没写出最终思路，请稍后再试。";
  }
  if (message.includes("返回格式异常")) {
    return "AI 服务返回异常，请稍后再试。";
  }
  if (message.includes("响应超时")) {
    return "AI 服务响应超时，请稍后再试。";
  }
  if (message.includes("请求失败：429")) {
    return "AI 服务正忙，请稍后再试。";
  }
  return "AI 服务异常，请稍后再试。";
}

class AiAssistResponseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly cooldownSeconds = 0,
  ) {
    super(message);
  }
}

async function executeLoggedAiAssist({
  cacheKey,
  cachedAdvice,
  coach,
  config,
  cooldownSeconds,
  onProviderRequest,
  prompt,
  requestId,
  startedAt,
}: {
  cacheKey: string | null;
  cachedAdvice: string | null;
  coach?: AiCoachContext;
  config: AiProviderRuntimeConfig;
  cooldownSeconds: number;
  onProviderRequest: () => void;
  prompt: string;
  requestId: string;
  startedAt: number;
}) {
  if (cachedAdvice) {
    try {
      await completeAiUsageTurn({
        advice: cachedAdvice,
        cached: true,
        completedAt: new Date(),
        providerCallCount: 0,
        requestId,
        startedAt,
        telemetry: emptyAiProviderTelemetry,
      });
    } catch {
      throw new AiAssistResponseError(
        "AI 使用记录暂时无法保存，请稍后再试。",
        503,
      );
    }
    return { advice: cachedAdvice, cached: true, cooldownSeconds: 0 };
  }

  let result: Awaited<ReturnType<typeof requestValidAiAdvice>>;
  try {
    result = await requestValidAiAdvice(prompt, config, onProviderRequest, coach);
  } catch (error) {
    const safeError = safeAiAssistErrorMessage(error);
    try {
      await failAiUsageTurn({
        completedAt: new Date(),
        errorMessage: safeError,
        providerCallCount:
          error instanceof AiAssistExecutionError ? error.providerCallCount : 0,
        requestId,
        startedAt,
        telemetry:
          error instanceof AiAssistExecutionError
            ? error.telemetry
            : emptyAiProviderTelemetry,
      });
    } catch {
      // Stale pending rows are marked interrupted by the next maintenance pass.
    }
    throw new AiAssistResponseError(
      safeError,
      502,
      error instanceof AiAssistExecutionError && error.providerCallCount > 0
        ? cooldownSeconds
        : 0,
    );
  }

  try {
    await completeAiUsageTurn({
      advice: result.advice,
      cached: false,
      completedAt: new Date(),
      providerCallCount: result.providerCallCount,
      requestId,
      startedAt,
      telemetry: result.telemetry,
    });
  } catch {
    const storageError = "AI 使用记录暂时无法保存，请稍后再试。";
    try {
      await failAiUsageTurn({
        completedAt: new Date(),
        errorMessage: storageError,
        providerCallCount: result.providerCallCount,
        requestId,
        startedAt,
        telemetry: result.telemetry,
      });
    } catch {
      // Maintenance later converts an unrecoverable pending row to interrupted.
    }
    throw new AiAssistResponseError(storageError, 503, cooldownSeconds);
  }

  if (cacheKey) {
    setCachedAiAssistAdvice({ advice: result.advice, key: cacheKey });
  }
  return {
    advice: result.advice,
    cached: false,
    cooldownSeconds,
  };
}

function createAiAssistStreamResponse({
  conversationId,
  execute,
  overview,
  remainingCooldownSeconds,
  release,
  requestId,
}: {
  conversationId: string;
  execute: () => Promise<{
    advice: string;
    cached: boolean;
    cooldownSeconds: number;
  }>;
  overview: boolean;
  remainingCooldownSeconds: () => number;
  release: () => void;
  requestId: string;
}) {
  const encoder = new TextEncoder();
  let clientClosed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: AiAssistStreamEvent) => {
        if (clientClosed) return;
        try {
          controller.enqueue(encoder.encode(encodeAiAssistStreamEvent(event)));
        } catch {
          clientClosed = true;
        }
      };
      const streamStartedAt = Date.now();
      emit({
        event: "status",
        data: {
          phase: "thinking",
          message: overview ? "AI 已收到问题，正在读题……" : "AI 已收到问题，正在结合题目和你的代码思考……",
          elapsedSeconds: 0,
        },
      });
      const heartbeat = setInterval(() => {
        const elapsedSeconds = Math.floor((Date.now() - streamStartedAt) / 1000);
        emit({
          event: "status",
          data: {
            phase: "thinking",
            message: `AI 仍在认真思考，已用时 ${elapsedSeconds} 秒……`,
            elapsedSeconds,
          },
        });
      }, 2_000);

      void (async () => {
        try {
          const result = await execute();
          clearInterval(heartbeat);
          emit({
            event: "status",
            data: {
              phase: "answering",
              message: "AI 已想好，正在整理提示……",
            },
          });
          for (const text of splitAiAssistAdvice(result.advice)) {
            emit({ event: "chunk", data: { text } });
            await new Promise((resolve) => setTimeout(resolve, 24));
          }
          emit({
            event: "done",
            data: {
              cached: result.cached,
              cooldownSeconds: result.cooldownSeconds,
              remainingCooldownSeconds: remainingCooldownSeconds(),
              conversationId,
              requestId,
            },
          });
        } catch (error) {
          clearInterval(heartbeat);
          emit({
            event: "error",
            data: {
              error:
                error instanceof AiAssistResponseError
                  ? error.message
                  : "AI 服务异常，请稍后再试。",
              conversationId,
              cooldownSeconds:
                error instanceof AiAssistResponseError
                  ? error.cooldownSeconds
                  : 0,
              remainingCooldownSeconds: remainingCooldownSeconds(),
              requestId,
              status: error instanceof AiAssistResponseError ? error.status : 502,
            },
          });
        } finally {
          clearInterval(heartbeat);
          release();
          if (!clientClosed) {
            try {
              controller.close();
            } catch {
              clientClosed = true;
            }
          }
        }
      })();
    },
    cancel() {
      clientClosed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function handleProblemAssist(
  request: NextRequest,
  options: {
    audience: "staff" | "student";
    requiredProblemId?: number;
  },
) {
  const auth = await requireApiUser(
    request,
    options.audience === "staff"
      ? (["admin", "teacher"] as const)
      : "student",
  );
  if (auth.response) return auth.response;
  if (!auth.user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await readJsonWithLimit(request, REQUEST_LIMITS.aiAssistJsonBytes);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: error.message }, { status: 413 });
    }
    return NextResponse.json({ error: "请求格式不合法" }, { status: 400 });
  }

  const record =
    typeof body === "object" && body ? (body as Record<string, unknown>) : {};
  const problemId = Number(record.problemId);
  const requestedExamId =
    record.examId === undefined || record.examId === null || record.examId === ""
      ? null
      : Number(record.examId);
  const mode = readMode(record.mode);
  const code = typeof record.code === "string" ? record.code : "";
  const question =
    typeof record.question === "string" ? record.question.trim() : "";
  const parsedHistory = readHistory(record.history);
  if (record.stream !== undefined && typeof record.stream !== "boolean") {
    return NextResponse.json({ error: "流式参数不合法" }, { status: 400 });
  }
  const wantsStream =
    record.stream === true ||
    request.headers.get("accept")?.includes("text/event-stream") === true;
  if (
    record.conversationId !== undefined &&
    !isValidAiClientId(record.conversationId)
  ) {
    return NextResponse.json({ error: "AI 对话标识不合法" }, { status: 400 });
  }
  if (record.requestId !== undefined && !isValidAiClientId(record.requestId)) {
    return NextResponse.json({ error: "AI 请求标识不合法" }, { status: 400 });
  }
  const conversationId = normalizeAiClientId(record.conversationId);
  const requestId = normalizeAiClientId(record.requestId);

  if (!Number.isInteger(problemId)) {
    return NextResponse.json({ error: "题目 ID 不合法" }, { status: 400 });
  }
  if (
    options.requiredProblemId !== undefined &&
    problemId !== options.requiredProblemId
  ) {
    return NextResponse.json(
      { error: "请求题目与当前页面不一致" },
      { status: 400 },
    );
  }
  if (requestedExamId !== null && !Number.isInteger(requestedExamId)) {
    return NextResponse.json({ error: "考试 ID 不合法" }, { status: 400 });
  }
  if (!mode) {
    return NextResponse.json({ error: "AI 类型不合法" }, { status: 400 });
  }
  if (record.coach !== undefined || record.hintLevel !== undefined || record.hintFormat !== undefined ||
      record.review !== undefined || record.reviewSubmissionId !== undefined || record.reviewQuestionId !== undefined ||
      conversationId.startsWith("reflect-") ||
      (record.reread !== undefined && (mode !== "overview" || typeof record.reread !== "boolean"))) {
    return NextResponse.json({ error: "请刷新页面后重新提问。" }, { status: 400 });
  }
  if (record.code !== undefined && typeof record.code !== "string") {
    return NextResponse.json({ error: "当前代码格式不合法" }, { status: 400 });
  }
  if (record.question !== undefined && typeof record.question !== "string") {
    return NextResponse.json({ error: "问题格式不合法" }, { status: 400 });
  }
  if (parsedHistory.error) {
    return NextResponse.json({ error: parsedHistory.error }, { status: 400 });
  }
  if (mode === "question" && !question) {
    return NextResponse.json(
      { error: "请输入与当前题目有关的问题" },
      { status: 400 },
    );
  }
  if (question.length > AI_ASSIST_MAX_QUESTION_CHARS) {
    return NextResponse.json(
      { error: `问题不能超过 ${AI_ASSIST_MAX_QUESTION_CHARS} 字` },
      { status: 400 },
    );
  }
  try {
    ensureTextWithinByteLimit(code, AI_ASSIST_MAX_CODE_BYTES, "当前代码");
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof PayloadTooLargeError
            ? error.message
            : "当前代码内容过大",
      },
      { status: 413 },
    );
  }

  const [problem, studentProfile] = await Promise.all([
    prisma.problem.findUnique({
      where: { id: problemId },
      include: {
        learningLabels: { where: { itemNumber: 0, stale: 0 }, select: { level: true }, take: 1 },
        testCases: {
          where: { isSample: true },
          orderBy: { id: "asc" },
          select: { input: true, output: true },
        },
      },
    }),
    options.audience === "student"
      ? prisma.studentProfile.findUnique({
          where: { userId: auth.user.id },
          select: { aiAccessEnabled: true },
        })
      : Promise.resolve(null),
  ]);

  if (!problem || problem.archivedAt) {
    return NextResponse.json({ error: "题目不存在" }, { status: 404 });
  }
  if (normalizeProblemType(problem.problemType) !== "programming") {
    return NextResponse.json(
      { error: "AI 助手暂只支持编程题" },
      { status: 400 },
    );
  }
  if (options.audience === "student") {
    if (!studentProfile?.aiAccessEnabled) {
      return NextResponse.json(
        { error: "你的 AI 对话权限尚未开通" },
        { status: 403 },
      );
    }
  } else if (!boolSetting(await getSetting("aiStaffProgrammingAssistEnabled"))) {
    return NextResponse.json(
      { error: "后台编程题 AI 助手尚未开启" },
      { status: 403 },
    );
  }

  let examId = requestedExamId;
  let examTitle: string | null = null;
  let activeExamResolved = false;
  if (options.audience === "student") {
    const activeExamRecords = await prisma.examRecord.findMany({
      where: {
        userId: auth.user.id,
        status: "in_progress",
      },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      take: 2,
      select: {
        examId: true,
        startedAt: true,
        exam: {
          select: {
            aiEnabled: true,
            audience: {
              select: {
                restricted: true,
                members: { where: { studentId: auth.user.id }, select: { studentId: true } },
              },
            },
            durationMin: true,
            status: true,
            title: true,
            problems: {
              where: { problemId },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    });

    if (activeExamRecords.length > 1) {
      return NextResponse.json(
        { error: "检测到多个进行中的考试，请先返回考试列表处理" },
        { status: 409 },
      );
    }

    const activeExamRecord = activeExamRecords[0];
    if (activeExamRecord) {
      const roster = activeExamRecord.exam.audience;
      if (roster?.restricted && !roster.members.length) {
        return NextResponse.json({ error: "考试不存在" }, { status: 404 });
      }
      if (
        requestedExamId !== null &&
        requestedExamId !== activeExamRecord.examId
      ) {
        return NextResponse.json(
          { error: "请求考试与当前进行中的考试不一致" },
          { status: 403 },
        );
      }
      if (activeExamRecord.exam.status !== "published") {
        return NextResponse.json(
          { error: "考试未发布或已经结束" },
          { status: 403 },
        );
      }
      if (
        !isExamSubmissionOnTime({
          createdAt: new Date(),
          durationMin: activeExamRecord.exam.durationMin,
          startedAt: activeExamRecord.startedAt,
        })
      ) {
        return NextResponse.json(
          { error: "考试已超时，不能继续使用 AI" },
          { status: 403 },
        );
      }
      if (activeExamRecord.exam.problems.length === 0) {
        return NextResponse.json(
          { error: "当前题目不属于正在进行的考试，考试期间不能使用日常练习 AI" },
          { status: 403 },
        );
      }
      if (!activeExamRecord.exam.aiEnabled) {
        return NextResponse.json(
          { error: "本场考试 AI 已关闭" },
          { status: 403 },
        );
      }

      examId = activeExamRecord.examId;
      examTitle = activeExamRecord.exam.title;
      activeExamResolved = true;
    }
  }

  if (examId === null) {
    const enabled =
      options.audience === "staff" ||
      boolSetting(await getSetting("aiPracticeEnabled"));
    if (!enabled) {
      return NextResponse.json({ error: "日常练习 AI 已关闭" }, { status: 403 });
    }
  } else if (!activeExamResolved) {
    const [exam, examRecord] = await Promise.all([
      prisma.exam.findUnique({
        where: {
          id: examId,
          ...(options.audience === "student" ? studentExamAccess(auth.user.id) : {}),
        },
        include: {
          problems: {
            where: { problemId },
            select: { id: true },
            take: 1,
          },
        },
      }),
      options.audience === "student"
        ? prisma.examRecord.findUnique({
            where: { examId_userId: { examId, userId: auth.user.id } },
          })
        : Promise.resolve(null),
    ]);

    if (!exam || exam.problems.length === 0) {
      return NextResponse.json(
        { error: "考试不存在，或当前题目不属于该考试" },
        { status: 404 },
      );
    }
    if (options.audience === "student") {
      if (exam.status !== "published") {
        return NextResponse.json(
          { error: "考试未发布或已经结束" },
          { status: 403 },
        );
      }
      if (!examRecord || examRecord.status !== "in_progress") {
        return NextResponse.json({ error: "考试未开始或已结束" }, { status: 403 });
      }
      if (
        !isExamSubmissionOnTime({
          createdAt: new Date(),
          durationMin: exam.durationMin,
          startedAt: examRecord.startedAt,
        })
      ) {
        return NextResponse.json(
          { error: "考试已超时，不能继续使用 AI" },
          { status: 403 },
        );
      }
      if (!exam.aiEnabled) {
        return NextResponse.json({ error: "本场考试 AI 已关闭" }, { status: 403 });
      }
    } else if (
      auth.user.role === "teacher" &&
      exam.createdById !== auth.user.id
    ) {
      return NextResponse.json({ error: "考试不存在" }, { status: 404 });
    }
    examTitle = exam.title;
  }

  // Staff exam practice keeps its exam context, but uses practice submissions
  // and guidance. Only a student's server-resolved exam is a formal exam.
  const practice = options.audience === "staff" || examId === null;
  const guidedAction = practice && mode !== "question";
  const userContent = mode === "question" ? question : AI_CHAT_QUICK_PROMPTS[mode];
  const promptHistory = mode === "overview" ? [] : parsedHistory.history;
  const promptCode = mode === "overview" ? "" : code;
  const practiceWhere = { userId: auth.user.id, problemId, submissionType: "practice", examId: null };
  const latestSubmissionRecord =
    mode === "overview"
      ? null
      : await prisma.submission.findFirst({
          where: practice ? practiceWhere : {
            userId: auth.user.id, problemId, examId, submissionType: "exam",
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            code: practice,
            errorMessage: true,
            passedCount: true,
            status: true,
            totalCount: true,
          },
        });
  // Only compare the two versions locally. Do not send a previous submission,
  // its error, or its pass/fail status with a different draft.
  const normalizeLines = (value: string) => value.replace(/\r\n?/g, "\n");
  const sameDraft = latestSubmissionRecord && (!practice ||
    (typeof latestSubmissionRecord.code === "string" &&
     normalizeLines(latestSubmissionRecord.code) === normalizeLines(promptCode)));
  const latestSubmission = sameDraft && latestSubmissionRecord
    ? sanitizeSubmissionForStudent({
        status: latestSubmissionRecord.status,
        errorMessage: latestSubmissionRecord.errorMessage,
        passedCount: latestSubmissionRecord.passedCount,
        totalCount: latestSubmissionRecord.totalCount,
      })
    : null;
  let guide: PracticeGuide | undefined;
  if (guidedAction) {
    const [approach, template] = await Promise.all([
      options.audience === "student"
        ? getPracticeApproach(auth.user.id).catch(() => "plain" as const)
        : "plain" as const,
      mode === "overview" ? "" : getDefaultCppTemplate(),
    ]);
    const empty = !promptCode.trim() || normalizeLines(promptCode).trim() === normalizeLines(template).trim();
    const sameAction = promptHistory.filter((message, index) =>
      message.role === "user" && message.content === userContent &&
      promptHistory[index + 1]?.role === "assistant").length;
    // Teaching staff never look up a student's stage. Use the verified problem
    // level as the common fallback when no active student stage is available.
    guide = {
      approach: approach === "plain" ? practiceApproachForLevel(problem.learningLabels?.[0]?.level) : approach,
      draft: empty ? "empty" : latestSubmission ? "submitted" : "edited",
      status: latestSubmission?.status,
      repeat: mode === "overview" ? record.reread === true : sameAction > 0,
      selfCheck: mode === "overview" ? record.reread === true && record.readingCheck === true : sameAction >= 2,
    };
    if (!empty && latestSubmission?.status !== "Accepted") {
      if (mode === "next_step") guide.progress = describePracticeProgress(promptCode);
      guide.earlierTopics = readPracticeTopics(record.earlierTopics);
      // A local edit since asking for help is more relevant than an older
      // submission. Without it, compare at most one preceding personal draft.
      const edit = readEditorChange(record.editorChange, promptCode);
      if (edit) {
        guide.change = { source: "editor", detail: edit };
      } else if (mode === "code_review" && !guide.repeat && latestSubmissionRecord) {
        const previous = sameDraft
          ? await prisma.submission.findFirst({
              where: practiceWhere,
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              cursor: { id: latestSubmissionRecord.id }, skip: 1,
              select: { code: true },
            })
          : latestSubmissionRecord;
        const detail = previous?.code && describePracticeRevision(previous.code, promptCode);
        if (detail) guide.change = { source: "practice", detail };
      }
    }
  }

  const customInstruction = await getSetting(
    aiProgrammingPromptSettingKeys[mode],
  );
  const prompt = buildAiAssistPrompt({
    code: promptCode,
    guide,
    customInstruction,
    history: promptHistory,
    latestSubmission,
    mode,
    problem: {
      title: problem.title,
      description: problem.description,
      inputDescription: problem.inputDescription,
      outputDescription: problem.outputDescription,
      dataRange: problem.dataRange,
      samples: problem.testCases,
    },
    question: mode === "question" ? question : "",
  });
  let aiProviderConfig: Awaited<
    ReturnType<typeof getEffectiveAiProviderConfig>
  >;
  try {
    aiProviderConfig = await getEffectiveAiProviderConfig("programming");
  } catch {
    return NextResponse.json(
      { error: "AI 服务配置暂时不可用，请稍后再试" },
      { status: 503 },
    );
  }
  const providerFingerprint =
    createAiProviderFingerprint(aiProviderConfig);

  const cacheKey =
    mode === "overview"
      ? createAiAssistAdviceCacheKey({
          mode,
          problemId,
          prompt,
          providerFingerprint,
        })
      : null;

  let existingTurn: Awaited<ReturnType<typeof findExistingAiUsageTurn>>;
  try {
    existingTurn = await findExistingAiUsageTurn({
      aiProfile: "programming",
      examId,
      mode,
      objectiveItemIndex: null,
      problemId,
      requestId,
      scope: examId === null ? "practice" : "exam",
      studentId: auth.user.id,
    });
  } catch {
    return NextResponse.json(
      { error: "AI 使用记录暂时无法读取，请稍后再试。" },
      { status: 503 },
    );
  }
  if (existingTurn.kind === "forbidden") {
    return NextResponse.json({ error: "AI 请求标识无权使用" }, { status: 403 });
  }
  if (existingTurn.kind === "conflict") {
    return NextResponse.json(
      { error: "AI 请求标识与当前请求不匹配" },
      { status: 409 },
    );
  }
  if (existingTurn.kind === "pending") {
    return NextResponse.json(
      {
        error: "AI 正在处理这次请求，请等待完成",
        conversationId: existingTurn.conversationId,
        requestId: existingTurn.requestId,
      },
      { status: 409 },
    );
  }
  if (existingTurn.kind === "completed") {
    return NextResponse.json({
      advice: existingTurn.advice,
      cached: existingTurn.cached,
      cooldownSeconds: 0,
      remainingCooldownSeconds: 0,
      conversationId: existingTurn.conversationId,
      replayed: true,
      requestId: existingTurn.requestId,
    });
  }
  if (existingTurn.kind === "failed") {
    return NextResponse.json(
      {
        error: existingTurn.error,
        cooldownSeconds: 0,
        remainingCooldownSeconds: 0,
        conversationId: existingTurn.conversationId,
        replayed: true,
        requestId: existingTurn.requestId,
      },
      { status: 502 },
    );
  }

  const cachedAdvice = cacheKey
    ? getCachedAiAssistAdvice({ key: cacheKey })
    : null;
  const configuredCooldownSeconds =
    (await getAiCooldownSeconds("programming", auth.user.role)) ??
    (auth.user.role === "student" ? 20 : 30);
  let release = () => {};
  let onProviderRequest = () => {};
  let remainingCooldownSeconds = () => 0;

  if (!cachedAdvice) {
    const reservation = reserveAiAssistRequest({
      cooldownSeconds: configuredCooldownSeconds,
      userId: auth.user.id,
    });
    if (!reservation.allowed) {
      const error =
        reservation.reason === "cooldown"
          ? `AI 使用过于频繁，请 ${reservation.retryAfterSeconds} 秒后再试`
          : reservation.reason === "user_busy"
            ? "AI 正在思考你刚才的问题，请等待本次结束后再试"
            : "AI 正在帮助其他同学，请稍后再试";
      return NextResponse.json(
        {
          error,
          retryAfterSeconds: reservation.retryAfterSeconds,
          remainingCooldownSeconds: reservation.reason === "cooldown" ? reservation.retryAfterSeconds : 0,
        },
        {
          headers: { "Retry-After": String(reservation.retryAfterSeconds) },
          status: 429,
        },
      );
    }
    release = reservation.release;
    onProviderRequest = reservation.markProviderRequest;
    remainingCooldownSeconds = reservation.remainingCooldownSeconds;
  }

  try {
    await createPendingAiUsageTurn({
      clientConversationId: conversationId,
      examId,
      examTitle,
      mode,
      problemId,
      problemTitle: problem.title,
      requestId,
      scope: examId === null ? "practice" : "exam",
      studentId: auth.user.id,
      userContent,
    });
  } catch (error) {
    release();
    return NextResponse.json(
      {
        error:
          error instanceof AiUsageAuditError && error.reason === "forbidden"
            ? error.message
            : "AI 使用记录暂时无法保存，请稍后再试。",
      },
      { status: error instanceof AiUsageAuditError ? 403 : 503 },
    );
  }

  const startedAt = Date.now();
  const execute = () =>
    executeLoggedAiAssist({
      cacheKey,
      cachedAdvice,
      coach: guide ? {
        mode, code: promptCode, guide,
        previousReplies: guide.repeat && guide.status !== "Accepted"
          ? promptHistory.filter(item => item.role === "assistant").map(item => item.content)
          : undefined,
      } : undefined,
      config: aiProviderConfig,
      cooldownSeconds: configuredCooldownSeconds,
      onProviderRequest,
      prompt,
      requestId,
      startedAt,
    });

  if (wantsStream) {
    return createAiAssistStreamResponse({
      conversationId,
      execute,
      overview: mode === "overview",
      remainingCooldownSeconds,
      release,
      requestId,
    });
  }

  try {
    const result = await execute();
    return NextResponse.json({
      advice: result.advice,
      cached: result.cached,
      cooldownSeconds: result.cooldownSeconds,
      remainingCooldownSeconds: remainingCooldownSeconds(),
      conversationId,
      requestId,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof AiAssistResponseError
            ? error.message
            : "AI 服务异常，请稍后再试。",
        cooldownSeconds:
          error instanceof AiAssistResponseError
            ? error.cooldownSeconds
            : 0,
        remainingCooldownSeconds: remainingCooldownSeconds(),
        conversationId,
        requestId,
      },
      { status: error instanceof AiAssistResponseError ? error.status : 502 },
    );
  } finally {
    release();
  }
}
