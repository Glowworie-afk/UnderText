import { expect, test } from "@playwright/test";

test("keeps a new manual note when a delayed board response arrives", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/discovery", async route => {
    await pending;
    await route.fulfill({ json: { rows: [], enabled: [], failed: [], throttled: false } });
  });
  const request = page.waitForRequest("**/discovery");
  await page.goto("/");
  await request;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("添加小红书笔记").click();
  await page.getByLabel("笔记标题").fill("独处与阅读");
  await page.getByLabel("原始链接").fill("https://www.xiaohongshu.com/explore/example");
  await button("添加笔记").click();
  await button("收藏 独处与阅读").click();
  await expect(button("选题收藏 1")).toBeVisible();
  release();
  await expect(button("刷新榜单")).toBeEnabled();
  await button("选题收藏 1").click();
  await page.getByText("独处与阅读", { exact: true }).click();
  await button("选题并找书").click();
  await expect(page.getByRole("heading", { name: "独处与阅读" })).toBeVisible();
});
