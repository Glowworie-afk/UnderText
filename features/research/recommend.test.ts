import { afterEach, expect, test, vi } from "vitest";
import { ask, localModel, ModelError, type Generate } from "./model";
import { requestSchema, research, type Batch } from "./recommend";

const signal = new AbortController().signal;
const focus = { direction: "社会学", question: "人们为什么加入社群？" };
const query = { task: "recommend" as const, ...focus, keywords: ["社群"] };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function mockBooks() {
  vi.stubEnv("WEREAD_API_KEY", "test-only");
  vi.stubEnv("UNDERTEXT_OFFLINE", "0");
  const searches: number[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.api_name === "/store/search") {
      searches.push(body.maxIdx);
      const books = (body.maxIdx ? [4, 5] : [1, 2, 3, 4]).map(i => ({
        bookInfo: { bookId: String(i), title: "书" + i }, searchIdx: i,
      }));
      return Response.json({ results: [{ books }], hasMore: !body.maxIdx });
    }
    return Response.json({ bookId: body.bookId, chapters: [
      { chapterUid: 1, title: "上篇", level: 1 }, { chapterUid: 2, title: "第一章", level: 2 },
      { chapterUid: 3, title: "社群", level: 3 },
    ] });
  });
  return searches;
}

test("restricts input and output, deduplicates terms and sends only the active focus", async () => {
  expect(requestSchema.safeParse({ ...query, highlights: [] }).success).toBe(false);
  const generate = vi.fn(async () => ({ keywords: ["社群", " 社群 "] }));
  expect(await research({ task: "P02", ...focus }, generate, signal)).toEqual({ keywords: ["社群"] });
  expect(generate).toHaveBeenCalledWith("P02", focus);
  await expect(research(queryWithTopic(), async () => ({ questions: [], extra: true }), signal)).rejects.toThrow(ModelError);
});

function queryWithTopic() { return { task: "P01" as const, topic: "加入社群", background: "" }; }

test("uses remaining books before paging, skips repeated IDs and rebuilds paths", async () => {
  const searches = mockBooks();
  const generate: Generate = async (task, data) => {
    const { books } = data as { books: { bookId: string }[] };
    return task === "P03" ? { bookIds: books.map(b => b.bookId) }
      : { selections: [{ bookId: books[0].bookId, chapterUids: ["3"] }] };
  };
  const next = (prev?: Batch) => research({ ...query, cache: prev?.cache }, generate, signal) as Promise<Batch>;
  const first = await next();
  expect(first.results.map(b => b.title)).toEqual(["书1", "书2", "书3"]);
  expect(first.results[0].paths).toEqual([["上篇", "第一章", "社群"]]);
  const second = await next(first);
  expect(second.results.map(b => b.title)).toEqual(["书4"]);
  expect(searches).toEqual([0]);
  const third = await next(second);
  expect(searches).toEqual([0, 4]);
  expect(third.results.map(b => b.title)).toEqual(["书5"]);
  expect(third.exhausted).toBe(true);
});

test.each([["fake", "1", "1"], ["1", "2", "1"], ["1", "1", "fake"]])(
  "rejects invented or swapped IDs %s %s %s", async (rank, bookId, uid) => {
    mockBooks();
    await expect(research(query, async task => task === "P03" ? { bookIds: [rank] } :
      { selections: [{ bookId, chapterUids: [uid] }] }, signal)).rejects.toThrow(ModelError);
  });

test("uses the SDK with a local model only and no paid fallback", async () => {
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith("/api/show") ? { details: {} } : {
    id: "test", created: 123, model: "local", choices: [{ index: 0, finish_reason: "stop",
      message: { role: "assistant", content: JSON.stringify({ questions: [focus] }) } }],
  }));
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("OLLAMA_MODEL", "");
  await expect(localModel(signal)).rejects.toThrow(ModelError);
  expect(fetcher).not.toHaveBeenCalled();
  vi.stubEnv("OLLAMA_MODEL", "local");
  expect(await research(queryWithTopic(), await localModel(signal), signal)).toEqual({ questions: [focus] });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    "http://127.0.0.1:11434/api/show", "http://127.0.0.1:11434/v1/chat/completions",
  ]);
});

