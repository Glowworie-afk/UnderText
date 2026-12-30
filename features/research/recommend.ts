import { z } from "zod";
import { chapters, searchBooks, ReadError } from "../weread/client";
import { ask, ModelError, type Generate } from "./model";

const field = z.string().trim().min(1);
const focus = z.strictObject({ direction: field.max(50), question: field.max(200) });
const candidate = z.strictObject({
  bookId: field.max(150), title: field.max(500), category: z.string().max(300), intro: z.string().max(240),
});
const maxSeen = 3000;
const cache = z.strictObject({
  pool: z.array(candidate).max(300), ranked: z.array(candidate).max(6),
  seen: z.array(field.max(150)).max(maxSeen), cursors: z.array(z.int().nonnegative().nullable()).max(5),
});
export type Cache = z.infer<typeof cache>;
export const requestSchema = z.discriminatedUnion("task", [
  z.strictObject({ task: z.literal("fields"), topic: field.max(300) }),
  z.strictObject({ task: z.literal("P01"), topic: field.max(300), background: z.string().max(2400).default(""),
    directions: z.array(field.max(50)).max(10).optional(), previous: z.array(field.max(200)).max(5).optional() }),
  focus.extend({ task: z.literal("P02") }),
  focus.extend({ task: z.literal("recommend"), keywords: z.array(field.max(80)).min(1).max(5),
    cache: cache.optional() }),
]);
type Input = z.infer<typeof requestSchema>;
type Book = z.infer<typeof candidate>;
type Pick = { title: string; paths: string[][] };
const unique = <T>(items: T[]) => [...new Set(items)];
function invalid(stage: string): never { throw new ModelError(stage + "没有可核对的标识，请重试。"); }

export function paths(rows: Awaited<ReturnType<typeof chapters>>) {
  const stack: typeof rows = [];
  return rows.map(row => {
    while (stack.length && stack[stack.length - 1].level >= row.level) stack.pop();
    stack.push(row);
    return { chapterUid: row.uid, path: stack.map(c => c.title) };
  });
}

async function select(generate: Generate, query: z.infer<typeof focus> & { keywords: string[] },
  book: Book, rows: ReturnType<typeof paths>, signal: AbortSignal) {
  const selected: string[][] = [];
  for (let i = 0; i < rows.length && selected.length < 3;) {
    signal.throwIfAborted();
    const group: typeof rows = [];
    let size = 0;
    while (i < rows.length && size < 4500) {
      const row = rows[i++];
      group.push(row);
      size += JSON.stringify(row).length;
    }
    const { bookId, title } = book;
    const { selections } = await ask(generate, "P04", { ...query, books: [{ bookId, title, chapters: group }] });
    const choice = selections[0];
    if (!choice) continue;
    if (choice.bookId !== bookId) invalid("筛选章节时");
    const matches = unique(choice.chapterUids).flatMap(uid => group.find(c => c.chapterUid === uid) ?? []);
    if (!matches.length) invalid("筛选章节时");
    selected.push(...matches.map(c => c.path));
  }
  return selected.slice(0, 3);
}

export async function research(input: Input, generate: Generate, signal: AbortSignal) {
  if (input.task === "fields") {
    const { fields } = await ask(generate, "fields", { topic: input.topic });
    return { fields: unique(fields) };
  }
  if (input.task === "P01") {
    const { topic, task, ...context } = input;
    let { questions } = await ask(generate, task, { topic, ...context });
    if (!questions.length && /[\p{L}\p{N}]/u.test(topic)) {
      signal.throwIfAborted();
      ({ questions } = await ask(generate, "P01", { topic, ...context, focus: "只从标题措辞切入，提出一个可核实或可分析的问题。" }));
    }
    return { questions: questions.filter((q, i) => !input.previous?.includes(q.question) && questions.findIndex(p => p.question === q.question) === i) };
  }
  const { direction, question } = input;
  if (input.task === "P02") {
    const { keywords } = await ask(generate, "P02", { direction, question });
    return { keywords: unique(keywords) };
  }
  const keywords = unique(input.keywords);
  const query = { direction, question, keywords };
  const state: Cache = input.cache ? structuredClone(input.cache) :
    { pool: [], ranked: [], seen: [], cursors: keywords.map(() => 0) };
  if (state.cursors.length !== keywords.length) throw new ModelError("检索词已变化，请重新搜索。");
  if (!state.ranked.length) {
    if (!state.pool.length) {
      const known = new Set(state.seen);
      const pages = await Promise.all(keywords.map((term, i) => {
        const cursor = state.cursors[i];
        return cursor === null ? null : searchBooks(term, cursor, signal);
      }));
      state.cursors = pages.map(page => page?.next ?? null);
      // Interleave terms so the first keyword cannot monopolize the shortlist.
      const length = Math.max(...pages.map(page => page?.books.length ?? 0));
      for (let i = 0; i < length; i++) for (const page of pages) {
        const b = page?.books[i];
        if (known.size >= maxSeen || !b || b.soldout || known.has(b.id)) continue;
        known.add(b.id);
        state.pool.push({ bookId: b.id, title: b.title, intro: b.intro ?? "", category: b.category ?? "" });
      }
      state.seen = [...known];
    }
    const books = state.pool.splice(0, 20);
    if (books.length) {
      const { bookIds } = await ask(generate, "P03", { ...query, books });
      state.ranked = unique(bookIds).flatMap(id => books.find(b => b.bookId === id) ?? []);
      if (bookIds.length && !state.ranked.length) invalid("筛选书籍时");
    }
  }
  const results: Pick[] = [];
  while (state.ranked.length && results.length < 3) {
    signal.throwIfAborted();
    const book = state.ranked.shift()!;
    let catalog;
    try { catalog = await chapters(book.bookId, signal); }
    catch (e) {
      if (e instanceof ReadError) throw e;
      throw new ReadError("读取微信读书目录失败，请重试。");
    }
    const matches = await select(generate, query, book, paths(catalog), signal);
    if (matches.length) results.push({ title: book.title, paths: matches });
  }
  const exhausted = !state.pool.length && !state.ranked.length &&
    (state.seen.length >= maxSeen || state.cursors.every(c => c === null));
  return { results, cache: cache.parse(state), exhausted };
}
export type Batch = Extract<Awaited<ReturnType<typeof research>>, { results: Pick[] }>;
