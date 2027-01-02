import { expect, test, type Page } from "@playwright/test";

async function begin(page: Page, title: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "自定义选题" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill(title);
  await page.getByRole("button", { name: "进入工作区" }).click();
  await expect(page.getByRole("textbox", { name: "编辑板" })).toBeVisible();
}

test("keeps the same manuscript through archiving and subsequent edits", async ({ page }) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await begin(page, "一段闲暇");
  const id = new URL(page.url()).searchParams.get("id");
  await page.getByRole("textbox", { name: "编辑板" }).fill("周末没有清单。");
  await expect(button("转为文章")).toHaveCount(0);
  await expect(page.getByLabel("文章标题")).toBeEditable();
  const body = page.getByRole("textbox", { name: "编辑板" });
  expect(new URL(page.url()).searchParams.get("id")).toBe(id);
  await expect(page.getByText(/最近编辑|本地工作区/)).toHaveCount(0);
  await page.getByRole("link", { name: "← 写作工作区" }).click();
  const entry = page.getByRole("link", { name: /一段闲暇.*写作中/ });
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
  await expect(page.getByText(/已发布|未发布/)).toHaveCount(0);
  await row.click();
  const archived = page.getByRole("textbox", { name: "正文" });
  await expect(archived).toHaveText("周末没有清单。");
  await expect(button("删除稿件")).toHaveCount(0);
  await page.getByLabel("文章标题").fill("周末随笔");
  await archived.fill("修订后的文字");
  await button("保存修改").click();
  await expect(page).toHaveURL(/view=archive$/);
  await page.getByRole("link", { name: /周末随笔/ }).click();
  await expect(archived).toHaveText("修订后的文字");
  expect(new URL(page.url()).searchParams.get("id")).toBe(id);
});

test("keeps unsaved input on a failed save and retries before archiving", async ({ page }) => {
  await begin(page, "暂时断网");
  const board = page.getByRole("textbox", { name: "编辑板" });
  await page.route("**/*", route => route.request().method() === "POST"
    ? route.abort() : route.continue());
  await board.fill("不能丢失的文字");
  await page.getByRole("button", { name: "归档文章" }).click();
  await expect(page.getByRole("button", { name: "重试保存" })).toBeVisible();
  await expect(board).toHaveText("不能丢失的文字");
  await page.unrouteAll();
  await page.getByRole("button", { name: "重试保存" }).click();
  await expect(page.getByRole("status")).toHaveText("已自动保存");
  await page.getByRole("button", { name: "归档文章" }).click();
  await page.getByRole("link", { name: /暂时断网/ }).click();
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
  const board = page.getByRole("textbox", { name: "编辑板" });
  await expect(page.getByText(/手动搜/)).toHaveCount(0);
  await choose(0);
  await expect(board).not.toContainText(questions[0].question);
  await expect(button("群体")).toHaveAttribute("aria-pressed", "true");
  expect(inputs).toHaveLength(0);
  await button("群体").click();
  await button("编辑词库").click();
  await page.getByRole("dialog").getByLabel("检索词").fill("社群、关系");
  await button("确认").click();
  await button("查找章节").click();
  const result = page.getByText("群体关系", { exact: true });
  await button("收起资料").click();
  await expect(page.getByRole("textbox", { name: "编辑板" })).toBeVisible();
  await button("查找资料").click();
  await expect(result).toBeVisible();
  expect(inputs).toEqual([["社群", "关系"]]);
  await button("换一批章节").click();
  await expect.poll(() => inputs.length).toBe(2);
  await choose(1);
  pending.resolve();
  await expect(button("群体")).toBeVisible();
  await expect(result).toHaveCount(0);
  await expect(board).not.toContainText(questions[1].question);
  await button("加入正文").click();
  await expect(board).toContainText(questions[1].question);
  await choose(0);
  await expect(result).toBeVisible();
  await choose(0);
  await expect(result).toHaveCount(0);
  await choose(0);
  await expect(result).toBeVisible();
  expect(inputs).toHaveLength(2);
  await expect(board).not.toContainText(questions[0].question);
  await button("加入正文").click();
  await expect(board).toContainText(questions[0].question);
  for (const tab of ["同步划线", "素材库"]) {
    await button(tab).click();
    await expect(button("自拟")).toHaveCount(0);
  }
  await board.press("ControlOrMeta+End");
  await page.keyboard.insertText("保留这段笔记");
  await button("研究取材").click();
  page.once("dialog", dialog => dialog.accept());
  await button("编辑词库").click();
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
  await button("自拟").click();
  const form = page.getByRole("dialog");
  await form.getByLabel("研究问题").fill("什么改变了城市生活？");
  await form.getByLabel("研究方向").fill("历史学");
  await form.getByLabel("检索词").fill("城市、地铁、住房、交通、邻里、花园");
  await button("添加到侧栏").click();
  await expect(page.getByRole("textbox", { name: "编辑板" })).not.toContainText("什么改变了城市生活？");
  await button("花园").click();
  await expect(button("取消替换")).toBeVisible();
  await button("城市").click();
  await expect(button("花园")).toHaveAttribute("aria-pressed", "true");
  await button("加入正文").click();
  await page.route("**/research", route => route.fulfill({ json: { results: [], exhausted: true } }));
  const request = page.waitForRequest(r => r.url().endsWith("/research"));
  await button("查找章节").click();
  expect((await request).postDataJSON().keywords).toEqual(["花园", "地铁", "住房", "交通", "邻里"]);
  await expect(page.getByText("已自动保存")).toBeVisible();
  await page.reload();
  await button("查找资料").click();
  await expect(button("城市")).toHaveAttribute("aria-pressed", "true");
  await expect(button("花园")).toHaveAttribute("aria-pressed", "false");
});

