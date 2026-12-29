import { z } from "zod";

const id = z.union([z.string().trim().min(1).max(150), z.int().nonnegative()]).transform(String);
const text = z.string().trim().min(1);
const more = z.union([z.literal(0), z.literal(1), z.boolean()]).optional();
const chapter = z.object({ chapterUid: id, title: z.string(), level: z.number().int().optional() });
const book = z.object({
  bookId: id, title: text, intro: z.string().nullish(), category: z.string().nullish(), author: z.string().nullish(), newRating: z.number().nullish(),
  readerLink: z.string().nullish(), deepLink: z.string().nullish(), soldout: z.number().optional(),
});
const page = z.object({ hasMore: more, results: z.array(z.object({
  books: z.array(z.object({ searchIdx: z.int().nonnegative(), bookInfo: book })).optional(),
})) });
const notebooks = z.object({ hasMore: more, books: z.array(z.object({
  bookId: id, sort: z.int(), noteCount: z.int(), book: z.object({ title: text }).optional(),
})) });
const marks = z.object({
  book: z.object({ bookId: id.optional(), title: text.optional() }).optional(),
  chapters: z.array(chapter).nullish(),
  updated: z.array(z.object({ bookId: id, bookmarkId: id, chapterUid: id, createTime: z.int(),
    markText: z.string(), type: z.number().optional() })),
});

export class ReadError extends Error {}

async function request(api_name: "/store/search" | "/book/chapterinfo" | "/user/notebooks" | "/book/bookmarklist",
  params: Record<string, string | number>, signal?: AbortSignal) {
  const key = process.env.WEREAD_API_KEY?.trim();
  if (!key || process.env.UNDERTEXT_OFFLINE === "1")
    throw new ReadError("微信读书未配置或已启用离线模式。请检查本地配置。");
  const response = await fetch("https://i.weread.qq.com/api/agent/gateway", {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ api_name, skill_version: "1.0.7", ...params }),
  });
  if (!response.ok) throw new ReadError("微信读书请求失败，请检查授权或稍后重试。");
  const data = await response.json();
  if (data.upgrade_info) throw new ReadError("微信读书接口有版本更新，请检查兼容性后重试。");
  if (data.errcode) throw new ReadError("微信读书未返回数据，请检查授权或稍后重试。");
  return data;
}

function safeLink(value?: string | null) {
  if (!value || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.origin === "https://weread.qq.com" && !url.username && !url.password) return url.href;
}

export async function searchBooks(input: string, cursor = 0, signal?: AbortSignal) {
  const keyword = text.max(100).parse(input);
  const maxIdx = z.int().nonnegative().parse(cursor);
  const data = page.parse(await request("/store/search", {
    keyword, maxIdx, scope: 10, context: "查找电子书：" + keyword,
  }, signal));
  const rows = data.results.flatMap(group => group.books ?? []);
  const next = rows.at(-1)?.searchIdx;
  const books = rows.map(({ bookInfo: b }) => ({
    id: b.bookId, title: b.title, intro: b.intro?.slice(0, 240), category: b.category, author: b.author, rating: b.newRating, soldout: b.soldout === 1,
    reader: safeLink(b.readerLink), detail: safeLink(b.deepLink),
  }));
  return { books: [...new Map(books.map(b => [b.id, b])).values()],
    next: data.hasMore && next !== undefined && next > maxIdx ? next : undefined };
}

export async function chapters(input: string, signal?: AbortSignal) {
  const bookId = id.parse(input);
  const data = z.object({ bookId: id, chapters: z.array(chapter) })
    .parse(await request("/book/chapterinfo", { bookId }, signal));
  if (bookId !== data.bookId) throw new ReadError("目录与书籍不匹配，请重新选择。");
  return data.chapters.filter(c => c.title.trim()).map(c => ({
    uid: c.chapterUid, title: c.title, level: Math.max(c.level ?? 1, 1),
  }));
}

export type Reading = { key: string; bookTitle: string; chapter: string; excerpt: string; highlightedAt: number };

export async function recentHighlights(days: number, now = new Date()) {
  if (days !== 3 && days !== 7) throw new ReadError("请选择近 3 天或近 7 天。");
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const since = start.getTime() / 1000;
  const books = new Map<string, string>();
  let latest = 0;
  let lastSort: number | undefined;
  let partial = false;
  for (let i = 0; i < 10; i++) {
    const batch = notebooks.parse(await request("/user/notebooks", lastSort === undefined
      ? { count: 50 } : { count: 50, lastSort }));
    for (const b of batch.books) {
      latest = Math.max(latest, b.sort);
      if (b.sort >= since && b.noteCount) books.set(b.bookId, b.book?.title ?? "");
    }
    const next = batch.books.at(-1)?.sort;
    if (!batch.hasMore || (next !== undefined && next < since)) break;
    if (!next || (lastSort !== undefined && next >= lastSort) || i === 9) { partial = true; break; }
    lastSort = next;
  }
  const result = await readHighlights(books, since, now);
  return { latest, rows: result.rows, partial: partial || result.partial };
}

export async function highlightPage(cursor?: number) {
  const lastSort = z.int().nonnegative().optional().parse(cursor);
  const page = notebooks.parse(await request("/user/notebooks",
    lastSort === undefined ? { count: 9 } : { count: 9, lastSort }));
  const next = page.books.at(-1)?.sort;
  const stalled = !!page.hasMore && (!next || (lastSort !== undefined && next >= lastSort));
  const books = new Map(page.books.filter(b => b.noteCount > 0).map(b => [b.bookId, b.book?.title ?? ""]));
  const result = await readHighlights(books, 0, new Date());
  return { rows: result.rows, partial: stalled || result.partial, next: page.hasMore && !stalled ? next : undefined };
}

async function readHighlights(books: Map<string, string>, since: number, now: Date) {
  let partial = false;
  const found = new Map<string, Reading>();
  let succeeded = 0;
  const entries = [...books];
  for (let i = 0; i < entries.length; i += 3) {
    await Promise.all(entries.slice(i, i + 3).map(async ([bookId, fallback]) => {
      try {
        const data = marks.parse(await request("/book/bookmarklist", { bookId }));
        if (data.book?.bookId && data.book.bookId !== bookId) throw Error();
        const titles = new Map(data.chapters?.map(c => [c.chapterUid, c.title]));
        for (const mark of data.updated) {
          if (mark.bookId !== bookId || mark.type === 0 || mark.createTime < since ||
            mark.createTime > now.getTime() / 1000 || !mark.markText.trim()) continue;
          const key = JSON.stringify([bookId, mark.bookmarkId]);
          found.set(key, { key, bookTitle: data.book?.title || fallback, chapter: titles.get(mark.chapterUid) || "",
            excerpt: mark.markText, highlightedAt: mark.createTime });
        }
        succeeded++;
      } catch (error) {
        if (error instanceof ReadError) throw error;
        partial = true;
      }
    }));
  }
  if (books.size && !succeeded) throw new ReadError("未能读取划线，请稍后重试。");
  return { rows: [...found.values()].sort((a, b) => b.highlightedAt - a.highlightedAt), partial };
}
