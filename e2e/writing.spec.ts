import { expect, test, type Page } from "@playwright/test";

async function begin(page: Page, title: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "自定义选题" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill(title);
  await page.getByRole("button", { name: "进入工作区" }).click();
  await expect(page.getByRole("textbox", { name: "编辑板" })).toBeVisible();
}

test("keeps the same manuscript through conversion, archive and local publication", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await begin(page, "一段闲暇");
  const id = new URL(page.url()).searchParams.get("id");
  await page.getByRole("textbox", { name: "编辑板" }).fill("周末没有清单。");
  await button("保存为文章").dblclick();
  const body = page.getByRole("textbox", { name: "正文" });
  await expect(body).toHaveText("周末没有清单。");
  expect(new URL(page.url()).searchParams.get("id")).toBe(id);
  await expect(page.getByRole("link", { name: "一段闲暇" })).toHaveCount(1);
  await page.getByLabel("文章标题").fill("空白的周末");
  await button("保存并归档").click();
  const row = page.getByRole("link", { name: /空白的周末/ });
  await expect(row).toHaveCount(1);
  await button("标记已发布").click();
  await expect(button("改为未发布")).toBeVisible();
  await row.click();
  await expect(body).toHaveText("周末没有清单。");
  await expect(button("删除草稿")).toHaveCount(0);
  await body.fill("发布后的补记");
  await button("保存修改").click();
  page.once("dialog", dialog => dialog.accept());
  await button("改为未发布").click();
  await expect(button("标记已发布")).toBeVisible();
  await row.click();
  await expect(body).toHaveText("发布后的补记");
  expect(new URL(page.url()).searchParams.get("id")).toBe(id);
});

test("keeps unsaved input on a failed save and retries before conversion", async ({ page }) => {
  await begin(page, "暂时断网");
  const board = page.getByRole("textbox", { name: "编辑板" });
  await page.route("**/*", route => route.request().method() === "POST"
    ? route.abort() : route.continue());
  await board.fill("不能丢失的文字");
  await page.getByRole("button", { name: "保存为文章" }).click();
  await expect(page.getByRole("button", { name: "重试保存" })).toBeVisible();
  await expect(board).toHaveText("不能丢失的文字");
  await page.unrouteAll();
  await page.getByRole("button", { name: "重试保存" }).click();
  await expect(page.getByRole("status")).toHaveText("已保存");
  await page.getByRole("button", { name: "保存为文章" }).click();
  await expect(page.getByRole("textbox", { name: "正文" })).toHaveText("不能丢失的文字");
});
