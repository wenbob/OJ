import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAiProviderFingerprint,
  getEffectiveAiProviderConfig,
  type AiProviderRuntimeConfig,
} from "@/lib/aiProvider";
import { requireApiUser } from "@/lib/auth";
import {
  createTeacherInsightInput,
  hashTeacherInsightInput,
  requestTeacherLearningInsight,
} from "@/lib/teacherLearningInsight";
import { clearTeacherInsightRateLimits } from "@/lib/teacherInsightRateLimit";
import { prisma } from "@/lib/prisma";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  getCooldown: vi.fn(),
  getDetail: vi.fn(),
  history: vi.fn(),
  requestInsight: vi.fn(),
}));

const providerConfig: AiProviderRuntimeConfig = {
  apiKey: "test-key",
  baseUrl: "https://api.deepseek.com",
  customThinkingProtocol: "none",
  legacyFallback: false,
  model: "deepseek-v4-pro",
  provider: "deepseek",
  thinkingMode: "enabled",
};

vi.mock("@/lib/auth", () => ({
  requireApiUser: vi.fn(async () => ({
    user: { id: 1, username: "admin", role: "admin" },
    response: null,
  })),
}));

vi.mock("@/lib/teacherHistoryInsight", () => ({ getTeacherHistoryCategories: mocks.history }));

vi.mock("@/lib/teacherLearning", () => ({
  getTeacherLearningStudentDetail: mocks.getDetail,
}));

vi.mock("@/lib/aiRuntimeSettings", () => ({
  getAiCooldownSeconds: mocks.getCooldown,
}));

vi.mock("@/lib/aiProvider", async () => {
  const actual = await vi.importActual<typeof import("@/lib/aiProvider")>(
    "@/lib/aiProvider",
  );
  return {
    ...actual,
    getEffectiveAiProviderConfig: vi.fn(async () => providerConfig),
  };
});

