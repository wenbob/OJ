import { NextRequest, NextResponse } from "next/server";
import { getLearningTracking } from "@/lib/learningTracking";
import { requireStaffApiUser } from "@/lib/staffAccess";

const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: NextRequest) {
  const auth = await requireStaffApiUser(request);
  if (auth.response) return auth.response;
  const q = request.nextUrl.searchParams;
  const studentId = Number(q.get("studentId"));
  const page = Number(q.get("page") ?? 1);
  const kind = q.get("kind") ?? "all";
  if (!Number.isInteger(studentId) || studentId < 1 || studentId > 2147483647 ||
      !Number.isInteger(page) || page < 1 || page > 1000000 ||
      (kind !== "all" && kind !== "assignment" && kind !== "exam")) {
    return json({ error: "请选择正确的学生、记录类型和页码" }, 400);
  }
  try {
    const result = await getLearningTracking(studentId, auth.user, kind, page);
    return result ? json(result) : json({ error: "学生不存在" }, 404);
  } catch {
    return json({ error: "暂时无法读取训练记录，请稍后重试" }, 500);
  }
}
