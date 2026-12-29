import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { highlightPage, chapters, recentHighlights, searchBooks } from "./client";

const fetcher = vi.fn();
beforeEach(() => {
  vi.stubEnv("WEREAD_API_KEY", "test-only");
  vi.stubEnv("UNDERTEXT_OFFLINE", "0");
  vi.stubGlobal("fetch", fetcher.mockReset());
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
function reply(payload: unknown) { fetcher.mockResolvedValueOnce(Response.json(payload)); }
const params = (index: number) => JSON.parse(fetcher.mock.calls[index][1].body);

it("keeps one result per ID, passes cursors and rejects unsafe links", async () => {
  const entry = { searchIdx: 3, bookInfo: { bookId: "a", title: "测试", readerLink: "https://weread.qq.com.example.org/read" } };
  reply({ results: [{ scope: 17, books: [entry, entry] }], hasMore: 1 });
  const page = await searchBooks("测试", 2);
  expect(page.books).toHaveLength(1);
  expect(page.books[0].reader).toBeUndefined();
  expect(page.next).toBe(3);
  expect(params(0)).toMatchObject({ scope: 10, maxIdx: 2, keyword: "测试", skill_version: "1.0.7" });
  expect(params(0)).not.toHaveProperty("params");
});

it("preserves three levels and rejects another book's catalog", async () => {
  const data = { bookId: "a", chapters: [1, 2, 3].map(level => ({ chapterUid: level, title: "目录", level })) };
  reply(data);
  reply(data);
  expect((await chapters("a")).map(c => c.level)).toEqual([1, 2, 3]);
  await expect(chapters("b")).rejects.toThrow("不匹配");
});

it("rejects the retired today-only filter", async () => {
  await expect(recentHighlights(1)).rejects.toThrow("近 3 天或近 7 天");
});

it.each([3, 7])("uses local midnight for %i calendar days across the Melbourne DST change", async days => {
  const now = new Date(2026, 9, 7, 12);
  const since = new Date(2026, 9, 8 - days).getTime() / 1000;
  const to = now.getTime() / 1000;
  const book = (bookId: string) => ({ bookId, sort: to, noteCount: 4 });
  reply({ books: [book("a")], hasMore: 1 });
  reply({ books: [book("a"), book("b")], hasMore: 1 });
  for (const bookId of ["a", "b"]) {
    const mark = { bookId, bookmarkId: "1", chapterUid: 4, createTime: since, markText: "模拟" };
    reply({ book: { bookId, title: bookId }, chapters: [{ chapterUid: 4, title: "章" + bookId }],
      updated: [mark, mark, { ...mark, createTime: since - 1, bookmarkId: "2" },
        { ...mark, createTime: to + 1, bookmarkId: "3" }, { ...mark, bookId: "other" }] });
  }
  const result = await recentHighlights(days, now);
  expect(params(1).lastSort).toBe(to);
  expect(result.partial).toBe(true);
  expect(result.rows.map(row => row.chapter).sort()).toEqual(["章a", "章b"]);
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it("does not send requests without credentials and allows retry after timeout", async () => {
  vi.stubEnv("WEREAD_API_KEY", "");
  await expect(searchBooks("测试")).rejects.toThrow("未配置");
  expect(fetcher).not.toHaveBeenCalled();
  vi.stubEnv("WEREAD_API_KEY", "test-only");
  fetcher.mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"));
  await expect(searchBooks("测试")).rejects.toMatchObject({ name: "TimeoutError" });
  reply({ results: [] });
  expect((await searchBooks("测试")).books).toEqual([]);
});

it("permits manual search without a model and reports expired authorization", async () => {
  vi.stubEnv("OLLAMA_MODEL", "");
  fetcher.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(searchBooks("测试")).rejects.toThrow("授权");
  reply({ results: [{ books: [{ searchIdx: 1, bookInfo: { bookId: "a", title: "测试" } }] }] });
  expect((await searchBooks("测试")).books[0].title).toBe("测试");
  expect(fetcher.mock.calls.every(([url]) => url === "https://i.weread.qq.com/api/agent/gateway")).toBe(true);
});

it("loads old highlights, detects a stalled cursor and skips bookmarks", async () => {
  const page = { hasMore: 1, books: [{ bookId: "old", sort: 100, noteCount: 2, book: { title: "旧书" } }] };
  const mark = { bookId: "old", bookmarkId: "abc", createTime: 10, chapterUid: 5, markText: "旧划线" };
  reply(page);
  reply({ updated: [mark, mark, { ...mark, type: 0, bookmarkId: "skip" }] });
  const first = await highlightPage();
  expect(first.rows).toHaveLength(1);
  expect(first.rows[0].excerpt).toBe("旧划线");
  expect(first.next).toBe(100);
  reply({ ...page, books: [{ ...page.books[0], noteCount: 0 }] });
  expect(await highlightPage(first.next)).toMatchObject({ partial: true, next: undefined });
  expect(params(2)).toMatchObject({ lastSort: 100 });
});
