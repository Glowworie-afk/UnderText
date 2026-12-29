import { expect, test } from "@playwright/test";

test("shows only WeRead sync and reports offline status", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("自定义选题").click();
  await page.getByRole("dialog").getByRole("textbox").fill("阅读草稿");
  await button("进入工作区").click();
  await button("查找资料").click();
  await button("同步划线").click();
  for (const name of ["微信读书", "手动登记", "模拟数据"]) await expect(button(name)).toHaveCount(0);
  const range = page.getByLabel("微信读书划线时间");
  await expect(range).toHaveValue("3");
  await expect(range.locator("option")).toHaveText(["近 3 天", "全部"]);
  await button("同步微信读书划线").click();
  await expect(page.getByText(/已启用离线模式/)).toBeVisible();
  await range.selectOption("all");
  await expect(range).toHaveValue("all");
  await expect(button("同步微信读书划线")).toBeEnabled();
  await expect(page.getByText(/已启用离线模式/)).toBeVisible();
  await button("收起资料").click();
  const editor = page.getByRole("textbox", { name: "编辑板" });
  await editor.fill("离线仍可保存");
  await expect(page.getByRole("status")).toHaveText("已自动保存");
  await page.reload();
  await expect(editor).toHaveText("离线仍可保存");
});

test("offers all-time sync in the library and reports offline errors", async ({ page }) => {
  await page.goto("/?view=library");
  await expect(page.locator("h1")).toHaveCount(0);
  await page.getByRole("button", { name: /微信读书划线/ }).click();
  await page.getByRole("button", { name: "同步全部划线" }).click();
  await expect(page.getByText(/已启用离线模式/)).toBeVisible();
  await expect(page.getByRole("button", { name: /添加到素材库/ })).toHaveCount(0);
  await page.getByRole("button", { name: /我的素材/ }).click();
  await expect(page.getByLabel("搜索素材")).toBeVisible();
});
