"use client";

import { useEffect, useRef, useState } from "react";
import { Bookmark, BookOpen, ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import type { Topic } from "../../features/discovery/store";
import { favorite, openTopic } from "./actions";
import "./discovery.css";

const platforms = [
  ["weibo", "微博", "热搜"], ["bilibili", "B 站", "热搜"],
  ["douban", "豆瓣", "近期热门电影"],
] as const;
const savedPlatforms = [
  ...platforms, ["zhihu", "知乎", "热榜"], ["xiaohongshu", "小红书", "手动添加"],
] as const;
const date = (seconds: number) => new Date(seconds * 1000).toLocaleString("zh-CN", {
  month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});

export default function Discovery({ initial }: { initial: Topic[] }) {
  const [rows, setRows] = useState(initial);
  const [report, setReport] = useState<{ enabled: string[]; failed: string[]; throttled: boolean }>();
  const [source, setSource] = useState("");
  const [hours, setHours] = useState(72);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState<number>();

  const edits = useRef(0);
  async function load(force: boolean) {
    const version = edits.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/discovery" + (force ? "?force" : ""), {
        method: "POST", headers: { "x-undertext": "discovery" },
      });
      if (!response.ok) throw Error("Refresh failed");
      const { rows: fresh, ...status } = await response.json();
      setRows(current => {
        if (version === edits.current) return fresh;
        // A slow refresh must not undo a local bookmark.
        const previous = new Map(current.map(row => [row.id, row]));
        const merged = (fresh as Topic[]).map(row => {
          const old = previous.get(row.id);
          previous.delete(row.id);
          return old ? { ...row, isFavorite: old.isFavorite } : row;
        });
        return [...previous.values(), ...merged];
      });
      setReport(status);
    } catch { setError("更新失败，已保留当前列表。"); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    tick();
    const timer = setInterval(tick, 60000);
    const first = setTimeout(() => load(false), 0);
    const hourly = setInterval(() => load(false), 3600000);
    return () => { clearTimeout(first); clearInterval(timer); clearInterval(hourly); };
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch { setError("操作失败，请刷新后重试。"); }
    finally { edits.current++; setBusy(false); }
  }

  const favoriteCount = rows.filter(r => r.isFavorite).length;
  const beforeSaved = useRef({ source: "", query: "" });
  function toggleSaved() {
    if (saved) {
      setSource(beforeSaved.current.source);
      setQuery(beforeSaved.current.query);
    } else beforeSaved.current = { source, query };
    setSaved(!saved);
  }
  const visible = rows.filter(r => (!source || source === r.source) &&
    r.title.toLowerCase().includes(query.trim().toLowerCase()) &&
    (saved ? r.isFavorite : platforms.some(([key]) => key === r.source) && (!now || r.lastSeenAt >= now - hours * 3600)));
  return <section className="discovery">
    <div className="row">
      <h1>热点发现</h1>
      <div className="buttons">
        <button aria-pressed={saved} onClick={toggleSaved}><Bookmark size={16}/>
          选题收藏 {favoriteCount}</button>
        <input type="search" aria-label="搜索热点" placeholder="搜索热点" value={query}
          onChange={e => setQuery(e.target.value)}/>
        <button aria-label="刷新榜单" title="刷新榜单" disabled={loading || busy}
          onClick={() => load(true)}><RefreshCw size={16}/></button>
      </div>
    </div>
    <small role="status">{saved ? "收藏共 " + favoriteCount + " 条 · 当前筛选 " : "近 " + hours + " 小时 · "}{visible.length} 条
      {loading ? "　正在更新…" : report?.throttled ? "　两分钟内已检查，使用缓存" : ""}</small>
    {saved && (source || query) && <button className="clear-filter" onClick={() => {
      setSource(""); setQuery("");
    }}>查看全部收藏</button>}
    <div className="filters">
      <button aria-pressed={!source} onClick={() => setSource("")}>全部平台</button>
      {platforms.map(([key, label]) => <button key={key} data-source={key}
        aria-pressed={source === key} onClick={() => setSource(key)}>{label}</button>)}
      {!saved && <select aria-label="时间范围" value={hours} onChange={e => setHours(Number(e.target.value))}>
        {[24,48,72].map(n => <option key={n} value={n}>近 {n} 小时</option>)}
      </select>}
    </div>
    {!saved && <details className="notice"><summary>时间范围说明</summary><small>按最近采集时间筛选，切换后立即生效。刷新只获取当前榜单，无法补采历史。</small></details>}
    {error && <p role="alert">{error}</p>}
    {!visible.length && !loading && !error && <p>{saved ? favoriteCount ? "当前筛选下没有收藏。" : "还没有收藏，点击热点旁的书签即可收藏。" : "暂无匹配的热点，可调整筛选或自定义选题。"}</p>}
    {(saved ? savedPlatforms : platforms).map(([key, label, type]) => {
      const items = visible.filter(r => r.source === key);
      if ((source && source !== key) || (!items.length && (saved || query.trim()))) return null;
      const last = rows.find(r => r.source === key);
      const manual = key === "xiaohongshu";
      const state = saved || !report ? "" : !report.enabled.includes(key) ? "自动采集未启用"
        : report.failed.includes(key) ? "更新失败" : "";
      return <details key={key} open className="group" data-source={key}>
        <summary>{label}　<small>{type} · {items.length} 条</small>
          <small>{state} {last && !manual && "上次采集 " + date(last.lastSeenAt)}</small></summary>
        {items.map(item => <div className="topic" key={item.id}>
          <details>
            <summary>
              <small><b>{label}</b> {item.rank && item.rank + " 位　"}
                {date(item.lastSeenAt)} {manual ? "添加" : "采集"}</small>
              <span>{item.title}</span><ChevronDown size={16}/>
            </summary>
            <div className="preview">
              {item.detail ? <p>{item.detail}</p> : <small>仅有标题和来源，请到原站查看详情。</small>}
              <div className="row">
                {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink size={14}/>去{label}查看</a>}
                <button className="primary" disabled={busy} onClick={() => run(async () => {
                  window.location.assign(await openTopic(item.id, !item.status));
                })}><BookOpen size={15}/>{!item.status ? "选题并找书" : item.status === "draft"
                  ? "继续写作" : item.status === "editing" ? "打开正文" : "查看归档"}</button>
              </div>
            </div>
          </details>
          <button className="star" aria-pressed={item.isFavorite} disabled={busy}
            aria-label={(item.isFavorite ? "取消收藏 " : "收藏 ") + item.title}
            onClick={() => run(async () => {
              await favorite(item.id, !item.isFavorite);
              setRows(old => old.map(r => r.id === item.id ? { ...r, isFavorite: !item.isFavorite } : r));
            })}><Bookmark size={18} fill={item.isFavorite ? "currentColor" : "none"}/></button>
        </div>)}
      </details>;
    })}
  </section>;
}
