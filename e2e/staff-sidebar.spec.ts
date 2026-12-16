import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, role: "admin" | "teacher") {
  await page.goto("/login");
  await page.getByLabel("用户名").fill(`e2e-${role}`);
  await page.getByLabel("密码").fill(`e2e-${role}-password`);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`));
}

test("grouped sidebar follows role, page and account preference; drawer restores focus", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  await login(page, "teacher");
  const sidebar = page.locator("[data-staff-sidebar]");
  const nav = page.getByRole("navigation", { name: "主导航" });
  const collapse = sidebar.getByRole("button", { name: "收起侧栏" });
  const expand = sidebar.getByRole("button", { name: "展开侧栏" });
  await expect(collapse).toBeVisible();
  for (const label of ["工作台", "教学管理", "题库中心", "数据中心", "系统管理"]) {
    await expect(nav.getByText(label, { exact: true })).toBeVisible();
  }
  const adminItems = nav.getByRole("link", { name: /^(系统设置|级别与知识点|题目管理)$/ });
  await expect(adminItems).toHaveCount(0);
  await expect(nav.locator('[aria-current="page"]')).toHaveText("老师首页");
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(expand).toBeVisible();
  await expand.click();
  await expect(collapse).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await collapse.click();
  await page.reload();
  await expect(expand).toBeVisible();
  await nav.getByRole("link", { name: "学情看板" }).click();
  await expect(page).toHaveURL(/\/teacher\/learning(\?.*)?$/);
  await expect(nav.locator('[aria-current="page"]')).toHaveText("学情看板");
  await expect(expand).toBeVisible();

  await page.setViewportSize({ width: 320, height: 720 });
  await expect(sidebar).toBeHidden();
  const open = page.getByRole("button", { name: "打开导航" });
  const dialog = page.getByRole("dialog", { name: "后台导航" });
  await open.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "关闭导航" })).toBeFocused();
  await expect(nav.locator('[aria-current="page"]')).toHaveText("学情看板");
  await expect(adminItems).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await nav.getByRole("link", { name: "问题反馈", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/teacher\/feedback$/);

  await page.setViewportSize({ width: 768, height: 900 });
  await open.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(dialog).toHaveCount(0);
  await expect(expand).toBeVisible();
  await page.getByRole("button", { name: "退出", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login(page, "admin");
  await expect(collapse).toBeVisible();
  await expect(adminItems).toHaveCount(3);
  await expect(nav.getByRole("link", { name: "系统设置" })).toHaveAttribute("href", "/admin/settings");
  expect(errors).toEqual([]);
});
