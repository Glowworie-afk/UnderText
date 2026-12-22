"use client";

import { useEffect, useRef, useState } from "react";
import Insight from "./insight";
import { sourceLabel, type Source } from "../../features/drafts/document";
import type { Target } from "../../features/library/store";
import { append, choose, unstar } from "./actions";

const pageSize = 6;
export default function Library({ initial }: { initial: Source[] }) {
  const [insight, setInsight] = useState<Source>();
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
  return <section className="materials">
    <div className="row">
      <h1>素材库</h1>
      <button disabled={busy} onClick={() => open()}>{target ? "更换文章" : "选择文章"}</button>
    </div>
    {target && <p>当前文章　<a href={"/?view=recent&id=" + target.id}>{target.title || "未命名文章"}</a></p>}
    <div className="tools">
      <input type="search" aria-label="搜索素材" placeholder="搜索句子、书名或章节" value={query} onChange={e => search(e.target.value)}/>
      <select aria-label="按书筛选" value={book} onChange={e => filter(e.target.value)}>
        <option value="">全部书籍</option>
        {[...new Set(rows.map(r => r.bookTitle))].map(name => <option key={name}>{name}</option>)}
      </select>
    </div>
    {error && <p role="alert">{error}</p>}
    {!results.length && <p>{rows.length ? "没有匹配的素材。" : "还没有收藏。在写作工作区打开草稿，从「同步划线」收藏句子。"}</p>}
    {results.map(row => <article key={row.id}>
      {row.excerpt && <p>{row.excerpt}</p>}
      {row.personalInsight && <p>{row.personalInsight}</p>}
      <small>{sourceLabel(row)}</small>
      <div className="buttons">
        <button disabled={busy} onClick={() => setInsight(row)}>{row.personalInsight ? "编辑个人理解" : "添加个人理解"}</button>
        <button disabled={busy} onClick={() => run(async () => {
          await unstar(row.id);
          setRows(rows.filter(r => r.id !== row.id));
          if (!rows.some(r => r.id !== row.id && r.bookTitle === book)) filter("");
        })}>取消收藏</button>
        <button disabled={busy || target?.used.includes(row.id)} onClick={() => target
          ? run(() => insert(target, row.id)) : open(row)}>
          {!target ? "选择文章插入" : target.used.includes(row.id) ? "已在本文" : "插入本文"}
        </button>
      </div>
    </article>)}
    {insight && <Insight source={insight} close={() => setInsight(undefined)}
      onSave={updated => setRows(rows.map(row => row.id === updated.id ? updated : row))}/>}
    <dialog ref={modal} aria-label="选择文章">
      <h2>选择文章</h2>
      {pending && <blockquote>{pending.excerpt || pending.personalInsight || sourceLabel(pending)}</blockquote>}
      <input type="search" aria-label="搜索文章标题" placeholder="搜索最近编辑的文章" value={title}
        onChange={e => { setTitle(e.target.value); setPage(0); pick(undefined); }}/>
      {!matches.length && <p>{options.length ? "未找到匹配的标题。" : "请先在编辑板点击「保存为文章」。"}</p>}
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
