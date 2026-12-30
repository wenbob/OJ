import Link from "next/link";
import { Code2 } from "lucide-react";
import { CurrentUser, roleHome } from "@/lib/auth";
import { LogoutButton } from "@/components/LogoutButton";
import { RankEmblem } from "@/components/RankEmblem";
import { StaffFrame } from "@/components/StaffFrame";
import { ShellNav } from "@/components/ShellNav";
import { SessionPresenceGuard } from "@/components/SessionPresenceGuard";
import { AnnouncementNotifier } from "@/components/AnnouncementNotifier";
import { getStudentRankingSummaryForUser } from "@/lib/ranking";
import { getPublicSettings } from "@/lib/settings";

type NavItem = {
  group?: string;
  href: string;
  label: string;
};

export async function AppShell({
  user,
  title,
  nav,
  locked = false,
  children,
}: {
  user: CurrentUser;
  title: string;
  nav: NavItem[];
  locked?: boolean;
  children: React.ReactNode;
}) {
  const [publicSettings, currentRanking] = await Promise.all([
    getPublicSettings(),
    user.role === "student" && !locked
      ? getStudentRankingSummaryForUser(user.id)
      : Promise.resolve(null),
  ]);
  const { siteName } = publicSettings;
  if (user.role !== "student" && !locked) {
    const preference = `oj:staff-sidebar:v1:${user.id}:${user.role}`;
    return (
      <StaffFrame
        key={preference}
        preference={preference}
        items={nav}
        brand={
          <Link className="group flex min-w-0 items-center gap-3" href={roleHome(user.role)}
            aria-label={`${siteName} ${title}首页`}>
            <BrandIdentity siteName={siteName} title={title} />
          </Link>
        }
        account={
          <>
            <span className="identity-chip shell-user-name truncate px-3 py-2 text-sm font-semibold text-ink-800" title={user.username}>
              {user.username}<span className="hidden sm:inline"> · {user.role === "admin" ? "管理员" : "老师"}</span>
            </span>
            <LogoutButton />
          </>
        }
      >
        {children}
        {user.role === "teacher" ? <AnnouncementNotifier key={user.id} /> : null}
      </StaffFrame>
    );
  }
  const shellNav = [...nav];
  for (const item of [
    { href: "/student/assignments", label: "专项练习" },
    { href: "/student/review", label: "错题本" },
    { href: "/student/leaderboard", label: "天梯榜" },
    { href: "/student/rewards", label: "我的奖励" },
    { href: "/student/feedback", label: "问题反馈" },
    { href: "/student/announcements", label: "公告" },
  ]) {
    if (shellNav.some((existing) => existing.href === item.href)) continue;
    const records = shellNav.findIndex(entry => entry.href === "/student/submissions");
    if (records >= 0 && ["/student/review", "/student/assignments"].includes(item.href)) {
      shellNav.splice(records, 0, item);
    } else {
      shellNav.push(item);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-app-shell-root data-student-shell={!locked || undefined}>
      {user.role === "student" ? <SessionPresenceGuard /> : null}
      <header className="arena-shell-header" data-app-shell-header>
        <div className="shell-header-top mx-auto max-w-7xl px-4 py-4 md:px-6">
          {locked ? (
            <div
              className="flex items-center gap-3"
              aria-label={`${siteName} ${title}`}
            >
              <BrandIdentity siteName={siteName} title={title} />
            </div>
          ) : (
            <Link
              aria-label={`${siteName} ${title}首页`}
              className="group flex min-w-0 items-center gap-3"
              href={roleHome(user.role)}
            >
              <BrandIdentity siteName={siteName} title={title} />
            </Link>
          )}

          <div className="shell-account flex items-center gap-2">
            {locked ? (
              <span className="border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-black text-amber-900">
                考试进行中
              </span>
            ) : null}
            {currentRanking ? (
              <span className="identity-chip flex items-center gap-3 px-3 py-2">
                <RankEmblem
                  className="rank-emblem-sm"
                  eager
                  tierTitle={currentRanking.tierTitle}
                />
                <span className="min-w-0">
                  <span className="shell-user-name block truncate text-sm font-semibold text-ink-950" title={`${user.username} · ${currentRanking.displayTitle}`}>
                    {user.username}{currentRanking.displayTitle !== currentRanking.tierTitle && ` · ${currentRanking.displayTitle}`}
                  </span>
                  <span className="data-number block text-xs font-medium text-steel">
                    {currentRanking.tierTitle} · {currentRanking.points} 分
                  </span>
                </span>
              </span>
            ) : (
              <span className="identity-chip shell-user-name truncate px-3 py-2 text-sm font-semibold text-ink-800" title={user.username}>
                {user.username} ·{" "}
                {user.role === "admin"
                  ? "管理员"
                  : user.role === "teacher"
                    ? "老师"
                    : "学生"}
              </span>
            )}
            {!locked ? <LogoutButton /> : null}
          </div>
        </div>
        {!locked ? <ShellNav items={shellNav} /> : null}
      </header>
      <main className="app-stage mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-6 md:py-9">
        {children}
      </main>
      {!locked && user.role !== "admin" ? <AnnouncementNotifier key={user.id} /> : null}
    </div>
  );
}

function BrandIdentity({ siteName, title }: { siteName: string; title: string }) {
  return (
    <>
      <span className="arena-brand-mark">
        <Code2 size={20} />
      </span>
      <span className="min-w-0">
        <span className="shell-site-name block truncate text-xs font-semibold tracking-[0.12em] text-clay" title={siteName}>
          {siteName}
        </span>
        <span className="block whitespace-nowrap text-lg font-bold tracking-tight text-ink-950">
          {title}
        </span>
      </span>
    </>
  );
}
