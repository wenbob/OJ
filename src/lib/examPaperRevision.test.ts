import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { examPaperRevision } from "./examPaperRevision";
import { POST } from "@/app/api/admin/exams/[id]/publish/route";
import { PUT } from "@/app/api/admin/exams/[id]/route";

const db = vi.hoisted(() => ({
  exam: { findFirst: vi.fn(), updateMany: vi.fn() },
  examProblem: { findMany: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/staffAccess", () => ({
  requireStaffApiUser: async () => ({ user: { role: "admin", id: 1 } }),
  getExamAccessWhere: () => ({ id: 3 }),
}));

const paper = [{ id: 7, problemId: 9, order: 1, score: 100 }];
const url = "http://oj.local/api/admin/exams/3";

describe("exam paper revision", () => {
  it("includes row identity, order and scores in the displayed paper", async () => {
    const revision = await examPaperRevision(paper);
    expect(revision).toMatch(/^[0-9a-f]{64}$/);
    for (const change of [{ id: 8 }, { problemId: 10 }, { order: 2 }, { score: 80 }]) {
      expect(await examPaperRevision([{ ...paper[0], ...change }])).not.toBe(revision);
    }
  });

  it.each(["list", "editor"])("blocks same-count replacements from the %s before snapshotting", async (source) => {
    const paperRevision = await examPaperRevision(paper);
    const ctx = { params: Promise.resolve({ id: "3" }) };
    const core = { title: "定向练习", durationMin: 60, examType: "programming" };
    const problems = [{ ...paper[0], id: 8, problemId: 10, problem: { problemType: "programming", archivedAt: null } }];
    db.exam.findFirst.mockResolvedValue({ ...core, id: 3, status: "draft", problems, audience: null });
    db.examProblem.findMany.mockResolvedValue(problems);
    db.$transaction.mockImplementation(async (task) => task(db));
    const response = source === "list"
      ? await POST(new NextRequest(`${url}/publish?problemCount=1&paperRevision=${paperRevision}`, { method: "POST" }), ctx)
      : await PUT(new NextRequest(url, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...core, status: "published", problemCount: 1, paperRevision }),
        }), ctx);
    expect(response.status).toBe(409);
    expect(db.exam.updateMany).not.toHaveBeenCalled();
    expect(db.examProblem.update).not.toHaveBeenCalled();
  });
});
