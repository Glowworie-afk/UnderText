// Source mappings adapted from ourongxing/newsnow a9e1fc0 (docs/NEWSNOW-LICENSE.txt).
import { z } from "zod";

export const feeds = {
  weibo: "https://weibo.com/ajax/side/hotSearch",
  zhihu: "https://www.zhihu.com/api/v3/feed/topstory/hot-list-web?limit=20&desktop=true",
  bilibili: "https://s.search.bilibili.com/main/hotword?limit=30",
  douban: "https://m.douban.com/rexxar/api/v2/subject/recent_hot/movie",
};
export type Feed = keyof typeof feeds;
const text = z.string().trim().min(1).max(300);
const trend = z.object({ word: text, realpos: z.number().int().positive(), is_ad: z.literal(0).optional() });
const movie = z.object({ id: z.string().regex(/^\d+$/), title: text, card_subtitle: z.string().optional() });
const search = z.object({ keyword: text, show_name: text.optional() });
const question = z.object({ target: z.object({
  title_area: z.object({ text }), link: z.object({ url: z.string() }),
  excerpt_area: z.object({ text: z.string() }).optional(),
}) });

function item(source: Feed, raw: unknown) {
  if (source === "weibo") {
    const { word, realpos } = trend.parse(raw);
    return { externalKey: word, title: word, rank: realpos,
      url: "https://s.weibo.com/weibo?q=" + encodeURIComponent(word) };
  }
  if (source === "bilibili") {
    const { keyword, show_name } = search.parse(raw);
    return { externalKey: keyword, title: show_name || keyword, detail: "热搜词 · " + keyword,
      url: "https://search.bilibili.com/all?keyword=" + encodeURIComponent(keyword) };
  }
  if (source === "douban") {
    const film = movie.parse(raw);
    return { externalKey: film.id, title: film.title, detail: film.card_subtitle,
      url: "https://movie.douban.com/subject/" + film.id };
  }
  const { target } = question.parse(raw);
  const id = /^https:\/\/(?:www\.)?zhihu\.com\/question\/(\d+)/.exec(target.link.url)?.[1];
  if (id) return { externalKey: id, title: target.title_area.text, detail: target.excerpt_area?.text,
    url: "https://www.zhihu.com/question/" + id };
}

export function parseFeed(source: Feed, data: unknown) {
  if (source === "weibo") data = z.object({ data: z.unknown() }).parse(data).data;
  const key = { weibo: "realtime", zhihu: "data", bilibili: "list", douban: "items" }[source];
  const rows = z.array(z.unknown()).max(100).parse(z.record(z.string(), z.unknown()).parse(data)[key]);
  const seen = new Set<string>();
  return rows.flatMap((raw, index) => {
    let entry;
    try { entry = item(source, raw); } catch { return []; }
    if (!entry || seen.has(entry.externalKey)) return [];
    seen.add(entry.externalKey);
    return [{ rank: index + 1, ...entry, source, detail: entry.detail?.slice(0, 500) || null }];
  });
}

export async function fetchFeed(source: Feed) {
  const response = await fetch(feeds[source], {
    signal: AbortSignal.timeout(12000), cache: "no-store", redirect: "error",
    headers: source === "weibo" ? { Referer: "https://weibo.com/", "User-Agent": "Mozilla/5.0" }
      : source === "douban" ? { Referer: "https://movie.douban.com/" } : {},
  });
  if (!response.ok) throw Error("Board unavailable");
  const rows = parseFeed(source, await response.json());
  if (!rows.length) throw Error("Empty board");
  return rows;
}
