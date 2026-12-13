import { requirePageUser } from "@/lib/auth";
import { LearningWorkspace } from "@/components/LearningWorkspace";

export default async function StudentLearningArchivePage() {
  const student = await requirePageUser("student");
  return (
    <LearningWorkspace
      key={student.id}
      studentId={student.id}
      username={student.username}
      basePath="/student"
    />
  );
}
