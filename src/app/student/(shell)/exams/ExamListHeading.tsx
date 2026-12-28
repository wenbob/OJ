import { CollectionHeading } from "@/components/CollectionHeading";
import { FilterLink } from "@/components/FilterChip";

export function ExamListHeading({ history = false, total }: { history?: boolean; total: number }) {
  return (
    <section className="surface collection-panel">
      <CollectionHeading kind="exam" title="模拟考试" meta={`共 ${total} 场`} label="模拟考试列表">
        <FilterLink active={!history} href="/student/exams" pendingLabel="正在加载考试">可参加考试</FilterLink>
        <FilterLink active={history} href="/student/exams?view=history" pendingLabel="正在加载历史考试">我的历史考试</FilterLink>
      </CollectionHeading>
      {history && <p className="exam-history-note">考试归档后，仍可查看自己的成绩与提交。</p>}
    </section>
  );
}
