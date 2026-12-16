import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "./auth";
import { requireStaffApiUser } from "./staffAccess";
import { PayloadTooLargeError, REQUEST_LIMITS, readJsonWithLimit } from "./requestLimits";
import { PracticeError } from "./objectivePracticeSource";
import { gradePractice, practiceDetail, practiceList, practiceReport, previewOrPublishPractice } from "./objectivePractice";

async function readBody(request: NextRequest, maxBytes: number = REQUEST_LIMITS.smallJsonBytes): Promise<Record<string, unknown>> {
  try {
    const value = await readJsonWithLimit(request, maxBytes);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch (error) {
    if (error instanceof PayloadTooLargeError) throw new PracticeError(error.message, 413);
    throw new PracticeError("请求格式不正确");
  }
}

function privateResponse(response: NextResponse) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function objectivePracticeApi(request: NextRequest, audience: "staff" | "student", id?: number) {
  try {
    const params = request.nextUrl.searchParams;
    const page = Number(params.get("page") ?? 1);
    if (audience === "staff") {
      const auth = await requireStaffApiUser(request);
      if (auth.response) return privateResponse(auth.response);
      const result = request.method === "POST"
        ? await previewOrPublishPractice(auth.user, await readBody(request, 192 * 1024))
        : params.has("id")
          ? await practiceReport(auth.user, Number(params.get("id")))
          : await practiceList(Number(params.get("studentId")), page, auth.user);
      return privateResponse(NextResponse.json(result));
    }
    const auth = await requireApiUser(request, "student");
    if (auth.response) return privateResponse(auth.response);
    const result = id === undefined
      ? await practiceList(auth.user.id, page)
      : request.method === "POST"
        ? await gradePractice(auth.user.id, id, await readBody(request))
        : await practiceDetail(auth.user.id, id);
    return privateResponse(NextResponse.json(result));
  } catch (error) {
    const failure = error instanceof PracticeError ? error : new PracticeError("客观题任务暂时不可用，请重试", 503);
    if (failure.status === 503) console.error("[OBJECTIVE_PRACTICE_FAILED]", { audience, id, method: request.method });
    return privateResponse(NextResponse.json({ error: failure.message }, { status: failure.status }));
  }
}
