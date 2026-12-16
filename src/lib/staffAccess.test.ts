import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import {
  canManageOwnedResource,
  getExamAccessWhere,
  getStaffBasePath,
  getStaffNav,
  getStaffSubmissionWhere,
  getStaffTitle,
  staffPageMismatch,
  type StaffUser,
} from "./staffAccess";

const admin: StaffUser = {
  id: 1,
  role: "admin",
  username: "admin",
};

const teacher: StaffUser = {
  id: 7,
  role: "teacher",
  username: "teacher",
};

describe("staff access boundaries", () => {
  it("rejects stale staff pages by role and id while allowing clients without a page identity", () => {
    const request = (actor?: string) => new NextRequest("http://localhost/api/admin/learning/assignments", {
      headers: actor ? { "X-OJ-Staff": actor } : {},
    });
    expect(staffPageMismatch(request(), teacher)).toBeNull();
    expect(staffPageMismatch(request("teacher-7"), teacher)).toBeNull();
    expect(staffPageMismatch(request("teacher-1"), teacher)?.status).toBe(409);
    expect(staffPageMismatch(request("teacher-1"), admin)?.status).toBe(409);
    expect(staffPageMismatch(request("admin-1"), admin)).toBeNull();
  });

  it("scopes teacher exams to their creator id while administrators see all exams", () => {
    expect(getExamAccessWhere(teacher)).toEqual({ createdById: 7 });
    expect(getExamAccessWhere(teacher, 18)).toEqual({
      createdById: 7,
      id: 18,
    });
    expect(getExamAccessWhere(admin, 18)).toEqual({ id: 18 });
  });

  it("shows teacher navigation without problem or settings management", () => {
    const teacherNav = getStaffNav("teacher");
    expect(getStaffBasePath("teacher")).toBe("/teacher");
    expect(getStaffTitle("teacher")).toBe("老师端");
    expect(teacherNav.some((item) => item.href === "/teacher/problems")).toBe(false);
    expect(teacherNav.some((item) => item.href === "/teacher/settings")).toBe(false);
    expect(teacherNav).toContainEqual({
      group: "教学管理",
      href: "/teacher/exams",
      label: "我的考试",
    });
    expect(teacherNav).toContainEqual({
      group: "教学管理",
      href: "/teacher/assignments",
      label: "作业发布",
    });
  });

  it.each(["teacher", "admin"] as const)("groups all %s destinations once, within their own base path", (role) => {
    const items = getStaffNav(role);
    expect([...new Set(items.map((item) => item.group))]).toEqual(["工作台", "教学管理", "题库中心", "数据中心", "系统管理"]);
    expect(new Set(items.map((item) => item.href)).size).toBe(items.length);
    expect(items.every((item) => item.href === "/" + role || item.href.startsWith("/" + role + "/"))).toBe(true);
    for (const name of ["题目管理", "级别与知识点", "系统设置"]) {
      expect(items.some((item) => item.label === name)).toBe(role === "admin");
    }
    for (const path of ["learning", "announcements", "leaderboard", "feedback", "ai-usage"]) {
      expect(items.some((item) => item.href === "/" + role + "/" + path)).toBe(true);
    }
  });

  it("allows teachers to manage only their own creator-scoped resources", () => {
    expect(canManageOwnedResource(teacher, 7)).toBe(true);
    expect(canManageOwnedResource(teacher, 8)).toBe(false);
    expect(canManageOwnedResource(teacher, null)).toBe(false);
    expect(canManageOwnedResource(admin, null)).toBe(true);
  });

  it("lets teachers inspect student submissions and only their own practice submissions", () => {
    expect(getStaffSubmissionWhere(teacher)).toEqual({
      OR: [
        { user: { role: "student" } },
        { submissionType: "practice", userId: 7 },
      ],
    });
    expect(getStaffSubmissionWhere(admin)).toEqual({});
  });
});
