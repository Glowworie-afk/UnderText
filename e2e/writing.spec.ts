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
  await button("转为文章").dblclick();
  const body = page.getByRole("textbox", { name: "正文" });
  await expect(body).toHaveText("周末没有清单。");
  expect(new URL(page.url()).searchParams.get("id")).toBe(id);
  await expect(page.getByText(/最近编辑|本地工作区/)).toHaveCount(0);
  await page.getByRole("link", { name: "← 写作工作区" }).click();
  const entry = page.getByRole("link", { name: /一段闲暇.*编辑中/ });
  await expect(entry).toHaveCount(1);
  await entry.click();
  await expect(body).toHaveText("周末没有清单。");
  await page.goto("/?view=recent&id=" + id);
  await expect(body).toHaveText("周末没有清单。");
  await page.getByLabel("文章标题").fill("空白的周末");
  await button("归档文章").click();
  const row = page.getByRole("link", { name: /空白的周末/ });
  await expect(row).toHaveCount(1);
  await page.goto("/?view=drafts");
  await expect(row).toHaveCount(0);
  await page.goto("/?view=archive");
  await button("标记已发布").click();
  await expect(button("改为未发布")).toBeVisible();
  await row.click();
  await expect(body).toHaveText("周末没有清单。");
  await expect(button("删除草稿")).toHaveCount(0);
  await expect(body).not.toBeEditable();
  await expect(page.getByLabel("文章标题")).not.toBeEditable();
  await expect(button("保存修改")).toHaveCount(0);
  await page.getByRole("link", { name: "← 归档" }).click();
  page.once("dialog", dialog => dialog.accept());
  await button("改为未发布").click();
  await expect(button("标记已发布")).toBeVisible();
  await row.click();
  await expect(body).toHaveText("周末没有清单。");
  await expect(body).toBeEditable();
  expect(new URL(page.url()).searchParams.get("id")).toBe(id);
});

test("keeps unsaved input on a failed save and retries before conversion", async ({ page }) => {
  await begin(page, "暂时断网");
  const board = page.getByRole("textbox", { name: "编辑板" });
  await page.route("**/*", route => route.request().method() === "POST"
    ? route.abort() : route.continue());
  await board.fill("不能丢失的文字");
  await page.getByRole("button", { name: "转为文章" }).click();
  await expect(page.getByRole("button", { name: "重试保存" })).toBeVisible();
  await expect(board).toHaveText("不能丢失的文字");
  await page.unrouteAll();
  await page.getByRole("button", { name: "重试保存" }).click();
  await expect(page.getByRole("status")).toHaveText("已自动保存");
  await page.getByRole("button", { name: "转为文章" }).click();
  await expect(page.getByRole("textbox", { name: "正文" })).toHaveText("不能丢失的文字");
});