vi.mock("@/lib/teacherLearningInsight", async () => {
  const actual = await vi.importActual<typeof import("@/lib/teacherLearningInsight")>(
    "@/lib/teacherLearningInsight",
  );
  return { ...actual, requestTeacherLearningInsight: mocks.requestInsight };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    learningInsightSnapshot: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

const analytics = {
  categories: [],
  hasLearningData: true,
  issueLabels: ["逻辑判断需加强"],
  latestFailures: [],
  pendingProblems: [],
  problems: [],
  statusCounts: { "Wrong Answer": 2 },
  stuckProblems: [],
  summary: {
    acceptedProblemCount: 1,
    attemptedProblemCount: 2,
    failedSubmissionCount: 2,
    lastTrainingAt: new Date("2026-07-15T08:00:00Z"),
    pendingProblemCount: 1,
    submissionCount: 3,
    uniqueAcceptedInWindow: 1,
  },
  window: "30d" as const,
  windowStartedAt: new Date("2026-06-15T08:00:00Z"),
};

const detail = {
  analytics,
  recommendations: { problems: [], targetCategories: ["循环"] },
  student: { id: 7, username: "student" },
};

function request(body: unknown) {
  return new Request("http://oj.local/api/admin/learning/insight", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/admin/learning/insight", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearTeacherInsightRateLimits();
    mocks.getCooldown.mockResolvedValue(13);
    mocks.getDetail.mockResolvedValue(detail);
    mocks.history.mockResolvedValue(undefined);
    mocks.requestInsight.mockImplementation(
      async (
        _prompt: string,
        _config: AiProviderRuntimeConfig,
        onProviderRequest?: () => void,
      ) => {
        onProviderRequest?.();
        return "主要问题：逻辑判断需要加强。\n数据依据：Wrong Answer 2 次。\n教学建议：先练条件判断。\n专项练习重点：循环。 ";
      },
    );
    vi.mocked(prisma.learningInsightSnapshot.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.learningInsightSnapshot.upsert).mockResolvedValue({
      generatedAt: new Date("2026-07-15T09:00:00Z"),
    } as never);
  });

  it("allows admins and stores an aggregate-only generated summary", async () => {
    const response = await POST(request({ studentId: 7, window: "30d" }) as never);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.cached).toBe(false);
    expect(body.cooldownSeconds).toBe(13);
    expect(mocks.getCooldown).toHaveBeenCalledWith("programming", "admin");
    expect(requestTeacherLearningInsight).toHaveBeenCalledWith(
      expect.not.stringContaining("#include"),
      providerConfig,
      expect.any(Function),
    );
    expect(prisma.learningInsightSnapshot.upsert).toHaveBeenCalled();
  });

  it("returns a matching database snapshot without calling DeepSeek", async () => {
    const input = createTeacherInsightInput({
      analytics,
    });
    vi.mocked(prisma.learningInsightSnapshot.findUnique).mockResolvedValueOnce({
      generatedAt: new Date("2026-07-15T08:30:00Z"),
      inputHash: hashTeacherInsightInput(
        input,
        createAiProviderFingerprint(providerConfig),
      ),
      summary: "缓存摘要",
    } as never);
    const response = await POST(request({ studentId: 7, window: "30d" }) as never);
    const body = await response.json();
    expect(body.cached).toBe(true);
    expect(body.aiSummary).toBe("缓存摘要");
    expect(mocks.getCooldown).not.toHaveBeenCalled();
    expect(requestTeacherLearningInsight).not.toHaveBeenCalled();
  });

  it("uses server aggregates and invalidates stale cached summaries when history changes", async () => {
    mocks.history.mockResolvedValueOnce([{
      category: "语法", type: "objective", wrong: 4, relapse: 1, repeated: 2, blank: 3,
      diagnoses: [{ reason: "审题", count: 2 }],
    }]);
    vi.mocked(prisma.learningInsightSnapshot.findUnique).mockResolvedValue({
      inputHash: hashTeacherInsightInput(createTeacherInsightInput({ analytics }), createAiProviderFingerprint(providerConfig)),
      summary: "旧摘要",
    } as never);
    const response = await POST(request({ studentId: 7, window: "30d", history: "无效的客户端数据" }) as never);
    expect((await response.json()).cached).toBe(false);
    expect(mocks.history).toHaveBeenCalledWith(7, "30d");
    const prompt = mocks.requestInsight.mock.calls[0][0] as string;
    expect(prompt).toContain("客观小题，语法，曾经做错 4 题，通过后又错 1 题，同期错至少 3 次 2 题，漏答 3 题，教师确认错因 审题 2 次");
    expect(prompt).not.toContain("无效的客户端数据");
  });

  it("can still generate the original programming summary if the optional query fails", async () => {
    mocks.history.mockRejectedValueOnce(new Error("private database failure"));
    const response = await POST(request({ studentId: 7, window: "30d" }) as never);
    expect(response.status).toBe(200);
    const prompt = mocks.requestInsight.mock.calls[0][0] as string;
    expect(prompt).toContain("逻辑判断需加强");
    expect(prompt).not.toContain("private database failure");
    expect(prompt).not.toContain("错题档案");
  });

  it("keeps rule data available when DeepSeek fails", async () => {
    mocks.requestInsight.mockRejectedValueOnce(new Error("AI 服务异常"));
    const response = await POST(request({ studentId: 7, window: "30d" }) as never);
    const body = await response.json();
    expect(response.status).toBe(502);
    expect(body.error).toContain("AI 服务异常");
    expect(body.rules.summary.submissionCount).toBe(3);
  });

  it("keeps rule data available when AI configuration storage fails", async () => {
    vi.mocked(getEffectiveAiProviderConfig).mockRejectedValueOnce(
      new Error("database busy"),
    );

    const response = await POST(
      request({ studentId: 7, window: "30d" }) as never,
    );
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.error).toContain("规则诊断仍可正常使用");
    expect(body.rules.summary.submissionCount).toBe(3);
    expect(JSON.stringify(body.rules)).not.toContain("student");
    expect(requestTeacherLearningInsight).not.toHaveBeenCalled();
  });

  it("applies the configured cooldown after an upstream failure", async () => {
    mocks.requestInsight.mockImplementationOnce(
      async (
        _prompt: string,
        _config: AiProviderRuntimeConfig,
        onProviderRequest?: () => void,
      ) => {
        onProviderRequest?.();
        throw new Error("AI 服务异常");
      },
    );

    const failed = await POST(
      request({ studentId: 7, window: "30d" }) as never,
    );
    const failedBody = await failed.json();
    const limited = await POST(
      request({ studentId: 8, window: "30d" }) as never,
    );
    const limitedBody = await limited.json();

    expect(failed.status).toBe(502);
    expect(failedBody.cooldownSeconds).toBe(13);
    expect(limited.status).toBe(429);
    expect(limitedBody.retryAfterSeconds).toBeGreaterThan(0);
    expect(limited.headers.get("Retry-After")).toBe(
      String(limitedBody.retryAfterSeconds),
    );
  });

  it("rejects non-admin callers", async () => {
    vi.mocked(requireApiUser).mockResolvedValueOnce({
      user: null,
      response: new Response(JSON.stringify({ error: "权限不足" }), { status: 403 }) as never,
    });
    const response = await POST(request({ studentId: 7, window: "30d" }) as never);
    expect(response.status).toBe(403);
    expect(mocks.getDetail).not.toHaveBeenCalled();
  });
});
