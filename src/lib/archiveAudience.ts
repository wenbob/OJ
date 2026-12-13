import { Prisma } from "@prisma/client";

// SQL counterpart of studentSubmissionAccess, for queries on Submission AS s.
export const accessibleAttempt = Prisma.sql`(s.examId IS NULL
  OR NOT EXISTS (SELECT 1 FROM ExamAudience a WHERE a.examId=s.examId AND a.restricted=1)
  OR EXISTS (SELECT 1 FROM ExamAudienceMember m WHERE m.examId=s.examId AND m.studentId=s.userId))`;
