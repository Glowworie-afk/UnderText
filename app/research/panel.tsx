import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Check, Plus, Trash2, RefreshCw, Search, BookOpen } from "lucide-react";
import type { Question } from "../../features/drafts/document";
import type { Background } from "../../features/research/background";
import type { Batch } from "../../features/research/recommend";

export type Suggestion = { direction: string; question: string };
type Props = {
  showBackground: boolean;
  select: (id: string) => void;
  remove: (question: Question) => void;
  edit: (question?: Question) => void;
  topic: string;
  topicId: number;
  context?: Background;
  setContext: (context: Background) => void;
  current?: Question;
  questions: Question[];
  batches: Map<string, Batch>;
  saveBatch: (key: string, batch: Batch) => void;
  ideas: Suggestion[];
  setIdeas: (ideas: Suggestion[]) => void;
  background: string;
  setBackground: (value: string) => void;
  propose: (item: Suggestion) => void;
  confirm: (item: Question) => void;
};

export default function Panel({ showBackground, select, remove, edit, topic, topicId, context, setContext, current, questions, batches, saveBatch, ideas, setIdeas, background, setBackground, propose, confirm }: Props) {
  const [choosing, setChoosing] = useState(!current);
  const [words, setWords] = useState(current?.keywords ?? []);
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const terms = [...new Set([...words, extra].join("、").split(/[、，,]/).map(w => w.trim()).filter(Boolean))];
  const focus = { direction: current?.direction, question: current?.title };
  const key = JSON.stringify([current?.id, focus, terms]);
  const batch = batches.get(key);
  const valid = terms.length > 0 && terms.length <= 5 && terms.every(t => t.length <= 80);

  function cancel() {
    active.current?.abort();
    setBusy("");
    setError("");
  }

  async function run(task: "P01" | "P02" | "recommend") {
    cancel();
    const controller = new AbortController();
    active.current = controller;
    const headers = { "Content-Type": "application/json", "x-undertext": "research" };
    try {
      let notes = background;
      if (task === "P01" && !context) {
        setBusy("正在查找公开背景");
        let found: Background;
        try {
          const response = await fetch("/research/background", {
            method: "POST", headers, body: JSON.stringify(topicId), signal: controller.signal,
          });
          if (!response.ok) throw Error();
          found = await response.json();
        } catch {
          found = { sources: [], notice: "联网检索失败，继续使用已有信息。" };
        }
        if (controller.signal.aborted) return;
        setContext(found);
        if (found.sources.length) {
          const excerpts = found.sources.map((s, i) => `[${i + 1}] ${s.title} ${s.excerpt}`.trim());
          notes = [background, found.notice, ...excerpts].filter(Boolean).join("\n").slice(0, 2400);
          setBackground(notes);
        }
      }
      setBusy(task === "P01" ? "正在生成问题" : task === "P02" ? "正在生成检索词" : "正在检索书目并核对章节");
      const input = task === "P01" ? { task, topic, background: notes } : task === "P02" ? { task, ...focus }
        : { task, ...focus, keywords: terms, cache: batch?.cache };
      const response = await fetch("/research", {
        method: "POST", headers,
        body: JSON.stringify(input), signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) return setError(data.error || "请求失败，请重试。");
      if (task === "P01") {
        setIdeas(data.questions);
        if (!data.questions.length) setError("暂时没有合适的问题，请补充背景或自行添加。");
      } else if (task === "P02") {
        if (data.keywords.length) { setWords(data.keywords); setExtra(""); }
        else setError("暂时没有合适的检索词，可以手动输入。");
      } else if (current) {
        saveBatch(key, data);
        if (JSON.stringify(current.keywords) !== JSON.stringify(terms)) confirm({ ...current, keywords: terms });
      }
    } catch {
      if (!controller.signal.aborted) setError("连接中断，请重试或手动搜书。");
    } finally {
      if (!controller.signal.aborted) setBusy("");
    }
  }

  const suggest = useEffectEvent(() => {
    if (!current && !ideas.length) void run("P01");
    if (current?.direction && !current.keywords.length) void run("P02");
  });
  useEffect(() => {
    const timer = setTimeout(suggest, 0);
    return () => { clearTimeout(timer); active.current?.abort(); };
  }, []);

  const options = [...questions, ...ideas.filter(i => !questions.some(q => q.title === i.question))
    .map(i => ({ id: "", title: i.question, direction: i.direction, keywords: [] }))];

  return <section className="research">
    {showBackground && <div>
      <small>{context?.notice ?? "仅公开榜单标题会查询 Google 新闻和必应。自拟题目与补充内容仅在本地处理。"}</small>
      {context?.sources.map((source, i) => <div key={source.url} className="background-source">
        <a href={source.url} target="_blank" rel="noopener noreferrer">[{i + 1}] {source.title} ↗</a>
      </div>)}
      <textarea aria-label="选题背景" rows={4} placeholder="可补充或修改背景，重新生成问题" maxLength={2400}
        value={background} onChange={e => { cancel(); setBackground(e.target.value); setIdeas([]); setChoosing(true); }}/>
    </div>}
    {choosing || !current ? <>
      <div className="row">
        <h2>选择一个研究问题</h2>
        <div className="buttons">
          <button onClick={() => edit()}><Plus size={16}/>添加问题</button>
          <button disabled={!!busy} onClick={() => run("P01")}><RefreshCw size={15}/>{ideas.length ? "换一组" : "生成研究问题"}</button>
        </div>
      </div>
      {options.map(q => <div className="idea" key={q.id || q.title}>
        <button title={q.id ? "已加入编辑板，点击切换问题" : "添加到编辑板"} onClick={() => {
          cancel();
          if (q.id) { select(q.id); setChoosing(false); }
          else propose({ question: q.title, direction: q.direction });
        }}>
          <span className="field-tag">{q.direction || "自定义"}</span>{q.title}
          {q.id ? <Check size={19} color="#254d36" role="img" aria-label="已加入编辑板"/> : <Plus size={19} role="img" aria-label="添加到编辑板"/>}
        </button>
        <button aria-label={"删除 " + q.title} onClick={() => remove(q)}><Trash2 size={16}/></button>
      </div>)}
    </> : <>
      <div className="idea selected">
        <span className="field-tag">{current.direction || "自定义"}</span>
        <strong>{current.title}</strong>
        <button aria-label={"删除 " + current.title} onClick={() => remove(current)}><Trash2 size={16}/></button>
        <button onClick={() => { cancel(); setChoosing(true); }}>切换问题</button>
      </div>
      <div className="tools">
        检索词
        {words.map((word, i) => <button key={i} aria-label={"移除 " + word}
          onClick={() => { cancel(); setWords(words.filter((_, j) => j !== i)); }}>{word} ×</button>)}
        <input aria-label="推荐检索词" placeholder="＋ 添加检索词" value={extra}
          onChange={e => { cancel(); setExtra(e.target.value); }}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && valid) { setWords(terms); setExtra(""); }
          }}/>
        <button disabled={!!busy || !current.direction} onClick={() => run("P02")}><RefreshCw size={15}/>重新生成</button>
        <button className="primary" disabled={!!busy || !valid || !current.direction || !!batch}
          onClick={() => run("recommend")}><Search size={15}/>搜索章节</button>
      </div>
      <small>{!current.direction ? <button onClick={() => edit(current)}>补充研究方向</button> :
        !valid ? "输入 1–5 个检索词，每个最多 80 字。" : "仅将检索词发送给微信读书，推荐依据为书籍目录。"}</small>
      {batch && <div className="row"><h2>推荐章节</h2>
        <button disabled={!!busy || batch.exhausted} onClick={() => run("recommend")}><RefreshCw size={15}/>换一批</button>
      </div>}
      {batch?.results.map(book => <article key={JSON.stringify(book)}>
        <BookOpen size={22}/>
        <div><strong>《{book.title}》</strong>
          {book.paths.map((path, i) => <div key={i} className="chapter-path">{path.map((name, j) =>
            <span key={j}>{name}</span>)}</div>)}
        </div>
      </article>)}
      {batch?.exhausted ? <p>当前候选已用完，请调整检索词。</p> :
        batch && !batch.results.length && <p>本批没有匹配的章节，可以换一批或调整检索词。</p>}
    </>}
    {busy && <div className="tools"><small role="status">{busy}…</small><button onClick={cancel}>取消请求</button></div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
