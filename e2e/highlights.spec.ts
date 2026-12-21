import { expect, test } from "@playwright/test";

test("shows only WeRead sync and reports offline status", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("自定义选题").click();
  await page.getByRole("dialog").getByRole("textbox").fill("阅读草稿");
  await button("进入工作区").click();
  await button("同步划线").click();
  for (const name of ["微信读书", "手动登记", "模拟数据"]) await expect(button(name)).toHaveCount(0);
  await button("同步微信读书划线").click();
  await expect(page.getByText(/已启用离线模式/)).toBeVisible();
});
