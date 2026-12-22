import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { feeds } from "../discovery/boards";

const parser = new XMLParser({ parseTagValue: false, isArray: name => name === "item" });
const item = z.object({ title: z.string(), link: z.string(), description: z.string().optional() });
export type Source = { title: string; url: string; excerpt: string };
export type Background = { sources: Source[]; notice: string };

function clean(value: string) {
  return value.replace(/<[^>]*>/g, " ").replace(/&nbsp;|\s+/g, " ").trim();
}

export function parseResults(xml: string): Source[] {
  if (xml.length > 2_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) return [];
  const items = parser.parse(xml)?.rss?.channel?.item;
  if (!Array.isArray(items)) return [];
  return items.flatMap(raw => {
    const row = item.safeParse(raw);
    if (!row.success || !URL.canParse(row.data.link)) return [];
    const url = new URL(row.data.link);
    if (url.protocol !== "https:" || url.username || url.password) return [];
    const title = clean(row.data.title).slice(0, 120);
    const description = clean(row.data.description || "");
    const excerpt = description.startsWith(title.split(" - ")[0]) ? "" : description.slice(0, 160);
    return title ? [{ title, url: url.href, excerpt }] : [];
  });
}

export async function lookup(topic: { source: string; title: string }, signal: AbortSignal): Promise<Background> {
  if (!Object.hasOwn(feeds, topic.source)) return { sources: [], notice: "自定义选题仅使用本地背景。" };
  if (process.env.UNDERTEXT_OFFLINE === "1") return { sources: [], notice: "离线模式，已跳过联网检索。" };
  if (process.env.UNDERTEXT_NEWS_DISABLED === "1") return { sources: [], notice: "已暂停新闻检索，使用本地背景。" };
  const title = topic.title.trim();
  const query = encodeURIComponent(title);
  // Overlapping pairs preserve unfamiliar Chinese names that word segmenters split.
  const pairs = new Set([...title.toLowerCase().matchAll(/(?=([\p{L}\p{N}]{2}))/gu)].map(m => m[1]));
  const urls = [
    "https://news.google.com/rss/search?hl=zh-CN&gl=CN&ceid=CN:zh-Hans&q=" + query,
    "https://www.bing.com/search?format=rss&setlang=zh-hans&mkt=zh-CN&q=" + query,
  ];
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(8500)]);
  const pages = await Promise.allSettled(urls.map(async url => {
    const res = await fetch(url, { signal: timeout, redirect: "error", cache: "no-store" });
    if (!res.ok) throw Error("Search unavailable");
    return parseResults(await res.text());
  }));
  signal.throwIfAborted();
  const matches = pages.flatMap(page => page.status === "fulfilled" ? page.value : [])
    .map(source => {
      const text = (source.title + source.excerpt).toLowerCase();
      const score = text.includes(title.toLowerCase()) ? pairs.size + 1 :
        [...pairs].filter(pair => text.includes(pair)).length;
      return { source, score };
    }).filter(m => m.score >= Math.max(1, Math.ceil(pairs.size / 4)))
    .sort((a, b) => b.score - a.score);
  // A recurring subject may identify a work without verifying the specific event.
  const subject = title.match(/^([\p{Script=Han}]{2,4})被/u)?.[1];
  const sources: Source[] = [];
  for (const { source } of matches) {
    if (sources.some(s => s.url === source.url || s.title.split(" - ")[0] === source.title.split(" - ")[0])) continue;
    sources.push(source);
    if (sources.length === 4) break;
  }
  if (!sources.length && subject) {
    const related = pages.flatMap(page => page.status === "fulfilled" ? page.value : [])
      .filter(s => s.title.includes(subject));
    if (new Set(related.map(s => s.title.split(" - ")[0])).size >= 2)
      return { sources: related.slice(0, 2), notice: "仅匹配到同名主体，不能证实标题中的情节或身份。" };
  }
  return { sources, notice: sources.length ? "以下为搜索标题或摘要，尚未核实。" :
    pages.every(p => p.status === "rejected") ? "联网检索失败，继续使用已有信息。" : "未找到匹配来源，继续使用已有信息。" };
}
