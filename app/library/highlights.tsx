import { useState } from "react";
import { sync } from "./actions";
import Reading from "./reading";
import type { Highlight, Selection } from "./store";
import type { Source } from "../drafts/document";

export type HighlightProps = {
  used: Set<number>;
  submit: (selection: Selection, insert: boolean) => Promise<Source[] | undefined>;
};

export default function Highlights(props: HighlightProps) {
  const [mode, setMode] = useState("微信读书");
  return <>
    <div className="tools">
      {["微信读书", "手动登记", "模拟数据"].map(name => <button key={name}
        aria-pressed={mode === name} onClick={() => setMode(name)}>{name}</button>)}
    </div>
    <div hidden={mode !== "微信读书"}><Reading {...props} manual={false}/></div>
    <div hidden={mode !== "手动登记"}><Reading {...props} manual/></div>
    <div hidden={mode !== "模拟数据"}><Demo {...props}/></div>
  </>;
}

function Demo({ used, submit }: HighlightProps) {
  const [rows, setRows] = useState<Highlight[]>([]);
  const [days, setDays] = useState(1);
  const [selected, check] = useState<string[]>([]);
  const [chapters, edit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch { setMessage("操作未完成，请重试。"); }
    finally { setBusy(false); }
  }
  function load(days: number) {
    run(async () => {
      const list = await sync(days);
      setDays(days);
      setRows(list);
      check([]);
      if (!list.length) setMessage("这段时间没有划线。");
    });
  }
  function apply(insert: boolean) {
    run(async () => {
      const selection = rows.filter(r => selected.includes(r.key))
        .map(r => ({ key: r.key, chapter: chapters[r.key] || r.chapter }));
      const entries = await submit(selection, insert);
      if (!entries) return setMessage("稿件尚未保存或已变更，请检查编辑板后重试。");
      const saved = new Map(selection.map((s, i) => [s.key, entries[i]]));
      setRows(rows.map(r => {
        const entry = saved.get(r.key);
        return entry ? { ...r, id: entry.id, chapter: entry.chapter || "", saved: !insert || r.saved } : r;
      }));
      if (insert) check([]);
      else setMessage("已收藏到素材库。");
    });
  }
  return <section className="materials">
    <div className="row">
      <div className="tools">
        <select disabled={busy} aria-label="划线时间" value={days} onChange={e => load(Number(e.target.value))}>
          <option value={1}>今天</option><option value={7}>近 7 天</option>
        </select>
        <button disabled={busy} onClick={() => load(days)}>同步模拟划线</button>
      </div>
      <small>演示数据 · 虚构书籍与划线，未连接微信读书</small>
    </div>
    {rows.map(r => <article key={r.key}>
      <label className="tools">
        <input type="checkbox" disabled={busy} checked={selected.includes(r.key)}
          onChange={e => check(e.target.checked ? [...selected, r.key] : selected.filter(k => k !== r.key))}/>
        {r.excerpt}
      </label>
      <small>《{r.bookTitle}》 · {r.chapter || "章节未知"}　{new Date(r.highlightedAt * 1000).toLocaleString("zh-CN")}
        {r.saved && "　已收藏"}{r.id && used.has(r.id) && "　已在编辑板"}</small>
      {!r.chapter && <input aria-label="补录章节" maxLength={160} value={chapters[r.key] || ""}
        placeholder="补录章节（可选）" onChange={e => edit({ ...chapters, [r.key]: e.target.value })}/>}
    </article>)}
    {message && <p role="status">{message}</p>}
    {!!rows.length && <div className="buttons">
      <small>已选 {selected.length} 条</small>
      <button disabled={busy || !selected.length} onClick={() => apply(false)}>收藏到素材库</button>
      <button className="primary" disabled={busy || !selected.length} onClick={() => apply(true)}>插入编辑板</button>
    </div>}
  </section>;
}