test("retries an empty title-only suggestion once without adding invented background", async () => {
  const generate = vi.fn().mockResolvedValue({ questions: [] }).mockResolvedValueOnce({ questions: [] })
    .mockResolvedValueOnce({ questions: [focus] });
  expect(await research(queryWithTopic(), generate, signal)).toEqual({ questions: [focus] });
  expect(generate.mock.calls[1][1]).toMatchObject({ topic: "加入社群", background: "" });
  expect(await research(queryWithTopic(), generate, signal)).toEqual({ questions: [] });
  expect(generate).toHaveBeenCalledTimes(4);
});

test("constrains the local model to the requested book and chapter fields", async () => {
  vi.stubEnv("OLLAMA_MODEL", "local");
  const formats: string[] = [];
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/api/show")) return Response.json({ details: {} });
    const format = JSON.parse(String(init.body)).response_format;
    const field = format.json_schema.name === "P03" ? "bookIds" : "selections";
    expect(format.type).toBe("json_schema");
    expect(format.json_schema.schema.required).toEqual([field]);
    const items = format.json_schema.schema.properties[field].items;
    if (field === "bookIds") expect(new Set(items.enum)).toEqual(new Set(["001", "32"]));
    else {
      expect(items.properties.bookId.const).toBe("001");
      expect(new Set(items.properties.chapterUids.items.enum)).toEqual(new Set(["02", "3"]));
    }
    formats.push(field);
    return Response.json({ choices: [{ index: 0, finish_reason: "stop",
      message: { role: "assistant", content: JSON.stringify({ [field]: [] }) } }] });
  });
  vi.stubGlobal("fetch", fetcher);
  const generate = await localModel(signal);
  await ask(generate, "P03", { books: [{ bookId: "001" }, { bookId: "32" }] });
  await ask(generate, "P04", { books: [{ bookId: "001", chapters: [{ chapterUid: "02" }, { chapterUid: "3" }] }] });
  expect(formats).toEqual(["bookIds", "selections"]);
  await expect(ask(async () => ({ selections: [1] }), "P04", query)).rejects.toThrow("筛选章节");
});

test("keeps only verified matches from mixed recommendations", async () => {
  mockBooks();
  const batch = await research(query, async task => task === "P03" ? { bookIds: ["fake", "1"] } :
    { selections: [{ bookId: "1", chapterUids: ["explanation", "3"] }] }, signal) as Batch;
  expect(batch.results).toEqual([{ title: "书1", paths: [["上篇", "第一章", "社群"]] }]);
});

test("keeps custom fields on retry and excludes previous suggestions", async () => {
  const context = { directions: ["哲学", "历史学"], previous: [focus.question] };
  const input = requestSchema.parse({ ...queryWithTopic(), ...context });
  const fresh = { direction: "历史学", question: "社群的组织方式如何演变？" };
  const generate = vi.fn().mockResolvedValueOnce({ questions: [] }).mockResolvedValue({ questions: [focus, fresh] });
  expect(await research(input, generate, signal)).toEqual({ questions: [fresh] });
  for (const call of generate.mock.calls) expect(call[1]).toMatchObject(context);
  expect(requestSchema.safeParse({ ...input, directions: [" "] }).success).toBe(false);
});

test("recommends fields from the title alone and rejects invalid model output", async () => {
  const input = { task: "fields" as const, topic: "图书馆与注意力" };
  const generate = vi.fn().mockResolvedValue({ fields: ["心理学", "环境设计", "心理学"] });
  expect(await research(input, generate, signal)).toEqual({ fields: ["心理学", "环境设计"] });
  expect(generate).toHaveBeenCalledWith("fields", { topic: input.topic });
  expect(requestSchema.safeParse({ ...input, background: "隐私" }).success).toBe(false);
  await expect(research(input, async () => ({ fields: [" "] }), signal)).rejects.toThrow(ModelError);
});
