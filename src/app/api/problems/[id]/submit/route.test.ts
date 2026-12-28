import { beforeEach, describe, expect, it, vi } from "vitest";
import { judgeCppCode } from "@/lib/judge";
import { JudgeInfrastructureError } from "@/lib/judgeErrors";
import {
  enqueueJudgeTask,
  JudgeQueueFullError,
  JudgeQueueTimeoutError,
} from "@/lib/judgeQueue";
import { prisma } from "@/lib/prisma";
import { POST } from "./route";

vi.mock("@/lib/rewards", () => ({
  recordSubmissionOutcome: vi.fn(async () => ({ firstAccepted: true, rewards: { rewardId: null, doubledPoints: 0 } })),
  rewardTransaction: (_userId: number, task: never) => prisma.$transaction(task),
}));

const mocks = vi.hoisted(() => ({
  createSubmission: vi.fn(),
  enqueue: vi.fn(),
  findAssignment: vi.fn(),
  findCurrentAssignmentProblem: vi.fn(),
  updateAssignmentProblem: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireApiUser: vi.fn(async () => ({
    user: { id: 7, username: "student", role: "student" },
    response: null,
  })),
}));

vi.mock("@/lib/judge", () => ({
  judgeCppCode: vi.fn(async () => ({
    caseResults: [
      {
        actualOutput: "3",
        caseIndex: 1,
        errorMessage: null,
        expectedOutput: "3",
        input: "1 2",
        runtimeMs: 2,
        status: "Accepted",
      },
    ],
    errorMessage: null,
    passedCount: 1,
    runtimeMs: 2,
    status: "Accepted",
    totalCount: 1,
  })),
}));

vi.mock("@/lib/judgeQueue", () => {
  class MockJudgeQueueFullError extends Error {}
  class MockJudgeQueueOwnerLimitError extends Error {}
  class MockJudgeQueueTimeoutError extends Error {}
  return {
    enqueueJudgeTask: mocks.enqueue,
    JudgeQueueFullError: MockJudgeQueueFullError,
    JudgeQueueOwnerLimitError: MockJudgeQueueOwnerLimitError,
    JudgeQueueTimeoutError: MockJudgeQueueTimeoutError,
  };
});

vi.mock("@/lib/settings", () => ({
  getJudgeDefaultSettings: vi.fn(async () => ({ memoryLimitMb: 128, timeLimitMs: 1000 })),
}));

const assignment = {
  problems: [{ id: 88 }],
  status: "active",
  studentId: 7,
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback({
      learningAssignmentProblem: {
        findFirst: mocks.findCurrentAssignmentProblem,
        updateMany: mocks.updateAssignmentProblem,
      },
      submission: { create: mocks.createSubmission },
    })),
    learningAssignment: {
      findUnique: mocks.findAssignment,
    },
    problem: {
      findUnique: vi.fn(async () => ({
        id: 12,
        objectiveItems: null,
        problemType: "programming",
        testCases: [{ id: 1, input: "1 2", output: "3" }],
      })),
    },
  },
}));

function request(body: Record<string, unknown>) {
  return new Request("http://oj.local/api/problems/12/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "int main(){}", ...body }),
  });
}

