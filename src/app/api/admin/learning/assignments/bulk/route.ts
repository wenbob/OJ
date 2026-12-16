import { NextRequest, NextResponse } from "next/server";
import {
  BulkLearningAssignmentConflictError,
  BulkLearningAssignmentInvalidProblemError,
  createBulkLearningAssignments,
  previewBulkAssignments,
  validateBulkLearningAssignmentDraft,
} from "@/lib/learningAssignments";
import { prisma } from "@/lib/prisma";
import {
  PayloadTooLargeError,
  REQUEST_LIMITS,
  readJsonWithLimit,
} from "@/lib/requestLimits";
import { requireStaffApiUser } from "@/lib/staffAccess";

export async function POST(request: NextRequest) {
  const auth = await requireStaffApiUser(request);
  if (auth.response) return auth.response;

  let body: unknown;
  try {
    body = await readJsonWithLimit(request, REQUEST_LIMITS.smallJsonBytes);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: error.message }, { status: 413 });
    }
    return NextResponse.json({ error: "请求格式不合法" }, { status: 400 });
  }

  const validation = validateBulkLearningAssignmentDraft(body);
  if (!validation.data) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  try {
    const { action, revision } = body as Record<string, unknown>;
    if (action === "preview") {
      const result = await prisma.$transaction((tx) => previewBulkAssignments(tx, validation.data, auth.user.id));
      return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
    }
    // The existing assignment editor sends neither field. A partial confirmation
    // must never fall through to its direct publication path.
    const legacy = action === undefined && revision === undefined;
    if (!legacy && (action !== "publish" || typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision))) {
      return NextResponse.json({ error: "请重新预览题单" }, { status: 400 });
    }
    const assignments = await prisma.$transaction(
      (tx) =>
        createBulkLearningAssignments({
          createdById: auth.user.id,
          db: tx,
          draft: validation.data,
          ...(typeof revision === "string" ? { revision } : {}),
        }),
      { maxWait: 5_000, timeout: 30_000 },
    );
    return NextResponse.json(
      { assignments, createdCount: assignments.length },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof BulkLearningAssignmentConflictError) {
      return NextResponse.json(
        { error: error.message, conflicts: error.conflicts },
        { status: 409 },
      );
    }
    if (error instanceof BulkLearningAssignmentInvalidProblemError) {
      return NextResponse.json(
        { error: error.message, invalidProblems: error.invalidProblems },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "课后练习发布失败" },
      { status: 400 },
    );
  }
}
