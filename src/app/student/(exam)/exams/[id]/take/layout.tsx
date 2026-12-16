import { ExamAnswerSession } from "@/components/ExamAnswerSession";
import { prisma } from "@/lib/prisma";
import { studentExamAccess } from "@/lib/examAudience";
import { requirePageUser } from "@/lib/auth";

export default async function TakeLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const user = await requirePageUser("student");
  const { id } = await params;
  const examId = Number(id);
  if (!Number.isSafeInteger(examId)) return children;
  const record = await prisma.examRecord.findUnique({
    where: { examId_userId: { userId: user.id, examId }, exam: studentExamAccess(user.id) },
    select: { id: true, _count: { select: { resumeAudits: true } } },
  });
  if (!record) return children;
  const attempt = record.id + ":" + record._count.resumeAudits;
  return <ExamAnswerSession key={attempt} examId={examId} attempt={attempt}>{children}</ExamAnswerSession>;
}