test("keeps research actions fixed and scopes settings to question generation", async ({ page }) => {
  await begin(page, "为什么在图书馆更容易专注？");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const calls: Record<string, unknown>[] = [];
  const release = Promise.withResolvers<void>();
  await page.route("**/research", async route => {
    const input = route.request().postDataJSON();
    calls.push(input);
    if (input.task === "fields") return route.fulfill({ json: { fields: ["认知科学", "行为科学"] } });
    if (input.task === "P01") return route.fulfill({ json: {
      questions: ["陌生人在场有何影响？", "如何保持专注？", "如何形成习惯？"].map(question =>
        ({ question: input.directions ? "新" + question : question, direction: "心理学" })),
    } });
    if (input.task === "P02") return route.fulfill({ json: { keywords: ["注意力", "共同在场"] } });
    await release.promise;
    return route.fulfill({ json: { results: Array.from({ length: 3 }, (_, i) => ({
      title: "样书" + i, paths: [["上篇", "第一章"], ["第二章"], ["第三章"]],
    })), cache: {}, exhausted: false } });
  });
  const positions = () => page.locator(".question-head button:visible,.question-foot button:visible").evaluateAll(nodes =>
    nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    }));
  await button("查找资料").click();
  await expect(page.locator(".question-toggle")).toHaveCount(3);
  expect(calls[0]).toMatchObject({ task: "P01", topic: "为什么在图书馆更容易专注？" });
  await expect(button("查找章节")).toBeDisabled();
  const initial = await positions();
  expect(initial).toHaveLength(4);
  await page.locator(".question-toggle").first().click();
  await button("查找章节").click();
  await expect(button("取消请求")).toBeVisible();
  expect(await positions()).toEqual(initial);
  release.resolve();
  await expect(button("换一批章节")).toBeVisible();
  await button("加入正文").click();
  await page.locator(".research-scroll:visible").evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await positions()).toEqual(initial);
  await button("生成问题").click();
  const settings = await positions();
  await button("认知科学").click();
  await page.getByLabel("自定义领域").fill("教育学");
  await button("添加").click();
  await page.getByLabel("选题背景").fill("比较两种公共空间");
  expect(await positions()).toEqual(settings);
  await button("取消").click();
  expect(await positions()).toEqual(initial);
  await button("生成问题").click();
  await expect(button("认知科学")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("选题背景")).toHaveValue("");
  await button("认知科学").click();
  await page.getByLabel("自定义领域").fill("教育学");
  await button("添加").click();
  await page.getByLabel("选题背景").fill("比较两种公共空间");
  await button("生成新问题").click();
  await expect(page.getByText("生成范围 · 认知科学、教育学")).toBeVisible();
  expect(calls.filter(q => q.task === "fields")).toEqual([{ task: "fields", topic: "为什么在图书馆更容易专注？" }]);
  expect(calls.at(-1)).toMatchObject({ task: "P01", background: "比较两种公共空间", directions: ["认知科学", "教育学"] });
  await expect(page.getByLabel("编辑板")).toContainText("陌生人在场有何影响？");
  expect(await positions()).toEqual(initial);
  await page.setViewportSize({ width: 390, height: 740 });
  const mobile = await positions();
  await page.locator(".question-toggle").last().click();
  await button("查找章节").click();
  await expect(button("换一批章节")).toBeVisible();
  expect(await positions()).toEqual(mobile);
  expect(await page.locator(".resources").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
