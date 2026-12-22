import { expect, test } from "@playwright/test";

test("filters by last observation without fetching again and pauses Xiaohongshu", async ({ page }) => {
  let calls = 0;
  await page.route("**/discovery", route => {
    calls++;
    const rows = [1, 30, 60].map(age => ({
      id: age, source: "bilibili", title: age + "小时前的热点",
      lastSeenAt: Math.floor(Date.now() / 1000) - age * 3600,
    }));
    return route.fulfill({ json: { rows, enabled: ["bilibili"], failed: [], throttled: false } });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "添加小红书笔记" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(知乎|小红书)$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "微博", exact: true })).toBeEnabled();
  const items = page.getByText(/小时前的热点$/);
  await expect(items).toHaveCount(3);
  await page.getByLabel("时间范围").selectOption("24");
  await expect(items).toHaveCount(1);
  await page.getByLabel("时间范围").selectOption("48");
  await expect(items).toHaveCount(2);
  expect(calls).toBe(1);
});
