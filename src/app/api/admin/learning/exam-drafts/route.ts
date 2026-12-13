import { NextRequest, NextResponse } from "next/server";
import {
  EXAM_AUDIENCE_LIMIT,
  ExamAudienceError,
  requireDistinctIds,
  validateExamStudents,
} from "@/lib/examAudience";
import {
  getObjectiveTotalScore,
  isProblemType,
  parseObjectiveItems,
  validateObjectiveItems,
} from "@/lib/objectiveProblem";
import { prisma } from "@/lib/prisma";
import { PayloadTooLargeError, REQUEST_LIMITS, readJsonWithLimit } from "@/lib/requestLimits";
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

  try {
    const input = (body ?? {}) as Record<string, unknown>;
    const { durationMin, examType } = input;
    const title = typeof input.title === "string" ? input.title.trim() : "";
    if (!title) throw new ExamAudienceError("考试名称不能为空");
    if (typeof durationMin !== "number" || !Number.isSafeInteger(durationMin) ||
        durationMin <= 0 || durationMin > 2147483647) {
      throw new ExamAudienceError("考试时长必须是正整数");
    }
    if (!isProblemType(examType)) throw new ExamAudienceError("考试类型不合法");
    const problemIds = requireDistinctIds(input.problemIds, "道同类型题目", 100);
    const studentIds = requireDistinctIds(input.studentIds, "名学生", EXAM_AUDIENCE_LIMIT);
    const draft = await prisma.$transaction(async (tx) => {
      await validateExamStudents(tx, studentIds);
      const rows = await tx.problem.findMany({
        where: { id: { in: problemIds }, archivedAt: null, problemType: examType },
        select: { id: true, title: true, objectiveItems: true, _count: { select: { testCases: true } } },
      });
      const available = new Map(rows.map((row) => [row.id, row]));
      const problems = problemIds.map((problemId, index) => {
        const row = available.get(problemId);
        if (!row) throw new ExamAudienceError("题目已下架、不存在或与考试类型不一致，请重新选择");
        let score = 100;
        if (examType === "objective") {
          const items = parseObjectiveItems(row.objectiveItems);
          const [error] = validateObjectiveItems(items);
          if (error) throw new ExamAudienceError(`《${row.title}》配置无效：${error}`);
          score = getObjectiveTotalScore(items);
        } else if (!row._count.testCases) {
          throw new ExamAudienceError(`《${row.title}》尚未配置测试点`);
        }
        return { problemId, order: index + 1, score };
      });
      return tx.exam.create({
        data: {
          title,
          durationMin,
          examType,
          status: "draft",
          createdById: auth.user.id,
          aiEnabled: false,
          problems: { create: problems },
          audience: {
            create: {
              restricted: true,
              members: { create: studentIds.map((studentId) => ({ studentId })) },
            },
          },
        },
        select: { id: true },
      });
    });
    return NextResponse.json(draft, { status: 201 });
  } catch (error) {
    if (error instanceof ExamAudienceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "创建考试草稿失败，请稍后重试" }, { status: 500 });
  }
}
