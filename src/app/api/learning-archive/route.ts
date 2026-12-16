import { accessibleAttempt } from "@/lib/archiveAudience";
import { NextRequest, NextResponse } from "next/server";
import { announcementExamBlocked } from "@/lib/announcements";
import { requireApiUser } from "@/lib/auth";
import { staffPageMismatch } from "@/lib/staffAccess";
import { reasonOptions } from "@/lib/archiveShared";
import {
  ArchiveError,
  commonGroups,
  diagnose,
  historyFor,
  pageNumber,
  positiveId,
  readArchive,
} from "@/lib/learningArchive";
import { compareCode, trainingChoices } from "@/lib/learningTraining";
import { prisma } from "@/lib/prisma";
import { PayloadTooLargeError, REQUEST_LIMITS, readJsonWithLimit } from "@/lib/requestLimits";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
function failure(error: unknown) {
  if (error instanceof ArchiveError) return json({ error: error.message }, 400);
  if (error instanceof PayloadTooLargeError) return json({ error: "提交内容过长" }, 413);
  return json({ error: "暂时无法处理学情数据，请稍后重试" }, 500);
}
const missing = () => json({ error: "未找到此档案" }, 404);
async function access(request: NextRequest) {
  const auth = await requireApiUser(request, ["teacher", "admin", "student"]);
  if (auth.response) return { response: auth.response };
  const mismatch = staffPageMismatch(request, auth.user);
  if (mismatch) return { response: mismatch };
  const staff = auth.user.role !== "student";
  const q = new URLSearchParams(request.nextUrl.search);
  const studentId = Number(q.get("studentId"));
  if (staff && request.method === "GET" && q.get("action") === "groups")
    return { response: json(await commonGroups(q)) };
  if (!positiveId(studentId) || (!staff && auth.user.id !== studentId)) return { response: missing() };
  if (!staff) {
    q.delete("reason");
    if (await announcementExamBlocked(studentId)) {
      return { response: json({ error: "考试结束后才能查看或记录学习档案" }, 403) };
    }
  } else if (
    !(await prisma.user.findFirst({ where: { id: studentId, role: "student" }, select: { id: true } }))
  ) {
    return { response: missing() };
  }
  return { staff, studentId, viewer: auth.user.id, q };
}
export async function GET(request: NextRequest) {
  try {
    const auth = await access(request);
    if (auth.response) return auth.response;
    const { staff, q, studentId, viewer } = auth;
    const problemId = Number(q.get("problemId"));
    switch (q.get("action")) {
      case "archive":
        return json(await readArchive(studentId, q));
      case "diagnose":
        return json(await diagnose(studentId, q));
      case "history":
        if (!positiveId(problemId)) return missing();
        return json(
          await historyFor(studentId, problemId, q.get("anchor") ?? "", pageNumber(q), staff, prisma, viewer),
        );
      case "compare":
        return json(await compareCode(studentId, problemId, Number(q.get("left")), Number(q.get("right"))));
      case "individual": {
        if (!staff) return missing();
        q.delete("problems");
        const { suggested } = await trainingChoices(studentId, q);
        return json({ suggested });
      }
      case "choices":
        return staff ? json(await trainingChoices(studentId, q)) : missing();
      case "recipients": {
        if (!staff) return missing();
        const ids = (q.get("ids") ?? "")
          .split(",")
          .map(Number)
          .filter((id) => positiveId(id) && id !== studentId)
          .slice(0, 99);
        return json(
          await prisma.user.findMany({
            where: { id: { in: ids }, role: "student" },
            select: { id: true, username: true },
          }),
        );
      }
      default:
        return missing();
    }
  } catch (err) {
    return failure(err);
  }
}
export async function POST(request: NextRequest) {
  try {
    const auth = await access(request);
    if (auth.response) return auth.response;
    const { staff, studentId, viewer } = auth;
    const body = await readJsonWithLimit(request, REQUEST_LIMITS.smallJsonBytes).catch((error) => {
      if (error instanceof PayloadTooLargeError) throw error;
      throw new ArchiveError("请检查提交内容");
    });
    if (!body || typeof body !== "object") return missing();
    const { submissionId, item, reason, note } = body as Record<string, unknown>;
    if (
      !positiveId(submissionId) ||
      !(item === 0 || positiveId(item)) ||
      typeof reason !== "string" ||
      !reasonOptions.includes(reason) ||
      typeof note !== "string" ||
      note.length > 600
    )
      throw new ArchiveError("请选择错因，说明最多 600 字");
    const kind = staff ? "diagnosis" : "reflection";
    const written = await prisma.$executeRaw`INSERT INTO LearningObservation
      (studentId,authorId,submissionId,itemNumber,kind,reason,note,updatedAt)
      SELECT s.userId,${viewer},s.id,${item},${kind},${reason},${note.trim()},${Date.now()}
      FROM Submission s JOIN User u ON u.id=s.userId AND u.role='student'
      WHERE ${accessibleAttempt} AND s.id=${submissionId} AND s.userId=${studentId}
      AND ((lower(s.language)<>'objective' AND ${item}=0 AND s.status<>'Accepted') OR
        (lower(s.language)='objective' AND ${item}>0 AND EXISTS (
          SELECT 1 FROM SubmissionCaseResult c WHERE c.submissionId=s.id AND c.caseIndex=${item} AND c.status<>'Accepted')))
      ON CONFLICT(submissionId,itemNumber,authorId,kind) DO UPDATE SET
      reason=excluded.reason,note=excluded.note,updatedAt=excluded.updatedAt`;
    if (!written) return missing();
    return json({ saved: true });
  } catch (err) {
    return failure(err);
  }
}
