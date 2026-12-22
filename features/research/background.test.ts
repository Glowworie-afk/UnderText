import { afterEach, expect, it, vi } from "vitest";
import { lookup, parseResults } from "./background";

const signal = new AbortController().signal;
const topic = { source: "bilibili", title: "月球探测" };
const sample = (title: string, url: string) =>
  `<item><title>${title}</title><link>${url}</link><description>&lt;b&gt;轨道&lt;/b&gt;</description></item>`;
const xml = `<rss><channel>${sample("月球探测", "https://example.org/news")}${sample("无关", "https://example.org/other")}${sample("月球探测", "javascript:alert(1)")}</channel></rss>`;
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("never searches manual titles or offline topics", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await lookup({ ...topic, source: "manual" }, signal);
  vi.stubEnv("UNDERTEXT_OFFLINE", "1");
  await lookup(topic, signal);
  vi.stubEnv("UNDERTEXT_OFFLINE", "0");
  vi.stubEnv("UNDERTEXT_NEWS_DISABLED", "1");
  await lookup(topic, signal);
  expect(fetcher).not.toHaveBeenCalled();
});

it("keeps only relevant distinct https sources and tolerates a failed feed", async () => {
  vi.stubEnv("UNDERTEXT_OFFLINE", "0");
  const fetcher = vi.fn(async () => new Response(xml));
  vi.stubGlobal("fetch", fetcher);
  const expected = [{ title: "月球探测", url: "https://example.org/news", excerpt: "轨道" }];
  expect((await lookup(topic, signal)).sources).toEqual(expected);
  fetcher.mockRejectedValueOnce(Error());
  expect((await lookup(topic, signal)).sources).toEqual(expected);
  fetcher.mockRejectedValue(Error());
  expect((await lookup(topic, signal)).sources).toEqual([]);
  expect(parseResults("<!DOCTYPE rss>" + xml)).toEqual([]);
});

it("sends only the public title to the two news providers", async () => {
  vi.stubEnv("UNDERTEXT_OFFLINE", "0");
  vi.stubEnv("UNDERTEXT_NEWS_DISABLED", "0");
  const fetcher = vi.fn<typeof fetch>().mockRejectedValue(Error("offline"));
  vi.stubGlobal("fetch", fetcher);
  const record = { ...topic, background: "私密备注", content: "私人草稿", highlights: ["划线"] };
  const result = await lookup(record, signal);
  expect(result.sources).toEqual([]);
  expect(fetcher.mock.calls.map(([url, options]) => {
    const target = new URL(String(url));
    expect(target.searchParams.get("q")).toBe(topic.title);
    expect(options?.body).toBeUndefined();
    expect(decodeURIComponent(String(url)) + JSON.stringify(options)).not.toMatch(/私密备注|私人草稿|划线/);
    return target.origin;
  })).toEqual(["https://news.google.com", "https://www.bing.com"]);
});
