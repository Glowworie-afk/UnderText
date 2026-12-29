import { historyBatches } from "./history-batches";
import { useEffect, useRef, useState } from "react";
import type { Reading } from "../../features/weread/client";
import { synchronize } from "./weread";
import type { Selection } from "../../features/library/store";
import type { Source } from "../../features/drafts/document";

type HighlightProps = {
  used: Set<number>;
  submit: (selection: Selection, insert: boolean) => Promise<Source[] | undefined>;
};

type Note = Selection[number];

export default function Highlights({ submit, used }: HighlightProps) {
  const [rows, setRows] = useState<Reading[]>([]);
  const [range, setRange] = useState<"3" | "all">("3");
  const [loadingAll, setLoadingAll] = useState(false);
  const [limit, setLimit] = useState(50);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const [saved, setSaved] = useState<Record<string, { id: number; favorite: boolean }>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [warning, setWarning] = useState("");
  const selected = Object.entries(notes);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await task(); }
    catch { setMessage("操作未完成，请稍后重试。"); }
    finally { setBusy(false); }
  }
  async function load(value: typeof range) {
    setRange(value);
    setRows([]);
    setLimit(50);
    setWarning("");
    setMessage("");
    if (value === "3") {
      return run(async () => {
        const { data, error } = await synchronize();
        if (!data) return setMessage(error);
        setRows(data.rows);
        if (data.partial) setWarning("部分笔记未能获取，请稍后重试。");
        if (!data.rows.length) {
          const last = data.latest ? "最近笔记更新于 " + new Date(data.latest * 1000).toLocaleString("sv-SE") + "。" : "";
          setMessage("近 3 天未获取到划线。" + last + "可切换到全部查看历史划线。");
        }
      });
    }
    const token = ++generation.current;
    setLoadingAll(true);
    try {
      let count = 0;
      for await (const page of historyBatches()) {
        if (token !== generation.current) return;
        if (!page.rows) return setWarning(page.error);
        if (page.partial) setWarning("部分笔记未能获取，请稍后重试。");
        count = page.rows.length;
        setRows(page.rows);
      }
      if (!count) setMessage("未找到划线，请检查微信读书账号。");
    } catch {
      if (token === generation.current) setWarning("同步中断，请重新同步。");
    } finally {
      if (token === generation.current) setLoadingAll(false);
    }
  }
  function apply(insert: boolean) {
    run(async () => {
      const results = await submit(selected.map(([, note]) => note), insert);
      if (!results) return setMessage("文章已变更或保存失败，请查看编辑板。");
      const next = { ...saved };
      results.forEach((row, i) => {
        const key = selected[i][0];
        next[key] = { id: row.id, favorite: !insert || next[key]?.favorite };
      });
      setSaved(next);
      setMessage(insert ? "已插入编辑板。" : "已收藏到素材库。");
      if (insert) setNotes({});
    });
  }
  return <section className="materials">
    <div className="highlight-bar">
      <div className="row">
        <div className="tools">
          <select aria-label="微信读书划线时间" disabled={busy || !!selected.length || loadingAll}
            value={range} onChange={e => load(e.target.value === "all" ? "all" : "3")}>
            <option value="3">近 3 天</option><option value="all">全部</option>
          </select>
          {loadingAll ? <button onClick={() => {
            generation.current++;
            setLoadingAll(false);
            setWarning("已停止同步，仅显示已读取的划线。");
          }}>停止同步</button> :
            <button disabled={busy || !!selected.length} onClick={() => load(range)}>同步微信读书划线</button>}
        </div>
        {(busy || !!selected.length) && <div className="tools">
          <small>{busy ? "处理中…" : `已选 ${selected.length} / 50`}</small>
          {[false, true].map(insert => <button key={String(insert)} className={insert ? "primary" : ""}
            disabled={busy || !selected.length || selected.length > 50}
            onClick={() => apply(insert)}>{insert ? "插入编辑板" : "收藏到素材库"}</button>)}
        </div>}
      </div>
      {loadingAll && <small role="status">正在同步 · 已读取 {rows.length} 条</small>}
      {message && <small role="status">{message}</small>}
    </div>
    <small>收藏或插入时，所选原文与出处会保存在本机。</small>
    {warning && <p role="alert">{warning}</p>}
    {rows.slice(0, limit).map(r => <article key={r.key}>
      <label className="tools">
        <input type="checkbox" disabled={busy || loadingAll || !r.bookTitle.trim()} checked={!!notes[r.key]} onChange={e => {
          const next = { ...notes };
          if (e.target.checked) next[r.key] = { key: r.key, bookTitle: r.bookTitle, chapter: r.chapter, excerpt: r.excerpt, highlightedAt: r.highlightedAt };
          else delete next[r.key];
          setNotes(next);
        }}/>
        {r.excerpt}
      </label>
      <small>《{r.bookTitle.trim() || "书名缺失，暂不可选"}》 · {r.chapter || "章节未知"}　{new Date(r.highlightedAt * 1000).toLocaleString("sv-SE")}
        {saved[r.key]?.favorite && "　已收藏"}{used.has(saved[r.key]?.id) && "　已在编辑板"}</small>
    </article>)}
    {rows.length > limit && <button onClick={() => setLimit(limit + 50)}>显示更多划线</button>}
  </section>;
}