describe("learning assignment submission attribution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.learningAssignment.findUnique).mockResolvedValue(assignment as never);
    mocks.findCurrentAssignmentProblem.mockResolvedValue({ id: 88 });
    mocks.updateAssignmentProblem.mockResolvedValue({ count: 1 });
    mocks.createSubmission.mockResolvedValue({
      caseResults: [],
      errorMessage: null,
      id: 99,
      passedCount: 1,
      runtimeMs: 2,
      status: "Accepted",
      totalCount: 1,
    });
    mocks.enqueue.mockImplementation(async (task: () => Promise<unknown>) =>
      task(),
    );
  });

  it("marks a correct assignment-linked practice Accepted in the same transaction", async () => {
    const response = await POST(
      request({ learningAssignmentId: 5 }) as never,
      { params: Promise.resolve({ id: "12" }) },
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.countedForLearningAssignment).toBe(true);
    expect(body.firstAccepted).toBe(true);
    expect(mocks.createSubmission).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ learningAssignmentId: 5, submissionType: "practice" }),
      }),
    );
    expect(mocks.updateAssignmentProblem).toHaveBeenCalledWith({
      data: { completedAt: expect.any(Date) },
      where: { completedAt: null, id: 88 },
    });
  });

  it("does not credit a normal daily Accepted", async () => {
    const response = await POST(
      request({}) as never,
      { params: Promise.resolve({ id: "12" }) },
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.countedForLearningAssignment).toBe(false);
    expect(mocks.updateAssignmentProblem).not.toHaveBeenCalled();
  });

  it("redacts output and runtime errors from the student response", async () => {
    mocks.createSubmission.mockResolvedValueOnce({
      caseResults: [
        {
          actualOutput: "HIDDEN_ACTUAL_RESPONSE",
          caseIndex: 1,
          errorMessage: "HIDDEN_STDERR_RESPONSE",
          expectedOutput: "HIDDEN_EXPECTED_RESPONSE",
          input: "HIDDEN_INPUT_RESPONSE",
          runtimeMs: 2,
          status: "Runtime Error",
        },
      ],
      errorMessage: "HIDDEN_STDERR_RESPONSE",
      id: 99,
      language: "C++17",
      passedCount: 0,
      runtimeMs: 2,
      status: "Runtime Error",
      totalCount: 1,
    });

    const response = await POST(request({}) as never, {
      params: Promise.resolve({ id: "12" }),
    });
    const body = await response.json();
    const serialized = JSON.stringify(body);

    expect(response.status).toBe(200);
    expect(body.submission.errorMessage).toBe("程序运行时异常");
    expect(body.submission.caseResults[0]).toMatchObject({
      actualOutput: "",
      errorMessage: "程序运行时异常",
      expectedOutput: "",
      input: "",
      studentDetailsHidden: true,
    });
    expect(serialized).not.toContain("HIDDEN_");
  });

  it("keeps a late judge result but detaches it when the teacher removed the problem", async () => {
    mocks.findCurrentAssignmentProblem.mockResolvedValueOnce(null);

    const response = await POST(
      request({ learningAssignmentId: 5 }) as never,
      { params: Promise.resolve({ id: "12" }) },
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.countedForLearningAssignment).toBe(false);
    expect(body.learningAssignmentDetached).toBe(true);
    expect(mocks.createSubmission).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ learningAssignmentId: null }),
      }),
    );
    expect(mocks.updateAssignmentProblem).not.toHaveBeenCalled();
  });

  it("rejects another student's assignment before judging", async () => {
    vi.mocked(prisma.learningAssignment.findUnique).mockResolvedValueOnce({
      ...assignment,
      studentId: 8,
    } as never);
    const response = await POST(
      request({ learningAssignmentId: 5 }) as never,
      { params: Promise.resolve({ id: "12" }) },
    );
    expect(response.status).toBe(403);
    expect(judgeCppCode).not.toHaveBeenCalled();
  });

  it("rejects archived assignments and unrelated problems", async () => {
    vi.mocked(prisma.learningAssignment.findUnique)
      .mockResolvedValueOnce({ ...assignment, status: "archived" } as never)
      .mockResolvedValueOnce({ ...assignment, problems: [] } as never);
    const archived = await POST(
      request({ learningAssignmentId: 5 }) as never,
      { params: Promise.resolve({ id: "12" }) },
    );
    const unrelated = await POST(
      request({ learningAssignmentId: 5 }) as never,
      { params: Promise.resolve({ id: "12" }) },
    );
    expect(archived.status).toBe(403);
    expect(unrelated.status).toBe(400);
  });

  it("rejects exam and assignment IDs used together", async () => {
    const response = await POST(
      request({ examId: 2, learningAssignmentId: 5 }) as never,
      { params: Promise.resolve({ id: "12" }) },
    );
    expect(response.status).toBe(400);
    expect(prisma.problem.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ["queue full", () => new JudgeQueueFullError()],
    ["queue timeout", () => new JudgeQueueTimeoutError()],
  ])("returns retryable 503 without saving on %s", async (_label, createError) => {
    mocks.enqueue.mockRejectedValueOnce(createError());

    const response = await POST(request({}) as never, {
      params: Promise.resolve({ id: "12" }),
    });
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(body.retryAfterSeconds).toBe(5);
    expect(body.error).toContain("队列繁忙");
    expect(mocks.createSubmission).not.toHaveBeenCalled();
    expect(enqueueJudgeTask).toHaveBeenCalled();
  });

  it("returns retryable 503 without recording an infrastructure failure", async () => {
    vi.mocked(judgeCppCode).mockRejectedValueOnce(
      new JudgeInfrastructureError("raw Docker detail"),
    );

    const response = await POST(request({}) as never, {
      params: Promise.resolve({ id: "12" }),
    });
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(body.error).toBe("评测服务暂时不可用，请稍后再试");
    expect(JSON.stringify(body)).not.toContain("Docker");
    expect(mocks.createSubmission).not.toHaveBeenCalled();
  });
});
