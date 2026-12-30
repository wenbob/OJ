import { PageHeading } from "@/components/PageHeading";
import { redirect } from "next/navigation";
import { getCurrentUser, roleHome } from "@/lib/auth";
import { getPublicSettings } from "@/lib/settings";
import { LoginForm } from "./login-form";
import { BookOpenCheck, Code2, ShieldCheck, Trophy } from "lucide-react";
import { AcademyIllustration } from "@/components/AcademyIllustration";
import "./login.css";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>;
}) {
  const query = await searchParams;
  const reason = Array.isArray(query.reason) ? query.reason[0] : query.reason;
  const [user, settings] = await Promise.all([
    getCurrentUser(),
    getPublicSettings(),
  ]);
  if (user) redirect(roleHome(user.role));

  return (
    <main className="login-page">
      <section className="login-shell">
        <div className="login-brand">
          <div className="login-name"><span className="arena-brand-mark"><Code2 size={22} aria-hidden /></span>{settings.siteName}</div>
          <PageHeading size="hero">{settings.siteSubtitle}</PageHeading>
          <div className="login-illustration">
            <AcademyIllustration kind="practice" eager />
          </div>
          <div className="login-features">
            <LoginFeature icon={<BookOpenCheck size={17} />} label="日常训练" />
            <LoginFeature icon={<Trophy size={17} />} label="段位天梯" />
            <LoginFeature icon={<ShieldCheck size={17} />} label="考试挑战" />
          </div>
        </div>
        <div className="login-box">
          <PageHeading as="h2" size="page">登录竞技学院</PageHeading>
          <p className="mt-2 text-sm text-ink-600">请输入你的用户名和密码</p>
          <LoginForm reason={reason} />
        </div>
      </section>
    </main>
  );
}

function LoginFeature({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2 text-sm font-semibold">
      <span className="text-[#d6a44a]">{icon}</span>
      {label}
    </div>
  );
}
