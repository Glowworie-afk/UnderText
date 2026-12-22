import { useState } from "react";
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
  const [days, setDays] = useState(3);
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
  function load(range: number) {
    run(async () => {
      const { data, error } = await synchronize(range);
      if (!data) return setMessage(error);
      setDays(range);
      setWarning(data.partial ? "部分笔记未能获取，当前结果不完整，请稍后重试。" : "");
      setRows(data.rows);
      setNotes({});
      if (!data.rows.length) {
        const last = data.latest ? "最近笔记更新于 " + new Date(data.latest * 1000).toLocaleString("sv-SE") + "。" : "";
        setMessage(`近 ${range} 天未获取到划线。` + last +
          "请确认微信读书已同步到同一账号，再点击同步。");
      }
    });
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
          <select aria-label="微信读书划线时间" disabled={busy || !!selected.length} value={days} onChange={e => load(Number(e.target.value))}>
            <option value={3}>近 3 天</option><option value={7}>近 7 天</option>
          </select>
          <button disabled={busy || !!selected.length} onClick={() => load(days)}>同步微信读书划线</button>
        </div>
        {(busy || !!selected.length) && <div className="tools">
          <small>{busy ? "处理中…" : `已选 ${selected.length} / 50`}</small>
          {[false, true].map(insert => <button key={String(insert)} className={insert ? "primary" : ""}
            disabled={busy || !selected.length || selected.length > 50}
            onClick={() => apply(insert)}>{insert ? "插入编辑板" : "收藏到素材库"}</button>)}
        </div>}
      </div>
      {message && <small role="status">{message}</small>}
    </div>
    <small>划线原文仅供核对。保存出处和划线时间后，可到编辑板或素材库补写个人理解。</small>
    {warning && <p role="alert">{warning}</p>}
    {rows.map(r => <article key={r.key}>
      <label className="tools">
        <input type="checkbox" disabled={busy || !r.bookTitle.trim()} checked={!!notes[r.key]} onChange={e => {
          const next = { ...notes };
          if (e.target.checked) next[r.key] = { bookTitle: r.bookTitle, chapter: r.chapter, key: r.key, highlightedAt: r.highlightedAt };
          else delete next[r.key];
          setNotes(next);
        }}/>
        {r.excerpt}
      </label>
      <small>《{r.bookTitle.trim() || "书名缺失，暂不可选"}》 · {r.chapter || "章节未知"}　{new Date(r.highlightedAt * 1000).toLocaleString("sv-SE")}
        {saved[r.key]?.favorite && "　已收藏"}{used.has(saved[r.key]?.id) && "　已在编辑板"}</small>
    </article>)}
  </section>;
}
