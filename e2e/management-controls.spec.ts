import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, role: "teacher" | "admin") {
  const response = await page.request.post("/api/auth/login", {
    data: { username: "e2e-" + role, password: "e2e-" + role + "-password" },
    headers: { Origin: "http://127.0.0.1:3100" },
  });
  expect(response.status()).toBe(200);
}

test("teacher waits only on the requested action and confirms the intended students", async ({ page }) => {
  await login(page, "teacher");
  await page.goto("/teacher/users");
  const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: "重置密码" }) }).first();
  const programming = row.getByRole("button", { name: /编程 AI/ });
  const reset = row.getByRole("button", { name: "重置密码" });
  const student = await row.locator(".manage-account").innerText();

  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/admin/users/*", async route => {
    await gate;
    await route.abort();
  });
  try {
    await programming.click();
    await expect(programming).toHaveAttribute("aria-busy", "true");
    await expect(row.locator('button[aria-busy="true"]')).toHaveCount(1);
    await expect(reset).toBeVisible();
    await expect(row.getByRole("button", { name: /选择 AI/ })).not.toContainText("正在");
  } finally {
    release();
  }
  await expect(row.getByRole("alert")).toContainText("未能确认操作结果");
  await expect(programming).toBeEnabled();
  await reset.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(student);
  await expect(dialog).toContainText("登录会话会失效");
  await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(reset).toBeFocused();
  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: "批量关闭选择判断 AI" }).click();
  await expect(dialog).toContainText("本页 1 名学生");
  await expect(dialog.getByRole("listitem")).toHaveText(student);
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(row.getByRole("checkbox")).toBeChecked();
});

test("compact account editing restores row focus and problem confirmation lists selected items", async ({ page }) => {
  await login(page, "admin");
  await page.setViewportSize({ width: 360, height: 784 });
  await page.goto("/admin/users");
  const edit = page.getByRole("button", { name: "编辑", exact: true }).first();
  await edit.click();
  await expect(page.getByRole("heading", { name: "编辑用户" })).toBeVisible();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(edit).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto("/admin/problems");
  const item = page.getByRole("checkbox", { name: /^选择题目 / }).first();
  const title = (await item.getAttribute("aria-label"))!.replace(/^选择题目 /, "");
  await item.check();
  await page.getByRole("button", { name: "批量下架" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("listitem")).toContainText(title);
  await expect(dialog).toContainText("历史提交和天梯积分保留");
  await page.keyboard.press("Escape");
  await expect(item).toBeChecked();
});

test("settings validation opens the invalid group and conflicts keep the unsaved form", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/settings");
  const name = page.getByRole("textbox", { name: "平台名称", exact: true });
  const save = page.getByRole("button", { name: "保存设置", exact: true });
  await name.fill("");
  await save.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await name.fill("冲突测试 · 未保存");
  await page.route("**/api/admin/settings", async route => {
    await route.fulfill({ status: 409, json: { error: "设置版本已过期" } });
  });
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "设置版本已过期" })).toBeVisible();
  await expect(name).toHaveValue("冲突测试 · 未保存");
  await expect(save).toBeDisabled();
  await expect(page.getByRole("link", { name: "新标签页核对最新设置" })).toHaveAttribute("target", "_blank");
});

test("unfinished per-question score edits cannot be discarded by a whole-exam save", async ({ page }) => {
  await login(page, "teacher");
  const headers = { Origin: "http://127.0.0.1:3100" };
  const created = await page.request.post("/api/admin/exams", {
    headers, data: { title: "组卷保存顺序", durationMin: 30, examType: "programming" },
  });
  expect(created.status()).toBe(201);
  const { exam } = await created.json();
  const url = "/api/admin/exams/" + exam.id + "/problems";
  const added = await page.request.post(url, { headers, data: { problemId: 101 } });
  expect(added.status()).toBe(201);
  await page.goto("/teacher/exams/" + exam.id + "/edit");
  const score = page.locator('table input[aria-label$=" 分值"]').first();
  const original = await score.inputValue();
  const save = page.getByRole("button", { name: "保存考试", exact: true });
  await score.fill(String(Number(original) + 1));
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: "定位到未保存行" }).click();
  await expect(page.locator('[id^="save-exam-row-"]').first()).toBeFocused();
  await score.fill(original);
  await expect(save).toBeEnabled();
  await expect(page.getByText(/题单还有 .* 行未保存/)).toHaveCount(0);
});