test("confirms research terms and isolates delayed recommendations by question", async ({ page }) => {
  await begin(page, "研究测试");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const questions = [{ direction: "社会学", question: "为什么加入社群？" },
    { direction: "心理学", question: "归属感如何形成？" }];
  const pending = Promise.withResolvers<void>();
  const inputs: string[][] = [];
  await page.route("**/research", async route => {
    const input = route.request().postDataJSON();
    if (input.task === "P01") return route.fulfill({ json: { questions } });
    if (input.task === "P02") return route.fulfill({ json: { keywords: ["群体"] } });
    inputs.push(input.keywords);
    if (inputs.length === 2) await pending.promise;
    await route.fulfill({ json: { results: [{ title: "社会关系", paths: [["上篇", "群体关系"]] }],
      cache: {}, exhausted: false } }).catch(() => {});
  });
  await button("查找资料").click();
  const choose = (i: number) => page.getByRole("button", { name: new RegExp("^" + questions[i].direction) }).click();
  await expect(button("添加问题")).toBeVisible();
  await page.getByTitle("添加到编辑板", { exact: true }).first().click();
  await expect(button("添加问题")).toHaveCount(0);
  await expect(button("移除 群体")).toBeVisible();
  expect(inputs).toHaveLength(0);
  await button("移除 群体").click();
  await page.getByLabel("推荐检索词").fill("社群、关系");
  await button("搜索章节").click();
  const result = page.getByText("群体关系", { exact: true });
  await button("收起资料").click();
  await expect(page.getByRole("textbox", { name: "编辑板" })).toBeVisible();
  await button("查找资料").click();
  await expect(result).toBeVisible();
  expect(inputs).toEqual([["社群", "关系"]]);
  await button("换一批").click();
  await expect.poll(() => inputs.length).toBe(2);
  await button("切换问题").click();
  await expect(page.getByTitle("已加入编辑板，点击切换问题")).toHaveCount(1);
  await choose(1);
  pending.resolve();
  await expect(button("移除 群体")).toBeVisible();
  await expect(result).toHaveCount(0);
  await button("切换问题").click();
  await choose(0);
  await expect(result).toBeVisible();
  for (const tab of ["同步划线", "素材库"]) {
    await button(tab).click();
    await expect(button("添加问题")).toHaveCount(0);
    await expect(button("切换问题")).toHaveCount(0);
  }
  const board = page.getByRole("textbox", { name: "编辑板" });
  await board.press("ControlOrMeta+End");
  await page.keyboard.insertText("保留这段笔记");
  await button("研究取材").click();
  page.once("dialog", dialog => dialog.accept());
  await button("删除 " + questions[0].question).click();
  await button("收起资料").click();
  await expect(board).not.toContainText(questions[0].question);
  await expect(board).toContainText(questions[1].question);
  await expect(board).toContainText("保留这段笔记");
});

test("preserves conflicting edits without overwriting a newer revision", async ({ page, context }) => {
  await begin(page, "双窗口保存");
  const stale = await context.newPage();
  await stale.goto(page.url());
  const board = stale.getByRole("textbox", { name: "编辑板" });
  await expect(board).toBeVisible();
  await page.getByRole("textbox", { name: "编辑板" }).fill("新版本");
  await expect(page.getByRole("status")).toHaveText("已自动保存");
  await board.fill("旧窗口的内容");
  await expect(stale.getByRole("status")).toHaveText("版本冲突");
  await expect(board).toHaveText("旧窗口的内容");
  await page.reload();
  await expect(page.getByRole("textbox", { name: "编辑板" })).toHaveText("新版本");
});

test("keeps writing and the selected resource tab through focus mode", async ({ page }) => {
  await begin(page, "专注写作");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const panel = page.getByRole("region", { name: "研究资料" });
  const editor = page.getByRole("textbox", { name: "编辑板" });
  await button("查找资料").click();
  await panel.getByRole("button", { name: "素材库" }).click();
  await editor.fill("第一段");
  await button("专注").click();
  await expect(panel).toBeHidden();
  await expect(editor).toHaveText("第一段");
  await page.keyboard.press("Escape");
  await expect(panel.getByLabel("搜索收藏")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await button("关闭资料").click();
  await expect(editor).toHaveText("第一段");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("keeps the full keyword pool but resets the selection on reopen", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await begin(page, "检索词备选测试");
  await button("查找资料").click();
  await button("添加问题").click();
  const form = page.getByRole("dialog");
  await form.getByLabel("研究问题").fill("什么改变了城市生活？");
  await form.getByLabel("研究方向").fill("历史学");
  await form.getByLabel("检索词").fill("城市、地铁、住房、交通、邻里、花园");
  await button("确认").click();
  await expect(button("＋ 花园")).toBeDisabled();
  await button("移除 城市").click();
  await button("＋ 花园").click();
  await page.route("**/research", route => route.fulfill({ json: { results: [], exhausted: true } }));
  const request = page.waitForRequest(r => r.url().endsWith("/research"));
  await button("搜索章节").click();
  expect((await request).postDataJSON().keywords).toEqual(["地铁", "住房", "交通", "邻里", "花园"]);
  await expect(page.getByText("已自动保存")).toBeVisible();
  await page.reload();
  await button("查找资料").click();
  await expect(button("移除 城市")).toBeVisible();
  await expect(button("＋ 花园")).toBeDisabled();
});
