import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { withExamSubmissionActivity } from "@/lib/examLifecycle";
import { examAnswerErrorResponse, readExamAnswers, saveObjectiveExamAnswers } from "@/lib/objectiveExamAnswers";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiUser(request, "student");
  if (auth.response) return auth.response;
  const examId = Number((await context.params).id);
  if (!Number.isSafeInteger(examId) || examId <= 0) {
    return NextResponse.json({ error: "考试 ID 不合法" }, { status: 400 });
  }
  try {
    const { answers, attempt } = await readExamAnswers(request);
    const receivedAt = new Date();
    await withExamSubmissionActivity(examId, () =>
      saveObjectiveExamAnswers(examId, auth.user.id, answers, receivedAt, attempt),
    );
    return NextResponse.json({ saved: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return examAnswerErrorResponse(error);
  }
}
