import type { Prisma } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import {
  requireApiUser,
  requirePageUser,
  type CurrentUser,
  type Role,
} from "@/lib/auth";

export type StaffRole = Extract<Role, "admin" | "teacher">;
export type StaffUser = CurrentUser & { role: StaffRole };

export function isStaffRole(role: Role): role is StaffRole {
  return role === "admin" || role === "teacher";
}

export function getStaffBasePath(role: StaffRole) {
  return role === "admin" ? "/admin" : "/teacher";
}

export function getStaffTitle(role: StaffRole) {
  return role === "admin" ? "管理员端" : "老师端";
}

export function getStaffNav(role: StaffRole) {
  const base = getStaffBasePath(role);
  const admin = role === "admin";
  const items: { group: string; href: string; label: string }[] = [];
  const add = (group: string, path: string, label: string) =>
    items.push({ group, href: base + path, label });

  add("工作台", "", admin ? "后台首页" : "老师首页");
  add("教学管理", "/learning", "学情看板");
  add("教学管理", "/assignments", "作业发布");
  add("教学管理", "/exams", admin ? "模拟考试" : "我的考试");
  add("教学管理", "/users", admin ? "用户管理" : "学生管理");
  add("题库中心", "/practice", "题目练习");
  if (admin) {
    add("题库中心", "/problems", "题目管理");
    add("题库中心", "/problem-labels", "级别与知识点");
  }
  add("数据中心", "/submissions", "日常提交");
  add("数据中心", "/exam-submissions", "考试提交");
  add("数据中心", "/ai-usage", "AI 使用");
  add("数据中心", "/leaderboard", "天梯榜");
  add("系统管理", "/feedback", "问题反馈");
  add("系统管理", "/announcements", admin ? "公告管理" : "公告");
  if (admin) add("系统管理", "/settings", "系统设置");
  return items;
}

// Cookies are shared across tabs. The page identity can only narrow access.
export function staffPageMismatch(request: NextRequest, user: CurrentUser) {
  const expected = request.headers.get("X-OJ-Staff");
  if (expected === null || expected === user.role + "-" + user.id) return null;
  return NextResponse.json({ error: "后台账号已切换，请刷新页面后重新核对题单。" },
    { status: 409, headers: { "Cache-Control": "private, no-store" } });
}

export async function requireStaffApiUser(request: NextRequest) {
  const auth = await requireApiUser(request, ["admin", "teacher"] as const);
  if (auth.response) return auth;
  const mismatch = staffPageMismatch(request, auth.user);
  if (mismatch) return { user: null, response: mismatch };
  return {
    response: null,
    user: auth.user as StaffUser,
  };
}

export async function requireStaffPageUser(role: StaffRole) {
  return (await requirePageUser(role)) as StaffUser;
}

export function getExamAccessWhere(
  user: StaffUser,
  examId?: number,
): Prisma.ExamWhereInput {
  return {
    ...(examId === undefined ? {} : { id: examId }),
    ...(user.role === "teacher" ? { createdById: user.id } : {}),
  };
}

export function canManageOwnedResource(
  user: StaffUser,
  createdById: number | null,
) {
  return user.role === "admin" || createdById === user.id;
}

export function getStaffSubmissionWhere(
  user: StaffUser,
): Prisma.SubmissionWhereInput {
  if (user.role === "admin") return {};
  return {
    OR: [
      { user: { role: "student" } },
      { userId: user.id, submissionType: "practice" },
    ],
  };
}
