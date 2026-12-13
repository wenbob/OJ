// Shared server page for administrator and teacher shells.
import { PageHeading } from "@/components/PageHeading";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { normalizeProblemType } from "@/lib/objectiveProblem";
import { audienceDetails } from "@/lib/examAudience";
import { prisma } from "@/lib/prisma";
import { getOrderedProblemCategories } from "@/lib/problemOrdering";
import {
  getExamAccessWhere,
  getStaffBasePath,
  requireStaffPageUser,
  type StaffRole,
} from "@/lib/staffAccess";
import { ExamEditClient } from "../../exam-edit-client";

type PageProps = {
  params: Promise<{ id: string }>;
};

export async function StaffEditExamPage({
  params,
  role,
}: PageProps & { role: StaffRole }) {
  const user = await requireStaffPageUser(role);
  const basePath = getStaffBasePath(role);
  const { id } = await params;
  const examId = Number(id);
  if (!Number.isInteger(examId)) notFound();

  const exam = await prisma.exam.findFirst({
    where: getExamAccessWhere(user, examId),
    include: {
      audience: audienceDetails,
      problems: {
        include: {
          problem: {
            select: {
              id: true,
              title: true,
              difficulty: true,
              category: true,
              problemType: true,
            },
          },
        },
        orderBy: [{ order: "asc" }, { id: "asc" }],
      },
    },
  });

  if (!exam) notFound();
  if (exam.archivedAt) redirect(`${basePath}/exams/${exam.id}/records`);
  const categoryRows = await prisma.problem.groupBy({
    by: ["category"],
    where: { archivedAt: null, problemType: exam.examType },
  });
  const categories = await getOrderedProblemCategories(
    prisma,
    normalizeProblemType(exam.examType),
    categoryRows.map((item) => item.category).filter(Boolean),
  );
  const clientExam = {
    id: exam.id,
    title: exam.title,
    description: exam.description,
    durationMin: exam.durationMin,
    status: exam.status,
    examType: normalizeProblemType(exam.examType),
    aiEnabled: exam.aiEnabled,
    roster: {
      restricted: exam.audience?.restricted ?? false,
      revision: exam.audience?.revision ?? 0,
      students: exam.audience?.members.map((row) => row.student) ?? [],
    },
    problems: exam.problems.map((item) => ({
      ...item,
      problem: {
        ...item.problem,
        problemType: normalizeProblemType(item.problem.problemType),
      },
    })),
  };

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="arena-kicker">
            Edit Exam
          </p>
          <PageHeading kind="exam" className="mt-2">编辑模拟考试</PageHeading>
        </div>
        <Link className="btn btn-secondary" href={`${basePath}/exams`}>
          返回考试管理
        </Link>
      </div>
      <ExamEditClient
        allowMarkdownImport={role === "admin"}
        basePath={basePath}
        categories={categories}
        exam={clientExam}
      />
    </>
  );
}

export default function AdminEditExamPage(props: PageProps) {
  return <StaffEditExamPage {...props} role="admin" />;
}
