import { expect, test } from "@playwright/test";

test("cites a highlight in a draft and another manuscript independently of favorites", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const begin = async (title: string) => {
    await button("自定义选题").click();
    await page.getByRole("dialog").getByRole("textbox").fill(title);
    await button("进入工作区").click();
    await expect(page.getByRole("textbox", { name: "编辑板" })).toBeVisible();
  };
  await page.goto("/");
  await begin("第二篇读书笔记");
  await button("保存为文章").click();
  await expect(button("保存并归档")).toBeVisible();
  await begin("阅读草稿");
  await button("同步划线").click();
  await button("模拟数据").click();
  await button("同步模拟划线").click();
  await page.getByRole("checkbox", { name: /把日程表/ }).check();
  await button("收藏到素材库").click();
  await button("插入编辑板").click();
  await expect(page.getByRole("textbox", { name: "编辑板" })).toContainText("第一章 · 留白");
  await page.getByRole("link", { name: "素材库" }).click();
  await button("选择文章插入").click();
  await page.getByRole("button", { name: /第二篇读书笔记/ }).click();
  await button("确认插入").click();
  await expect(button("已在本文")).toBeDisabled();
  await button("取消收藏").click();
  await expect(button("取消收藏")).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: "第二篇读书笔记" }).click();
  await expect(page.getByRole("textbox", { name: "正文" })).toContainText("第一章 · 留白");
});
