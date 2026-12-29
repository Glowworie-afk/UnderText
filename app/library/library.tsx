"use client";

import { useEffect, useRef, useState } from "react";
import History from "./history";
import "./library.css";
import SourceText from "./source-text";
import type { Source } from "../../features/drafts/document";
import type { Target } from "../../features/library/store";
import { append, choose, unstar } from "./actions";

const pageSize = 6;
export default function Library({ initial }: { initial: Source[] }) {
  const [rows, setRows] = useState(initial);
  const [query, search] = useState("");
  const [book, filter] = useState("");
  const [target, select] = useState<Target>();
  const [options, setOptions] = useState<Target[]>([]);
  const [pending, setPending] = useState<Source>();
  const [picked, pick] = useState<Target>();
  const [title, setTitle] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const matches = options.filter(o => o.title.toLowerCase().includes(title.trim().toLowerCase()));
  const results = rows.filter(r => (!book || r.bookTitle === book) &&
    [r.excerpt, r.personalInsight, r.bookTitle, r.chapter].join(" ").toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    function reset() { select(undefined); modal.current?.close(); }
    window.addEventListener("pagehide", reset);
    return () => window.removeEventListener("pagehide", reset);
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch { setError("操作失败，请检查本地数据库后重试。"); }
    finally { setBusy(false); }
  }
  function open(row?: Source) {
    run(async () => {
      setOptions(await choose());
      setPending(row);
      pick(undefined);
      setPage(0);
      setTitle("");
      modal.current?.showModal();
    });
  }
  async function insert(article: Target, id: number) {
    const revision = await append({ id: article.id, revision: article.revision }, id);
    if (revision === null) {
      select(undefined);
      setError("文章已更新、已归档或素材已取消收藏。请刷新并重新选择。");
      return;
    }
    select({ ...article, revision, used: [...new Set([...article.used, id])] });
  }
  return <section className="materials collection">
    <History favorites={rows} busy={busy} saved={entries => {
      const ids = new Set(entries.map(item => item.id));
      setRows(prev => [...entries, ...prev.filter(item => !ids.has(item.id))]);
      search("");
      filter("");
    }}>
      {target && <div className="tools">当前文章　<a href={"/?view=drafts&id=" + target.id}>{target.title || "未命名文章"}</a>
        <button disabled={busy} onClick={() => open()}>更换文章</button></div>}
      <div className="tools">
        <input type="search" aria-label="搜索素材" placeholder="搜索句子、书名或章节" value={query} onChange={e => search(e.target.value)}/>
        <select aria-label="按书筛选" value={book} onChange={e => filter(e.target.value)}>
          <option value="">全部书籍</option>
          {[...new Set(rows.map(r => r.bookTitle))].map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      <small>显示 {results.length} 条</small>
      {error && <p role="alert">{error}</p>}
      {!results.length && <p>{rows.length ? "没有匹配的素材。" : "还没有收藏。打开「微信读书划线」，同步后勾选要添加的素材。"}</p>}
      {results.map(row => <article key={row.id}>
        <SourceText item={row}/>
        <div className="entry-actions">
          {row.excerpt && <button disabled={busy || target?.used.includes(row.id)} onClick={() => target
            ? run(() => insert(target, row.id)) : open(row)}>
            {!target ? "插入文章" : target.used.includes(row.id) ? "已在本文" : "插入本文"}
          </button>}
          <button disabled={busy} onClick={() => run(async () => {
            await unstar(row.id);
            setRows(rows.filter(r => r.id !== row.id));
            if (!rows.some(r => r.id !== row.id && r.bookTitle === book)) filter("");
          })}>取消收藏</button>
        </div>
      </article>)}
    </History>
    <dialog ref={modal} aria-label="选择文章">
      <h2>选择文章</h2>
      {pending && <blockquote><SourceText item={pending}/></blockquote>}
      <input type="search" aria-label="搜索文章标题" placeholder="搜索编辑中的文章" value={title}
        onChange={e => { setTitle(e.target.value); setPage(0); pick(undefined); }}/>
      {!matches.length && <p>{options.length ? "未找到匹配的标题。" : "请先在编辑板点击「转为文章」。"}</p>}
      {matches.slice(page * pageSize, (page + 1) * pageSize).map(o =>
        <button className="draft-link" key={o.id} aria-pressed={picked === o} onClick={() => pick(o)}>
          {o.title || "未命名文章"} · {new Date(o.updatedAt * 1000).toLocaleString("zh-CN")}
        </button>)}
      {matches.length > pageSize && <div className="row">
        <button disabled={!page} onClick={() => { setPage(page - 1); pick(undefined); }}>上一页</button>
        {page + 1} / {Math.ceil(matches.length / pageSize)}
        <button disabled={(page + 1) * pageSize >= matches.length} onClick={() => { setPage(page + 1); pick(undefined); }}>下一页</button>
      </div>}
      <div className="buttons">
        <button onClick={() => modal.current?.close()}>取消</button>
        <button className="primary" disabled={!picked || busy} onClick={() => {
          if (!picked) return;
          modal.current?.close();
          if (pending) run(() => insert(picked, pending.id));
          else select(picked);
        }}>{pending ? "确认插入" : "确认选择"}</button>
      </div>
    </dialog>
  </section>;
}
