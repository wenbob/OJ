"use client";

import { useManagementConfirm } from "../_components/ManagementConfirm";
import { useManagementEditor } from "../_components/useManagementEditor";
import { UiBadge } from "@/components/UiBadge";
import { PageHeading } from "@/components/PageHeading";
import {
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Pencil,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type { FormEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatDate } from "@/lib/format";
import type { StaffRole } from "@/lib/staffAccess";
import { TEACHER_STUDENT_INITIAL_PASSWORD } from "@/lib/userManagementPolicy";

type UserItem = {
  aiAccessEnabled?: boolean;
  objectiveAiAccessEnabled?: boolean;
  customTitle?: string | null;
  id: number;
  ranking?: {
    acCount: number;
    acceptedSubmissionCount: number;
    displayTitle: string;
    points: number;
    tierTitle: string;
  } | null;
  username: string;
  role: string;
  createdAt: string;
  studentProfile?: {
    aiAccessEnabled: boolean;
    customTitle: string | null;
    objectiveAiAccessEnabled: boolean;
  } | null;
  submissions?: number;
  _count?: { submissions: number };
};

function roleLabel(role: string) {
  return role === "student" ? "学生" : role === "teacher" ? "老师" : role === "admin" ? "管理员" : role;
}

const blankForm = {
  aiAccessEnabled: false,
  objectiveAiAccessEnabled: false,
  customTitle: "",
  username: "",
  password: "",
  passwordConfirm: "",
  role: "student",
};

type PaginationState = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

function createBlankForm(viewerRole: StaffRole) {
  return {
    ...blankForm,
    aiAccessEnabled: viewerRole === "teacher",
  };
}

export function UserManager({
  initialUsers,
  initialPagination,
  initialStudentObjectiveAiGloballyEnabled,
  viewerRole,
}: {
  initialUsers: UserItem[];
  initialPagination: PaginationState;
  initialStudentObjectiveAiGloballyEnabled: boolean;
  viewerRole: StaffRole;
}) {
  const [users, setUsers] = useState(initialUsers);
  const [pagination, setPagination] = useState(initialPagination);
  const [form, setForm] = useState(() => createBlankForm(viewerRole));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const { open: editorOpen, panel, show, hide } = useManagementEditor();
  const { confirmAction, confirmation } = useManagementConfirm();
  const [action, setAction] = useState("");
  const [listError, setListError] = useState("");
  const [feedbackId, setFeedbackId] = useState<number | null>(null);
  const [editingRole, setEditingRole] = useState("");
  const locked = useRef(false);
  const pending = action === "save";
  const [query, setQuery] = useState("");
  const [listPending, setListPending] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<number>>(
    () => new Set(),
  );
  const [studentObjectiveAiGloballyEnabled, setStudentObjectiveAiGloballyEnabled] =
    useState(initialStudentObjectiveAiGloballyEnabled);
  const [showPassword, setShowPassword] = useState(false);
  const listBlocked = Boolean(action) || listPending || Boolean(listError) || editorOpen;
  const listRequestIdRef = useRef(0);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleUsers = users;
  const visibleStudentIds = useMemo(
    () => visibleUsers.filter((user) => user.role === "student").map((user) => user.id),
    [visibleUsers],
  );
  const allVisibleStudentsSelected =
    visibleStudentIds.length > 0 &&
    visibleStudentIds.every((id) => selectedStudentIds.has(id));

  useEffect(
    () => () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    },
    [],
  );

  async function reload({
    page = pagination.page,
    queryValue = query,
  }: { page?: number; queryValue?: string } = {}) {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pagination.pageSize),
    });
    if (queryValue.trim()) params.set("q", queryValue.trim());
    const requestId = ++listRequestIdRef.current;
    setListPending(true);
    setListError("");
    try {
      const response = await fetch(`/api/admin/users?${params.toString()}`);
      const data = await response.json();
      if (requestId !== listRequestIdRef.current) return;
      if (!response.ok || !Array.isArray(data?.users)) {
        setListError("账号列表未能更新，当前仍显示上次结果。");
        return;
      }
      setUsers(
        data.users.map((item: UserItem) => ({
          ...item,
          aiAccessEnabled:
            item.aiAccessEnabled ?? item.studentProfile?.aiAccessEnabled ?? false,
          objectiveAiAccessEnabled:
            item.objectiveAiAccessEnabled ??
            item.studentProfile?.objectiveAiAccessEnabled ??
            false,
          customTitle:
            item.customTitle ?? item.studentProfile?.customTitle ?? "",
          submissions: item.submissions ?? item._count?.submissions ?? 0,
        })),
      );
      setPagination({
        page: data.page,
        pageSize: data.pageSize,
        total: data.total,
        totalPages: data.totalPages,
      });
      setSelectedStudentIds(new Set());
      setStudentObjectiveAiGloballyEnabled(
        data.studentObjectiveAiGloballyEnabled === true,
      );
    } catch {
      if (requestId === listRequestIdRef.current) setListError("账号列表未能更新，当前仍显示上次结果。");
    } finally {
      if (requestId === listRequestIdRef.current) setListPending(false);
    }
  }

  function updateSearch(nextQuery: string) {
    setQuery(nextQuery);
    setListPending(true);
    setError("");
    setMessage("");
    listRequestIdRef.current++;
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      void reload({ page: 1, queryValue: nextQuery });
    }, 300);
  }

  function editUser(user: UserItem, trigger: HTMLElement) {
    if (viewerRole !== "admin") return;
    setEditingId(user.id);
    setEditingRole(user.role);
    show(trigger);
    setForm({
      aiAccessEnabled: user.aiAccessEnabled ?? false,
      objectiveAiAccessEnabled: user.objectiveAiAccessEnabled ?? false,
      customTitle: user.customTitle ?? "",
      username: user.username,
      password: "",
      passwordConfirm: "",
      role: user.role,
    });
    setShowPassword(false);
    setError("");
    setMessage("");
  }

  function resetForm() {
    setEditingId(null);
    hide();
    setForm(createBlankForm(viewerRole));
    setShowPassword(false);
    setError("");
  }

  async function writeUser({
    key, id = null, endpoint, method, payload, success,
  }: {
    key: string;
    id?: number | null;
    endpoint: string;
    method: "POST" | "PUT" | "DELETE" | "PATCH";
    payload?: object;
    success: string;
  }) {
    if (locked.current) return;
    locked.current = true;
    setAction(key);
    setFeedbackId(id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method,
        headers: payload ? { "Content-Type": "application/json" } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const data = await response.json();
      if (!response.ok && typeof data?.error === "string") {
        setError(data.error);
        return;
      }
      const confirmed = key.startsWith("bulk:")
        ? data?.profile === "objective" && Number.isInteger(data.updatedCount)
        : method === "DELETE" || key.startsWith("reset:")
          ? data?.ok === true
          : Number.isInteger(data?.user?.id) && (id === null || id === data.user.id);
      if (!response.ok || !confirmed) throw new Error("Unconfirmed mutation");
      if (key === "save") resetForm();
      if (method === "DELETE") setFeedbackId(null);
      setMessage(success);
      if (!key.startsWith("reset:")) await reload();
    } catch {
      setError("未能确认操作结果，请先核对账号状态，避免重复操作。");
    } finally {
      locked.current = false;
      setAction("");
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.username.trim()) {
      setError("用户名不能为空");
      return;
    }
    if (viewerRole === "admin" && !editingId && !form.password) {
      setError("新增用户时密码不能为空");
      return;
    }
    if (
      viewerRole === "admin" &&
      form.password &&
      form.password.length < 8
    ) {
      setError("密码至少需要 8 位");
      return;
    }
    if (
      viewerRole === "admin" &&
      form.password &&
      new TextEncoder().encode(form.password).byteLength > 72
    ) {
      setError("密码的 UTF-8 编码不能超过 72 字节");
      return;
    }
    if (
      viewerRole === "admin" &&
      form.password !== form.passwordConfirm
    ) {
      setError("两次输入的密码不一致");
      return;
    }
    if (
      viewerRole === "admin" &&
      form.customTitle.trim().length > 20
    ) {
      setError("自定义头衔不能超过 20 个字符");
      return;
    }
    if (editingId && (form.password || editingRole !== form.role)) {
      if (!await confirmAction({
        title: "确认修改账号「" + form.username + "」？",
        details: (editingRole !== form.role ? "将角色由 " + roleLabel(editingRole) + " 改为 " + roleLabel(form.role) + "。" : "")
          + (form.password ? "将使用新密码。" : "") + "保存后该账号所有登录会话都会失效。",
        action: "确认修改",
        destructive: true,
      })) return;
    }
    const payload =
      viewerRole === "teacher"
        ? {
            aiAccessEnabled: form.aiAccessEnabled,
            objectiveAiAccessEnabled: form.objectiveAiAccessEnabled,
            username: form.username,
          }
        : {
            aiAccessEnabled: form.aiAccessEnabled,
            objectiveAiAccessEnabled: form.objectiveAiAccessEnabled,
            customTitle: form.customTitle,
            password: form.password,
            role: form.role,
            username: form.username,
          };

    await writeUser({
      key: "save", id: editingId, endpoint: editingId ? "/api/admin/users/" + editingId : "/api/admin/users",
      method: editingId ? "PUT" : "POST", payload,
      success: viewerRole === "teacher"
        ? "学生 " + form.username + " 已创建，初始密码为 " + TEACHER_STUDENT_INITIAL_PASSWORD + "。"
        : form.username + (editingId ? " 的信息已保存。" : " 已创建。"),
    });
  }

  async function deleteUser(user: UserItem) {
    if (viewerRole !== "admin" || listBlocked) return;
    if (!await confirmAction({
      title: "删除账号「" + user.username + "」？",
      details: "账号删除后将无法登录，此操作无法撤销。请先核对账号与角色。",
      objects: ["#" + user.id + " · " + user.username + " · " + roleLabel(user.role)],
      action: "确认删除",
      destructive: true,
    })) return;
    await writeUser({
      key: "delete:" + user.id, id: user.id, endpoint: "/api/admin/users/" + user.id,
      method: "DELETE", success: "已删除账号 " + user.username + "。",
    });
  }

  async function toggleAiAccess(user: UserItem, profile: "programming" | "objective") {
    if (listBlocked) return;
    const field = profile === "programming" ? "aiAccessEnabled" : "objectiveAiAccessEnabled";
    const next = !user[field];
    await writeUser({
      key: profile + ":" + user.id, id: user.id, endpoint: "/api/admin/users/" + user.id,
      method: "PATCH", payload: { [field]: next },
      success: "已" + (next ? "开启" : "关闭") + "学生 " + user.username + " 的"
        + (profile === "programming" ? "编程" : "选择判断") + " AI 权限。",
    });
  }

  function toggleVisibleStudents() {
    setSelectedStudentIds((current) => {
      const next = new Set(current);
      if (allVisibleStudentsSelected) {
        visibleStudentIds.forEach((id) => next.delete(id));
      } else {
        visibleStudentIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }

  async function bulkUpdateObjectiveAi(enabled: boolean) {
    const selected = users.filter(user => user.role === "student" && selectedStudentIds.has(user.id));
    if (!selected.length || listBlocked || selected.length !== selectedStudentIds.size) return;
    const verb = enabled ? "开启" : "关闭";
    if (!await confirmAction({
      title: "为本页 " + selected.length + " 名学生" + verb + "选择判断 AI？",
      details: "仅调整选择判断 AI 权限，编程 AI 权限保持不变。",
      objects: selected.map(user => user.username),
      action: "确认" + verb,
      destructive: !enabled,
    })) return;
    await writeUser({
      key: "bulk:" + enabled, endpoint: "/api/admin/users/ai-access/bulk", method: "PATCH",
      payload: { enabled, profile: "objective", userIds: selected.map(user => user.id) },
      success: "已" + verb + " " + selected.length + " 名学生的选择判断 AI 权限。",
    });
  }

  async function resetStudentPassword(user: UserItem) {
    if (viewerRole !== "teacher" || listBlocked) return;
    if (!await confirmAction({
      title: "重置「" + user.username + "」的密码？",
      details: "密码将重置为 " + TEACHER_STUDENT_INITIAL_PASSWORD + "，该学生当前的登录会话会失效。",
      action: "确认重置",
      destructive: true,
    })) return;
    await writeUser({
      key: "reset:" + user.id, id: user.id,
      endpoint: "/api/admin/users/" + user.id + "/reset-password", method: "POST",
      success: "学生 " + user.username + " 的密码已重置为 " + TEACHER_STUDENT_INITIAL_PASSWORD + "。",
    });
  }

  const feedback = error || message ? (
    <p className="manage-response" role={error ? "alert" : "status"}>{error || message}</p>
  ) : null;

  return (
    <div className="manage-layout">
      {confirmation}
      <div className="manage-panels" data-edit-open={editorOpen}>
      <section className="surface overflow-hidden manage-directory">
        <div className="border-b border-ink-950/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PageHeading kind="users">
              {viewerRole === "admin" ? "用户管理" : "学生管理"}
            </PageHeading>
            <button type="button" className="btn btn-primary" disabled={Boolean(action) || editorOpen || listPending}
              onClick={(e) => { resetForm(); setMessage(""); show(e.currentTarget); }}>
              <Plus size={16} />{viewerRole === "teacher" ? "新增学生" : "新增用户"}
            </button>
          </div>
          <div
            className={`mt-4 border px-3 py-2 text-sm font-bold ${
              studentObjectiveAiGloballyEnabled
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            学生选择判断 AI 总开关：
            {studentObjectiveAiGloballyEnabled
              ? "已开启"
              : "已关闭，个人授权暂不生效"}
          </div>
          <div className="mt-4 grid gap-3">
            <label className="relative block">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
                size={17}
              />
              <input
                className="field w-full pl-10"
                onChange={(event) => updateSearch(event.target.value)}
                type="search"
                aria-label="搜索用户名"
                disabled={Boolean(action) || editorOpen}
                placeholder={viewerRole === "teacher" ? "搜索学生用户名" : "搜索用户名"}
                value={query}
              />
            </label>
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
              <label className="inline-flex items-center gap-2">
                <input
                  checked={allVisibleStudentsSelected}
                  disabled={listBlocked || visibleStudentIds.length === 0}
                  ref={node => { if (node) node.indeterminate = selectedStudentIds.size > 0 && !allVisibleStudentsSelected; }}
                  onChange={toggleVisibleStudents}
                  type="checkbox"
                />
                全选当前页
              </label>
              <span className="text-ink-500">
                本页已选 {selectedStudentIds.size} 名学生
              </span>
              <button
                className="btn btn-secondary px-3 py-2"
                disabled={selectedStudentIds.size === 0 || listBlocked}
                aria-busy={action === "bulk:true"}
                onClick={() => void bulkUpdateObjectiveAi(true)}
                type="button"
              >
                {action === "bulk:true" ? "正在批量开启…" : "批量开启选择判断 AI"}
              </button>
              <button
                className="btn btn-secondary px-3 py-2"
                disabled={selectedStudentIds.size === 0 || listBlocked}
                aria-busy={action === "bulk:false"}
                onClick={() => void bulkUpdateObjectiveAi(false)}
                type="button"
              >
                {action === "bulk:false" ? "正在批量关闭…" : "批量关闭选择判断 AI"}
              </button>
              {selectedStudentIds.size > 0 ? (
                <button
                  className="text-xs font-black text-steel underline"
                  disabled={Boolean(action)}
                  onClick={() => setSelectedStudentIds(new Set())}
                  type="button"
                >
                  清空选择
                </button>
              ) : null}
            </div>
          </div>
        </div>
        {!editorOpen && (!feedbackId || !users.some(user => user.id === feedbackId)) ? <div className="px-5">{feedback}</div> : null}
        {listError && <p role="alert" className="mx-5 my-2 flex flex-wrap items-center gap-2 text-sm">
          {listError}
          <button className="btn btn-secondary" type="button" onClick={() => void reload({ page: 1 })}>重新加载</button>
        </p>}
        <div className="overflow-x-auto">
          <table aria-busy={listPending} className="manage-table manage-users w-full border-collapse">
            <thead>
              <tr className="border-b border-ink-950/10 bg-white/55 text-left">
                <th className="table-head px-3 py-3">选择</th>
                <th className="table-head px-5 py-3">用户名</th>
                <th className="table-head px-5 py-3">角色</th>
                <th className="table-head px-5 py-3">编程 AI</th>
                <th className="table-head px-5 py-3">选择判断 AI</th>
                <th className="table-head px-5 py-3">头衔</th>
                <th className="table-head px-5 py-3">段位积分</th>
                <th className="table-head px-5 py-3">提交</th>
                <th className="table-head px-5 py-3">创建时间</th>
                <th className="table-head px-5 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleUsers.map((user) => (
                <tr className="border-b border-ink-950/10" key={user.id}>
                  <td className="px-3 py-4 text-center">
                    {user.role === "student" ? (
                      <input
                        aria-label={`选择学生 ${user.username}`}
                        checked={selectedStudentIds.has(user.id)}
                        disabled={listBlocked}
                        onChange={() =>
                          setSelectedStudentIds((current) => {
                            const next = new Set(current);
                            if (next.has(user.id)) next.delete(user.id);
                            else next.add(user.id);
                            return next;
                          })
                        }
                        type="checkbox"
                      />
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="manage-title manage-account px-5 py-4 font-black">{user.username}</td>
                  <td className="px-5 py-4 text-sm font-semibold text-ink-700">
                    <span className="whitespace-nowrap">{roleLabel(user.role)}</span>
                  </td>
                  <td data-label="编程 AI" className="px-5 py-4 text-sm font-bold">
                    {user.role === "student" ? (
                      <UiBadge
                        className={`inline-flex whitespace-nowrap border px-2 py-1 text-xs font-black ${
                          user.aiAccessEnabled
                            ? "border-moss/30 bg-moss/10 text-moss"
                            : "border-ink-950/10 bg-white/60 text-ink-500"
                        }`}
                      >
                        {user.aiAccessEnabled ? "已开通" : "未开通"}
                      </UiBadge>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td data-label="选择判断 AI" className="px-5 py-4 text-sm font-bold">
                    {user.role === "student" ? (
                      <UiBadge
                        className={`inline-flex whitespace-nowrap border px-2 py-1 text-xs font-black ${
                          user.objectiveAiAccessEnabled
                            ? "border-moss/30 bg-moss/10 text-moss"
                            : "border-ink-950/10 bg-white/60 text-ink-500"
                        }`}
                      >
                        {user.objectiveAiAccessEnabled ? "已开通" : "未开通"}
                      </UiBadge>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="px-5 py-4 text-sm font-semibold text-ink-700">
                    {user.ranking ? (
                      <span>
                        <span className={user.customTitle ? "" : "whitespace-nowrap"}>{user.ranking.displayTitle}</span>
                        {user.customTitle ? (
                          <span className="ml-2 text-ink-500">自定义</span>
                        ) : null}
                      </span>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="px-5 py-4 text-sm font-semibold text-ink-700">
                    {user.ranking ? (
                      <div>
                        <p className="font-black text-ink-950">
                          {user.ranking.tierTitle} · {user.ranking.points} 分
                        </p>
                        <p className="mt-1 text-xs text-ink-600">
                          <span className="whitespace-nowrap">唯一 AC {user.ranking.acCount} 题</span> · <span className="whitespace-nowrap">AC {user.ranking.acceptedSubmissionCount} 次</span>
                        </p>
                      </div>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td data-label="提交" className="px-5 py-4 text-sm font-semibold text-ink-700">
                    {user.submissions ?? 0}
                  </td>
                  <td data-label="创建" className="px-5 py-4 text-sm font-semibold text-ink-700">
                    {formatDate(user.createdAt)}
                  </td>
                  <td className="manage-controls px-5 py-4">
                    <div className="manage-action-group flex justify-end gap-2">
                      {viewerRole === "teacher" ? (
                        <>
                          {(["programming", "objective"] as const).map(profile => {
                            const waiting = action === profile + ":" + user.id;
                            const enabled = profile === "programming" ? user.aiAccessEnabled : user.objectiveAiAccessEnabled;
                            const name = profile === "programming" ? "编程 AI" : "选择 AI";
                            return (
                              <button key={profile} className="btn btn-secondary manage-permission"
                                disabled={listBlocked} aria-busy={waiting}
                                onClick={() => toggleAiAccess(user, profile)} type="button">
                                {waiting ? <LoaderCircle className="ui-busy" aria-hidden size={15} /> : <ShieldCheck size={15} />}
                                {waiting ? "正在" : ""}{enabled ? "关闭" : "开启"}{name}
                              </button>
                            );
                          })}
                          <button className="btn btn-secondary px-3 py-2"
                            disabled={listBlocked} aria-busy={action === "reset:" + user.id}
                            onClick={() => resetStudentPassword(user)} type="button">
                            <KeyRound size={15} />
                            {action === "reset:" + user.id ? "正在重置" : "重置密码"}
                          </button>
                        </>
                      ) : (
                        <>
                          <button className="btn btn-secondary px-3 py-2"
                            disabled={listBlocked} onClick={(e) => editUser(user, e.currentTarget)} type="button">
                            <Pencil size={15} />编辑
                          </button>
                          <button className="btn btn-danger px-3 py-2"
                            disabled={listBlocked} aria-busy={action === "delete:" + user.id}
                            onClick={() => deleteUser(user)} type="button">
                            <Trash2 size={15} />{action === "delete:" + user.id ? "删除中" : "删除"}
                          </button>
                        </>
                      )}
                    </div>
                    {!editorOpen && feedbackId === user.id && feedback}
                  </td>
                </tr>
              ))}
              {!visibleUsers.length && <tr><td colSpan={10} className="text-center text-sm text-ink-600">
                {query ? "未找到匹配的账号，请调整搜索条件。" : "还没有可显示的账号。"}
              </td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-950/10 px-5 py-4 text-sm font-bold">
          <span className="text-ink-600">
            共 {pagination.total} 个账号 · 第 {pagination.page}/{pagination.totalPages} 页
            {listPending ? " · 正在加载" : ""}
          </span>
          <div className="flex gap-2">
            <button
              className="btn btn-secondary px-3 py-2"
              disabled={Boolean(action) || editorOpen || listPending || pagination.page <= 1}
              onClick={() => void reload({ page: pagination.page - 1 })}
              type="button"
            >
              上一页
            </button>
            <button
              className="btn btn-secondary px-3 py-2"
              disabled={Boolean(action) || editorOpen || listPending || pagination.page >= pagination.totalPages}
              onClick={() => void reload({ page: pagination.page + 1 })}
              type="button"
            >
              下一页
            </button>
          </div>
        </div>
      </section>

      <div ref={panel} className="manage-editor" hidden={!editorOpen}>
      <form className="surface p-5" onSubmit={save} aria-busy={pending}>
        <fieldset disabled={pending}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-black">
            {viewerRole === "teacher"
              ? "新增学生"
              : editingId
                ? "编辑用户"
                : "新增用户"}
          </h2>
          <button className="btn btn-secondary px-3 py-2" onClick={resetForm} type="button">
              <X size={15} />
            取消
          </button>
        </div>
        <div className="mt-5 grid gap-4">
          <label className="grid gap-2 text-sm font-bold text-ink-800">
            用户名
            <input
              className="field"
              value={form.username}
              onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))}
            />
          </label>
          {viewerRole === "teacher" ? (
            <div className="border border-amber-200 bg-amber-50/70 p-4 text-sm font-bold text-amber-950">
              <span className="block text-xs uppercase tracking-[0.14em] text-amber-800">
                初始密码
              </span>
              <code className="mt-2 block text-lg font-black">
                {TEACHER_STUDENT_INITIAL_PASSWORD}
              </code>
              <span className="mt-2 block text-xs font-semibold leading-5 text-amber-800">
                创建后请单独告知学生。老师不能设置其他密码，只能将密码重置为该初始值。
              </span>
            </div>
          ) : (
            <>
              <label className="grid gap-2 text-sm font-bold text-ink-800">
                {editingId ? "设置新密码（留空则不修改）" : "密码"}
                <span className="relative">
                  <input
                    className="field w-full pr-12"
                    minLength={8}
                    placeholder={editingId ? "留空则保持原密码" : "至少 8 位"}
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(event) => {
                      const password = event.currentTarget.value;
                      setForm((current) => ({
                        ...current,
                        password,
                        passwordConfirm: editingId && !password ? "" : current.passwordConfirm,
                      }));
                    }}
                  />
                  <button
                    aria-label={showPassword ? "隐藏新密码" : "显示新密码"}
                    aria-pressed={showPassword}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-500 hover:text-steel"
                    onClick={() => setShowPassword((current) => !current)}
                    type="button"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
                {editingId ? (
                  <span className="text-xs font-semibold leading-5 text-ink-600">
                    原密码已安全加密，系统无法查看；留空不会修改密码。
                  </span>
                ) : null}
              </label>
              {!editingId || form.password ? (
                <label className="grid gap-2 text-sm font-bold text-ink-800">
                  确认新密码
                  <input
                    className="field"
                    minLength={8}
                    placeholder="再次输入相同密码"
                    type={showPassword ? "text" : "password"}
                    value={form.passwordConfirm}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        passwordConfirm: event.target.value,
                      }))
                    }
                  />
                </label>
              ) : null}
              <label className="grid gap-2 text-sm font-bold text-ink-800">
                角色
                <select
                  className="field"
                  value={form.role}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      role: event.target.value,
                    }))
                  }
                >
                  <option value="student">学生</option>
                  <option value="teacher">老师</option>
                  <option value="admin">管理员</option>
                </select>
              </label>
              <label className="grid gap-2 text-sm font-bold text-ink-800">
                自定义头衔（仅学生，最多 20 字）
                <input
                  className="field"
                  maxLength={20}
                  placeholder="留空则使用自动段位名"
                  value={form.customTitle}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      customTitle: event.target.value,
                    }))
                  }
                />
                <span className="text-xs font-semibold text-ink-600">
                  留空使用自动段位名；自定义头衔只影响展示，不影响积分和排名。
                </span>
              </label>
            </>
          )}
          <label className="flex items-start gap-3 border border-indigo-200 bg-indigo-50/70 p-4 text-sm font-bold text-indigo-950">
            <input
              checked={form.aiAccessEnabled}
              className="mt-0.5 h-4 w-4 accent-indigo-700"
              disabled={viewerRole === "admin" && form.role !== "student"}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  aiAccessEnabled: event.target.checked,
                }))
              }
              type="checkbox"
            />
            <span>
              {viewerRole === "teacher"
                ? "新学生默认开通编程 AI 权限"
                : "开通编程 AI 权限"}
              <span className="mt-1 block text-xs font-semibold leading-5 text-indigo-800">
                仍需同时开启日常练习 AI 总开关或当前考试 AI 开关。
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3 border border-sky-200 bg-sky-50/70 p-4 text-sm font-bold text-sky-950">
            <input
              checked={form.objectiveAiAccessEnabled}
              className="mt-0.5 h-4 w-4 accent-sky-700"
              disabled={viewerRole === "admin" && form.role !== "student"}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  objectiveAiAccessEnabled: event.target.checked,
                }))
              }
              type="checkbox"
            />
            <span>
              开通选择判断 AI 解析权限
              <span className="mt-1 block text-xs font-semibold leading-5 text-sky-800">
                还需管理员开启总开关；学生提交当前题一次后才能逐题查看解析。
              </span>
            </span>
          </label>
        </div>
        {editorOpen && feedback}
        <button className="btn btn-primary mt-5 w-full" aria-busy={pending} disabled={pending} type="submit">
          {editingId ? <Save size={16} /> : <Plus size={16} />}
          {pending
            ? "保存中"
            : viewerRole === "teacher"
              ? "新增学生"
              : "保存用户"}
        </button>
        </fieldset>
      </form>
      </div>
      </div>
    </div>
  );
}
