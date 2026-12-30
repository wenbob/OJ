import { expect, test } from "@playwright/test";

test("a slow login reserves its width, rejects duplicate actions and recovers from a lost response", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release = () => {};
  let calls = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/auth/login", async route => {
    calls++;
    if (calls === 1) {
      await gate;
      await route.abort();
    } else {
      await route.fulfill({ json: {} });
    }
  });
  await page.goto("/login");
  const button = page.locator('form button[type="submit"]');
  const password = page.getByLabel("密码", { exact: true });
  await page.getByLabel("用户名", { exact: true }).fill("preview-user");
  await password.fill("temporary-entry");
  const width = await button.evaluate(element => element.getBoundingClientRect().width);
  try {
    await password.press("Enter");
    await expect(button).toHaveAccessibleName("登录中");
    await expect(button.locator(".ui-busy")).toBeVisible();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await button.evaluate(element => {
      element.closest("form")?.requestSubmit();
      if (element instanceof HTMLButtonElement) element.click();
    });
    expect(await button.evaluate(element => element.getBoundingClientRect().width)).toBe(width);
    expect(calls).toBe(1);
  } finally {
    release();
  }
  await expect(page.locator("form").getByRole("alert")).toContainText("连接中断");
  await expect(button).toBeEnabled();
  await expect(password).toHaveValue("temporary-entry");
  await button.click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(/未能确认登录状态/);
  await expect(button).toHaveAccessibleName("登录");
  expect(calls).toBe(2);
  await expect(page).toHaveURL(/\/login$/);
});

test("an invalid exam start receipt keeps the list available for review", async ({ page }) => {
  const response = await page.request.post("/api/auth/login", {
    data: { username: "e2e-student", password: "e2e-student-password" },
    headers: { Origin: "http://127.0.0.1:3100" },
  });
  expect(response.ok()).toBeTruthy();
  await page.goto("/student/exams");
  const start = page.getByRole("button", { name: "开始考试", exact: true }).first();
  await page.route("**/api/exams/*/start", route => route.fulfill({ json: {} }));
  await start.click();
  await expect(page.getByRole("region", { name: "考试列表" }).getByRole("alert")).toContainText("无法确认开考状态");
  await expect(start).toBeEnabled();
  await expect(page).toHaveURL(/\/student\/exams$/);
});
