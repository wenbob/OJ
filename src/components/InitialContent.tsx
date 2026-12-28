import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

const labels = {
  home: "首页",
  library: "题库",
  exams: "考试列表",
  submissions: "提交记录",
  leaderboard: "天梯榜",
};

// Only index pages inside an authenticated shell opt in. Never replace the
// current page during a client transition or stream a detail page before its 404 check.
export async function InitialContent({ kind, children }: {
  kind: keyof typeof labels;
  children: ReactNode;
}) {
  if ((await headers()).get("sec-fetch-dest") !== "document") return children;

  return (
    <Suspense fallback={
      <div className="initial-content" role="status" data-view={kind}>
        <span>正在加载{labels[kind]}…</span>
        <div aria-hidden="true">
          <i /><i /><i /><i />
        </div>
      </div>
    }>
      {children}
    </Suspense>
  );
}
