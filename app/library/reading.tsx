import { useState } from "react";
import type { Reading } from "../../features/weread/client";
import { synchronize } from "./weread";
import type { HighlightProps } from "./highlights";

type Note = { bookTitle: string; chapter: string; personalInsight: string };
const blank = { bookTitle: "", chapter: "", personalInsight: "" };

export default function Reading({ submit, used, manual }: HighlightProps & { manual: boolean }) {
  const [rows, setRows] = useState<Reading[]>([]);
  const [days, setDays] = useState(1);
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
      if (!data.rows.length) setMessage("这段时间没有找到划线，新划线可稍后重试。");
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
      setMessage(insert ? "已插入编辑板。" : "已收藏个人理解和出处。");
      if (insert) setNotes({});
    });
  }
  function fields(key: string) {
    const note = notes[key];
    if (!note) return null;
    return <div className="source-note">
      {(["bookTitle", "chapter", "personalInsight"] as const).map((field, i) =>
        <label key={field}>{["书名", "章节（可补录）", "个人理解（必填，请用自己的话记录）"][i]}
          <input disabled={busy} maxLength={i === 2 ? 3000 : 300} value={note[field]}
            onChange={e => setNotes({ ...notes, [key]: { ...note, [field]: e.target.value } })}/>
        </label>)}
    </div>;
  }
  return <section className="materials">
    <p><small>原文仅供本页核对。收藏和插入只保存你确认的书名、章节与个人理解，不保存微信读书原文或外部 ID。</small></p>
    {manual ? notes.manual ? fields("manual") : <button onClick={() => setNotes({ manual: blank })}>登记出处与想法</button> :
      <div className="tools">
        <select aria-label="微信读书划线时间" disabled={busy || !!selected.length} value={days} onChange={e => load(Number(e.target.value))}>
          <option value={1}>今天</option><option value={7}>近 7 天</option>
        </select>
        <button disabled={busy || !!selected.length} onClick={() => load(days)}>同步微信读书划线</button>
        {busy && <small>处理中…</small>}
        {!!selected.length && <small>取消勾选后可重新同步</small>}
      </div>}
    {warning && <p role="alert">{warning}</p>}
    {rows.map(r => <article key={r.key}>
      <label className="tools">
        <input type="checkbox" disabled={busy} checked={!!notes[r.key]} onChange={e => {
          const next = { ...notes };
          if (e.target.checked) next[r.key] = { bookTitle: r.bookTitle, chapter: r.chapter, personalInsight: "" };
          else delete next[r.key];
          setNotes(next);
        }}/>
        {r.excerpt}
      </label>
      <small>《{r.bookTitle || "书名待补录"}》 · {r.chapter || "章节未知"}　{new Date(r.highlightedAt * 1000).toLocaleString("sv-SE")}
        {saved[r.key]?.favorite && "　已收藏"}{used.has(saved[r.key]?.id) && "　已在编辑板"}</small>
      {fields(r.key)}
    </article>)}
    {message && <p role="status">{message}</p>}
    {!!selected.length && <div className="buttons">
      <small>已选 {selected.length} 条（每批最多 50 条）</small>
      {[false, true].map(insert => <button key={String(insert)} className={insert ? "primary" : ""}
        disabled={busy || selected.length > 50 || selected.some(([, n]) => !n.bookTitle.trim() || !n.personalInsight.trim())}
        onClick={() => apply(insert)}>{insert ? "插入编辑板" : "收藏到素材库"}</button>)}
    </div>}
  </section>;
}
