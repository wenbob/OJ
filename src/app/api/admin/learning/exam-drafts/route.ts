import { createHmac, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  EXAM_AUDIENCE_LIMIT,
  ExamAudienceError,
  requireDistinctIds,
} from "@/lib/examAudience";
import type { LearningExamPreview } from "@/lib/learningExamPreview";
import { parseSource, PracticeError, resolveObjectiveSources, validId } from "@/lib/objectivePracticeSource";
import {
  getObjectiveTotalScore,
  isProblemType,
  parseObjectiveItems,
  validateObjectiveItems,
} from "@/lib/objectiveProblem";
import { prisma } from "@/lib/prisma";
import { PayloadTooLargeError, REQUEST_LIMITS, readJsonWithLimit } from "@/lib/requestLimits";
import { requireStaffApiUser } from "@/lib/staffAccess";

const previewSecret = process.env.SESSION_SECRET || randomBytes(32);
const privateHeaders = { "Cache-Control": "private, no-store" };

function selectedSources(value: unknown, problemIds: number[]) {
  if (!Array.isArray(value) || !value.length) throw new ExamAudienceError("请选择客观小题");
  const unique = new Set<string>();
  const groups = new Set<number>();
  const items = value.map((item: unknown) => {
    if (!item || typeof item !== "object") throw new ExamAudienceError("小题来源无效");
    const { problemId, caseIndex, submissionId, practiceId, position } = item as Record<string, unknown>;
    if (!validId(problemId)) throw new ExamAudienceError("小题所属题组无效");
    const ref = parseSource({
      problemId, caseIndex, submissionId: submissionId ?? 0,
      practiceId: practiceId === 0 ? undefined : practiceId ?? undefined,
      position: position === 0 ? undefined : position ?? undefined,
    });
    const key = problemId + "-" + ref.caseIndex;
    if (unique.has(key)) throw new ExamAudienceError("同一道小题不能重复选择");
    unique.add(key);
    groups.add(problemId);
    return { ...ref, problemId };
  });
  if (groups.size !== problemIds.length || [...groups].some((id, i) => id !== problemIds[i])) {
    throw new ExamAudienceError("小题所属题组或顺序与考试范围不一致，请重新选题");
  }
  return items;
}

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

  try {
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ExamAudienceError("请求格式不合法");
    const input = body as Record<string, unknown>;
    const { durationMin, examType, action } = input;
    if (action !== undefined && action !== "preview" && action !== "create") {
      throw new ExamAudienceError("考试操作无效");
    }
    // 旧客户端仅发送整题 ID。携带新协议字段时不能绕过预览确认。
    if (action === undefined && ("selectedItems" in input || "revision" in input)) {
      throw new ExamAudienceError("请先预览考试范围");
    }
    if (action === "create" && (typeof input.revision !== "string" || !/^[0-9a-f]{64}$/.test(input.revision))) {
      throw new ExamAudienceError("请重新预览考试范围", 409);
    }
    const title = typeof input.title === "string" ? input.title.trim() : "";
    if (!title) throw new ExamAudienceError("考试名称不能为空");
    if (typeof durationMin !== "number" || !Number.isSafeInteger(durationMin) ||
        durationMin <= 0 || durationMin > 2147483647) {
      throw new ExamAudienceError("考试时长必须是正整数");
    }
    if (!isProblemType(examType)) throw new ExamAudienceError("考试类型不合法");
    const problemIds = requireDistinctIds(input.problemIds, "道同类型题目", 100);
    const studentIds = requireDistinctIds(input.studentIds, "名学生", EXAM_AUDIENCE_LIMIT);
    if (examType === "programming" && input.selectedItems !== undefined &&
        (!Array.isArray(input.selectedItems) || input.selectedItems.length)) {
      throw new ExamAudienceError("编程考试不能包含客观小题");
    }
    const selectedItems = action && examType === "objective" ? selectedSources(input.selectedItems, problemIds) : [];
    const changedStatus = action === "create" ? 409 : 400;
    const result = await prisma.$transaction(async (tx) => {
      const operator = await tx.user.findFirst({
        where: { id: auth.user.id, role: auth.user.role },
        select: { id: true, role: true },
      });
      if (!operator) throw new ExamAudienceError("账号权限已变化，请重新登录", 403);
      const recipients = await tx.user.findMany({
        where: { id: { in: studentIds }, role: "student" },
        select: { id: true, username: true },
      });
      const byId = new Map(recipients.map((row) => [row.id, row]));
      const students = studentIds.map((id) => {
        const student = byId.get(id);
        if (!student) throw new ExamAudienceError("名单中有无效学生，请重新选择", changedStatus);
        return student;
      });
      const rows = await tx.problem.findMany({
        where: { id: { in: problemIds }, archivedAt: null, problemType: examType },
        select: { id: true, title: true, updatedAt: true, objectiveItems: true, _count: { select: { testCases: true } } },
      });
      const available = new Map(rows.map((row) => [row.id, row]));
      // 签名绑定教师、学生名单、小题顺序和整组内容。编程题及测试点的更新由题库事务同步更新 updatedAt。
      const signature = createHmac("sha256", previewSecret).update(JSON.stringify([
        "learning-exam-v1", operator.id, operator.role, title, durationMin, examType, students, selectedItems,
      ]));
      const problems = problemIds.map((problemId) => {
        const row = available.get(problemId);
        if (!row) throw new ExamAudienceError("题目已下架、不存在或与考试类型不一致，请重新选择", changedStatus);
        signature.update(JSON.stringify(row));
        let score = 100;
        let itemCount = 1;
        if (examType === "objective") {
          const items = parseObjectiveItems(row.objectiveItems);
          const [error] = validateObjectiveItems(items);
          if (error) throw new ExamAudienceError(`《${row.title}》配置无效：${error}`, changedStatus);
          score = getObjectiveTotalScore(items);
          itemCount = items.length;
          if (!validId(score)) throw new ExamAudienceError(`《${row.title}》分值超出范围`, changedStatus);
        } else if (!row._count.testCases) {
          throw new ExamAudienceError(`《${row.title}》尚未配置测试点`, changedStatus);
        }
        return { problemId, title: row.title, itemCount, score };
      });
      const sizes = new Map(problems.map((p) => [p.problemId, p.itemCount]));
      if (selectedItems.some((ref) => ref.caseIndex > (sizes.get(ref.problemId) ?? 0))) {
        throw new ExamAudienceError("所选小题已超出题组范围，请重新选题", changedStatus);
      }
      for (let i = 0; i < selectedItems.length; i += 100) {
        const items = selectedItems.slice(i, i + 100);
        if (items.some((ref) => ref.submissionId || ref.practiceId)) {
          await resolveObjectiveSources(tx, { studentId: studentIds[0], items }, i);
        }
      }
      const revision = signature.digest("hex");
      if (action === "preview") {
        const preview: LearningExamPreview = {
          revision, problems, students,
          totalItems: problems.reduce((n, p) => n + p.itemCount, 0),
          totalScore: problems.reduce((n, p) => n + p.score, 0),
        };
        return { preview };
      }
      if (action === "create" && input.revision !== revision) {
        throw new ExamAudienceError("考试范围、题目或接收人发生变化，请重新预览", 409);
      }
      return tx.exam.create({
        data: {
          title,
          durationMin,
          examType,
          status: "draft",
          createdById: auth.user.id,
          aiEnabled: false,
          problems: { create: problems.map(({ problemId, score }, index) => ({ problemId, score, order: index + 1 })) },
          audience: {
            create: {
              restricted: true,
              members: { create: studentIds.map((studentId) => ({ studentId })) },
            },
          },
        },
        select: { id: true },
      });
    }, { timeout: 10000 });
    return NextResponse.json(result, { status: action === "preview" ? 200 : 201, headers: privateHeaders });
  } catch (error) {
    if (error instanceof ExamAudienceError || error instanceof PracticeError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: privateHeaders });
    }
    return NextResponse.json({ error: "创建考试草稿失败，请稍后重试" }, { status: 500 });
  }
}
