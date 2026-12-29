import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Reading } from "../../features/weread/client";
import type { Source } from "../../features/drafts/document";
import { historyPage } from "./weread";
import { apply } from "./actions";

type Mark = Reading & { highlightId: string };

export default function History({ favorites, busy, saved, children }: {
  favorites: Source[];
  busy: boolean;
  saved: (items: Source[]) => void;
  children: ReactNode;
}) {
  const [history, setHistory] = useState(false);
  const [book, setBook] = useState("");
  const [rows, setRows] = useState<Mark[]>([]);
  const [selected, setSelected] = useState(new Map<string, Mark>());
  const added = new Map(favorites.map(item => [item.highlightId, item]));
  const missing = favorites.filter(item => item.highlightId && !item.excerpt).length;
  const repairs = rows.filter(row => {
    const item = added.get(row.highlightId);
    return item && !item.excerpt && row.bookTitle.trim();
  });
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(50);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [partial, setPartial] = useState(false);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);

  async function load() {
    setHistory(true);
    setBook("");
    setQuery("");
    setLimit(50);
    const token = ++generation.current;
    setLoading(true);
    setMessage("");
    setPartial(false);
    const found = new Map<string, Mark>();
    let cursor: number | undefined;
    try {
      do {
        const page = await historyPage(cursor);
        if (token !== generation.current) return;
        if (!page.data) {
          setPartial(true);
          setMessage(page.error);
          return;
        }
        if (page.data.partial) setPartial(true);
        for (const row of page.data.rows) found.set(row.key, row);
        setRows([...found.values()].sort((a, b) => b.highlightedAt - a.highlightedAt));
        cursor = page.data.next;
      } while (cursor !== undefined);
      if (!found.size) setMessage("未找到划线，请检查微信读书账号。");
    } catch {
      if (token === generation.current) setPartial(true);
    } finally {
      if (token === generation.current) setLoading(false);
    }
  }

  async function save(items: Mark[], repair = false) {
    setSaving(true);
    try {
      const result = await apply(items.map(({ key, bookTitle, chapter, highlightedAt, excerpt }) =>
        ({ key, bookTitle, chapter, highlightedAt, excerpt })));
      if (!result) throw Error();
      saved(result.entries);
      setMessage((repair ? "已补回原文 " : "已添加到素材库 ") + result.entries.length + " 条。");
      if (!repair) setSelected(new Map());
      setHistory(false);
    } catch {
      setMessage("添加失败，已保留选择，请重试。");
    } finally { setSaving(false); }
  }
  const matches = rows.filter(r => (!book || r.bookTitle === book) &&
    [r.bookTitle, r.chapter, r.excerpt].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const locked = busy || saving;
  return <>
    <div className="library-tabs">
      <button aria-pressed={!history} onClick={() => setHistory(false)}>我的素材</button>
      <button aria-pressed={history} onClick={() => setHistory(true)}>微信读书划线</button>
      <button disabled={locked || (!loading && !!selected.size)} onClick={() => {
        if (!loading) return void load();
        generation.current++;
        setLoading(false);
        setPartial(true);
      }}>{loading ? "停止同步" : "同步全部划线"}</button>
    </div>
    {loading && <small role="status">正在同步 · 已读取 {rows.length} 条</small>}
    {partial && <p role="alert">结果可能不完整，可重新同步。已加载的内容仍可选择。</p>}
    {message && <p role="status">{message}</p>}
    {!!missing && <div className="repair">
      {missing} 条收藏仅有出处。{repairs.length
        ? <button disabled={locked || loading} onClick={() => save(repairs.slice(0, 50), true)}>
          补回原文（{Math.min(repairs.length, 50)} 条）</button>
        : loading ? "正在匹配原文…" : rows.length ? "当前划线中未找到对应原文。" : "同步全部划线后可匹配原文。"}
    </div>}
    <div hidden={history}>{children}</div>
    <section hidden={!history} aria-label="微信读书历史划线" className="history">
      <div className="tools">
        <input type="search" aria-label="搜索微信读书划线" placeholder="搜索划线、书名或章节" value={query}
          onChange={e => { setQuery(e.target.value); setLimit(50); }}/>
        <select aria-label="按书筛选划线" value={book} onChange={e => { setBook(e.target.value); setLimit(50); }}>
          <option value="">全部书籍</option>
          {[...new Set(rows.map(r => r.bookTitle).filter(Boolean))].map(title => <option key={title}>{title}</option>)}
        </select>
      </div>
      <small>显示 {matches.length} 条 · 仅勾选添加的原文与出处会保存到本机。</small>
      {!rows.length && !loading && !message && <p>点击「同步全部划线」读取微信读书中的历史划线。</p>}
      {!!rows.length && !matches.length && <p>没有匹配的划线，请更换关键词或选择全部书籍。</p>}
      {matches.slice(0, limit).map(row => <article key={row.key}>
        <label>
          <input type="checkbox" checked={selected.has(row.key)}
            disabled={locked || added.has(row.highlightId) || !row.bookTitle.trim() || (selected.size >= 50 && !selected.has(row.key))}
            onChange={event => {
              const next = new Map(selected);
              if (event.target.checked) next.set(row.key, row);
              else next.delete(row.key);
              setSelected(next);
            }}/>
          <span>{row.excerpt}</span>
        </label>
        <small>《{row.bookTitle || "缺少书名"}》 · {row.chapter || "章节未知"} · {new Date(row.highlightedAt * 1000).toLocaleDateString("zh-CN")}
          {added.has(row.highlightId) && " · 已收藏"}</small>
      </article>)}
      {limit < matches.length && <button onClick={() => setLimit(limit + 50)}>显示更多（共 {matches.length} 条）</button>}
      {!!selected.size && <div className="selection-bar">
        <span>已选 {selected.size} / 50</span>
        <button disabled={locked} onClick={() => setSelected(new Map())}>清空选择</button>
        <button className="primary" disabled={locked} onClick={() => save([...selected.values()])}>
          {saving ? "添加中…" : "添加到素材库"}</button>
      </div>}
    </section>
  </>;
}
