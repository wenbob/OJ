// Shared server page for administrator and teacher shells.
import { InitialContent } from "@/components/InitialContent";
import { PageHeading } from "@/components/PageHeading";
import { AcademyIllustration } from "@/components/AcademyIllustration";
import { NavigationLink } from "@/components/NavigationLink";
import "./staffHome.css";
import {
  Activity,
  ArrowRight,
  FileText,
  GraduationCap,
  History,
  Megaphone,
  PenLine,
  Settings,
  Trophy,
  Users,
  BrainCircuit,
  ClipboardList,
  type LucideIcon,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getAdminDisplaySettings } from "@/lib/settings";
import {
  getExamAccessWhere,
  getStaffSubmissionWhere,
  getStaffBasePath,
  requireStaffPageUser,
  type StaffRole,
} from "@/lib/staffAccess";

export function StaffHomePage(props: { role: StaffRole }) {
  return <InitialContent kind="home"><HomeContent {...props} /></InitialContent>;
}

async function HomeContent({ role }: { role: StaffRole }) {
  const user = await requireStaffPageUser(role);
  const basePath = getStaffBasePath(role);
  const studentCountPromise = prisma.user.count({ where: { role: "student" } });
  const [
    problemCount,
    examCount,
    userCount,
    studentCount,
    dailySubmissionCount,
    examSubmissionCount,
    settings,
  ] = await Promise.all([
    prisma.problem.count({ where: { archivedAt: null } }),
    prisma.exam.count({ where: getExamAccessWhere(user) }),
    role === "teacher" ? studentCountPromise : prisma.user.count(),
    studentCountPromise,
    prisma.submission.count({
      where: {
        AND: [
          { submissionType: "practice" },
          getStaffSubmissionWhere(user),
        ],
      },
    }),
    prisma.submission.count({
      where: {
        AND: [
          { submissionType: "exam" },
          getStaffSubmissionWhere(user),
        ],
      },
    }),
    getAdminDisplaySettings(),
  ]);

  return (
    <div className="staff-home">
      <div className="home-title">
        <PageHeading kind="home">{role === "admin" ? "管理工作台" : "教学工作台"}</PageHeading>
        {role === "admin" && (
          <NavigationLink className="btn btn-secondary" href="/admin/settings">
            <Settings aria-hidden size={16} />系统设置
          </NavigationLink>
        )}
      </div>
      {settings.adminNotice && <section aria-label="首页公告" className="academy-notice">
        <Megaphone aria-hidden className="flex-none text-clay" size={17} />
        <span>{settings.adminNotice}</span>
      </section>}

      <section className="staff-overview" data-role={role} aria-label="教学概览">
        <div className="overview-caption">
          <AcademyIllustration kind="assignment" eager />
          <div>
            <PageHeading as="h2" size="section">教学概览</PageHeading>
            <p>{role === "admin" ? "全站题库、考试与账号" : "题库、我的考试与学生"}</p>
          </div>
        </div>
        <dl>
          <OverviewStat label="题库题目" value={problemCount} />
          <OverviewStat label={role === "admin" ? "模拟考试" : "我的考试"} value={examCount} />
          <OverviewStat label={role === "admin" ? "系统用户" : "学生账号"} value={userCount} />
          {role === "admin" && <OverviewStat label="天梯学生" value={studentCount} />}
        </dl>
      </section>

      <section className="staff-links" data-role={role}>
        <PageHeading as="h2" size="section">教学与练习</PageHeading>
        <div className="staff-cards">
          {role === "admin" && (
            <StaffEntry href="/admin/problems" icon={FileText} label="题目管理" text="维护题目、调整顺序和批量导入" />
          )}
          <StaffEntry href={`${basePath}/learning`} icon={Activity} label="查看学情" text="找出卡题学生，查看练习建议" />
          <StaffEntry href={`${basePath}/assignments`} icon={ClipboardList} label="布置作业" text="选择学生，安排专项练习" />
          <StaffEntry href={`${basePath}/exams`} icon={GraduationCap} label={role === "admin" ? "模拟考试管理" : "我的考试"} text="组卷、发布考试和查看成绩" />
          <StaffEntry href={`${basePath}/practice`} icon={PenLine} label="题目练习" text="查看题面、试运行和提交代码" />
          <StaffEntry href={`${basePath}/ai-usage`} icon={BrainCircuit} label="AI 使用与对话" text="查看提问记录和模型用量" />
          <StaffEntry href={`${basePath}/users`} icon={Users}
            label={role === "admin" ? "用户与头衔管理" : "学生管理"}
            text={role === "admin" ? "管理账号、角色和学生头衔" : "新增学生、调整 AI 权限和重置密码"} />
          <StaffEntry href={`${basePath}/leaderboard`} icon={Trophy} label={role === "admin" ? "天梯管理台" : "天梯榜"} text="查看段位、积分和排名" />
        </div>
      </section>

      <section className="staff-links">
        <PageHeading as="h2" size="section">提交记录</PageHeading>
        <div className="staff-history">
          <StaffEntry href={`${basePath}/submissions`} icon={History} label="日常提交" count={dailySubmissionCount} />
          <StaffEntry href={`${basePath}/exam-submissions`} icon={GraduationCap} label="考试提交" count={examSubmissionCount} />
        </div>
      </section>
    </div>
  );
}

export default function AdminHomePage() {
  return <StaffHomePage role="admin" />;
}

function OverviewStat({ label, value }: { label: string; value: number }) {
  return <div><dt>{label}</dt><dd className="data-number">{value.toLocaleString("zh-CN")}</dd></div>;
}

function StaffEntry({ href, icon: Icon, label, text, count }: {
  href: string;
  icon: LucideIcon;
  label: string;
  text?: string;
  count?: number;
}) {
  return (
    <NavigationLink href={href} className="surface staff-entry" contentAs="div" contentClassName="staff-entry-content"
      pendingLabel={`正在打开${label}`}>
      <span aria-hidden className="academy-staff-entry-icon"><Icon size={21} /></span>
      <div className="staff-entry-copy">
        <h3>{label}</h3>
        {text && <p>{text}</p>}
      </div>
      {count !== undefined && <strong className="data-number">{count.toLocaleString("zh-CN")}</strong>}
      <ArrowRight aria-hidden className="staff-entry-arrow" size={17} />
    </NavigationLink>
  );
}
