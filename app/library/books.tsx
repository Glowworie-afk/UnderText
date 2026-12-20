import { useState } from "react";
import { catalog, search } from "./weread";
import type { chapters, searchBooks } from "../../features/weread/client";

type Book = Awaited<ReturnType<typeof searchBooks>>["books"][number];

export default function Books({ keywords }: { keywords: string[] }) {
  const [keyword, setKeyword] = useState(keywords[0] || "");
  const [query, setQuery] = useState("");
  const [books, setBooks] = useState<Book[]>([]);
  const [cursor, setCursor] = useState<number>();
  const [active, setActive] = useState("");
  const [contents, setContents] = useState<Awaited<ReturnType<typeof chapters>>>([]);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function load(task: () => Promise<void>) {
    setMessage("");
    setBusy(true);
    try { await task(); }
    catch { setMessage("连接中断，请重试。"); }
    finally { setBusy(false); }
  }
  function find(term: string, page?: number) {
    load(async () => {
      const { data, error } = await search(term, page);
      if (!data) return setMessage(error);
      const prior = page === undefined ? [] : books;
      const more = data.books.filter(b => !prior.some(p => p.id === b.id));
      setBooks([...prior, ...more]);
      setQuery(term);
      setCursor(data.next);
      if (prior.length) setMessage("本页去重后新增 " + more.length + " 本" + (data.next ? "，可继续加载。" : "。"));
      else if (!more.length) setMessage("没有匹配的书籍，请调整检索词。");
      if (!prior.length) setActive("");
    });
  }
  function open(book: Book) {
    if (active === book.id) return setActive("");
    load(async () => {
      const { data, error } = await catalog(book.id);
      if (!data) return setMessage(error);
      setActive(book.id);
      setContents(data);
      setFilter("");
    });
  }
  const visible = contents.filter(c => c.title.toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="materials">
    <small>微信读书 · 手动检索　仅将确认的检索词发送到微信读书。目录不含章节正文。</small>
    <form className="tools" onSubmit={e => { e.preventDefault(); if (!busy && keyword.trim()) find(keyword.trim()); }}>
      <input type="search" aria-label="搜书关键词" placeholder="输入书名或检索词" value={keyword}
        maxLength={100} onChange={e => setKeyword(e.target.value)}/>
      <button className="primary" disabled={busy || !keyword.trim()}>搜索书籍</button>
    </form>
    <div className="tools">{keywords.map(k => <button key={k} onClick={() => setKeyword(k)}>{k}</button>)}</div>
    {busy && <p role="status">正在读取微信读书…</p>}
    {message && <p aria-live="polite">{message}</p>}
    {!!books.length && <p>“{query}” 的搜索结果</p>}
    {books.map((book, i) => <article key={book.id}>
      <div className="row">
        <strong>{i + 1}. {book.title}{book.soldout && "（已下架）"}</strong>
        <div className="tools">
          {(book.reader || book.detail) && <a href={book.reader || book.detail} target="_blank" rel="noreferrer">
            {book.reader ? "打开阅读" : "查看详情"}</a>}
          <button disabled={busy} aria-expanded={active === book.id} onClick={() => open(book)}>
            {active === book.id ? "收起目录" : "查看目录"}</button>
        </div>
      </div>
      <small>{book.author}　{book.rating ? "评分 " + book.rating + "/100" : ""}</small>
      {active === book.id && <div>
        <input type="search" aria-label="筛选目录" placeholder="筛选章节标题" value={filter} onChange={e => setFilter(e.target.value)}/>
        {!visible.length && <small>{contents.length ? "无匹配章节" : "暂无目录"}</small>}
        <div className="catalog">{visible.map((c, j) =>
          <div key={c.uid + "-" + j} style={{ paddingLeft: Math.min(40, (c.level - 1) * 2) + "%" }}>{c.title}</div>)}</div>
      </div>}
    </article>)}
    {cursor !== undefined && <button disabled={busy} onClick={() => find(query, cursor)}>加载更多</button>}
  </section>;
}
