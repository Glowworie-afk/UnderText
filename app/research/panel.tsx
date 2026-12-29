import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Check, Plus, Trash2, RefreshCw, Search, BookOpen } from "lucide-react";
import type { Question } from "../../features/drafts/document";
import type { Background } from "../../features/research/background";
import type { Batch } from "../../features/research/recommend";

export type Suggestion = { direction: string; question: string };
type Props = {
  selected?: string[];
  remember: (words: string[]) => void;
  fields: string;
  setFields: (value: string) => void;
  generatedFor: string;
  setGeneratedFor: (value: string) => void;
  openBooks: () => void;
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

export default function Panel({ selected, remember, fields, setFields, generatedFor, setGeneratedFor, openBooks, showBackground, select, remove, edit, topic, topicId, context, setContext, current, questions, batches, saveBatch, ideas, setIdeas, background, setBackground, propose, confirm }: Props) {
  const [choosing, setChoosing] = useState(!current);
  const [copied, setCopied] = useState("");
  const directions = [...new Set(fields.split(/[、，,]/).map(s => s.trim()).filter(Boolean))];
  const invalidFields = directions.length > 10 || directions.some(s => s.length > 50);
  const [pool, setPool] = useState(current?.keywords ?? []);
  const [words, setWords] = useState(selected?.every(w => pool.includes(w)) ? selected : pool.slice(0, 5));
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const added = extra.split(/[、，,]/).map(w => w.trim()).filter(Boolean);
  const all = [...new Set([...pool, ...added])];
  const terms = [...new Set([...words, ...added])].slice(0, 5);
  const spare = pool.filter(w => !terms.includes(w));
  const ready = all.length <= 30 && all.every(w => w.length <= 80);

  function savePool(next: string[], selected: string[]) {
    setPool(next);
    setWords(selected);
    setExtra("");
    if (current && JSON.stringify(current.keywords) !== JSON.stringify(next))
      confirm({ ...current, keywords: next });
  }
  const focus = { direction: current?.direction, question: current?.title };
  const key = JSON.stringify([current?.id, focus, terms]);
  const batch = batches.get(key);
  const valid = ready && terms.length > 0;

  function cancel() {
    active.current?.abort();
    setBusy("");
    setError("");
    setCopied("");
  }

  async function run(task: "P01" | "P02" | "recommend") {
    cancel();
    if (task === "recommend") { savePool(all, terms); remember(terms); }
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
      const input = task === "P01" ? { task, topic, background: notes,
        directions: directions.length ? directions : undefined,
        previous: ideas.length ? ideas.map(i => i.question) : undefined } : task === "P02" ? { task, ...focus }
        : { task, ...focus, keywords: terms, cache: batch?.cache };
      const response = await fetch("/research", {
        method: "POST", headers,
        body: JSON.stringify(input), signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) return setError(data.error || "请求失败，请重试。");
      if (task === "P01") {
        if (data.questions.length) {
          setIdeas(data.questions);
          setGeneratedFor(directions.join("、") || "不限领域");
        }
        if (!data.questions.length) setError("暂时没有合适的问题，请补充背景或自行添加。");
      } else if (task === "P02") {
        if (data.keywords.length) {
          const merged = [...new Set([...all, ...data.keywords])];
          if (merged.length > 30) setError("已达 30 个词的上限，请先编辑词库。");
          else { setPool(merged); setWords(data.keywords); setExtra(""); }
        } else setError("暂时没有合适的检索词，可以手动输入。");
      } else if (current) {
        saveBatch(key, data);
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
          <button disabled={!!busy || invalidFields} onClick={() => run("P01")}><RefreshCw size={15}/>{directions.length ? "按所选领域生成" : ideas.length ? "换一组" : "生成研究问题"}</button>
        </div>
      </div>
      <label className="tools">研究领域
        <input value={fields} disabled={!!busy} onChange={e => setFields(e.target.value)}
          placeholder="例如：哲学、历史学"/>
      </label>
      <div className="row">
        <small>多个领域用顿号或逗号分隔，留空不限领域。</small>
        {fields && <button disabled={!!busy} onClick={() => setFields("")}>恢复不限领域</button>}
      </div>
      {!!ideas.length && <small>上次生成 · {generatedFor}</small>}
      {invalidFields && <small role="alert">最多填写 10 个领域，每个不超过 50 字。</small>}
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
        <small>本次检索 {terms.length}/5</small>
        {words.map((word, i) => <button key={i} title="移回备选词" aria-label={"移除 " + word}
          onClick={() => { cancel(); setWords(words.filter((_, j) => j !== i)); }}>{word} ×</button>)}
      </div>
      {!!spare.length && <div className="tools">
        <small>备选词</small>
        {spare.map(word => <button key={word} disabled={terms.length >= 5}
          onClick={() => { cancel(); setWords([...words, word]); }}>＋ {word}</button>)}
      </div>}
      {spare.length > 0 && terms.length === 5 && <small>先点 × 移回备选，再选择替换词。</small>}
      <div className="tools">
        <input aria-label="推荐检索词" placeholder="＋ 添加检索词" value={extra}
          onChange={e => { cancel(); setExtra(e.target.value); }}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && valid) { savePool(all, terms); }
          }}/>
        {added.length > 0 && <button disabled={!ready || !!busy} onClick={() => savePool(all, terms)}>加入词库</button>}
        <button onClick={() => { cancel(); edit({ ...current, keywords: all }); }}>编辑词库</button>
        <button disabled={!!busy || !current.direction || !ready} onClick={() => run("P02")}><RefreshCw size={15}/>重新生成</button>
        <button className="primary" disabled={!!busy || !valid || !current.direction || !!batch}
          onClick={() => run("recommend")}><Search size={15}/>搜索章节</button>
      </div>
      <small>{!current.direction ? <button onClick={() => { cancel(); edit({ ...current, keywords: all }); }}>补充研究方向</button> :
        !ready ? "最多 30 个词，每个不超过 80 字。" : !valid ? "请至少选择一个检索词。" : "仅将检索词发送给微信读书，推荐依据为书籍目录。"}</small>
      {batch && <div className="row"><h2>推荐章节</h2>
        <button disabled={!!busy || batch.exhausted} onClick={() => run("recommend")}><RefreshCw size={15}/>换一批</button>
      </div>}
      {batch?.results.map(book => <article key={JSON.stringify(book)}>
        <BookOpen size={22}/>
        <div><strong>《{book.title}》</strong>
          <button onClick={async () => {
            const text = ["《" + book.title + "》", ...book.paths.map(path => path.join(" › "))].join("\n");
            try {
              await navigator.clipboard.writeText(text);
              setCopied(JSON.stringify(book));
              setTimeout(() => setCopied(prev => prev === JSON.stringify(book) ? "" : prev), 1800);
            } catch { setError("复制失败，请选中书名与目录手动复制。"); }
          }}>{copied === JSON.stringify(book) ? "已复制" : "复制书名和目录"}</button>
          {book.paths.map((path, i) => <div key={i} className="chapter-path">{path.map((name, j) =>
            <span key={j}>{name}</span>)}</div>)}
        </div>
      </article>)}
      {batch?.exhausted ? <p>当前候选已用完，请调整检索词。</p> :
        batch && !batch.results.length && <p>本批没有匹配的章节，可以换一批或调整检索词。</p>}
    </>}
    {busy && <div className="tools"><small role="status">{busy}…</small><button onClick={cancel}>取消请求</button></div>}
    {error && (/模型|OLLAMA|Ollama|连接中断/.test(error) ? <div className="offline">
      <p role="alert">自动推荐暂不可用。可以自己添加问题，或直接搜书。</p>
      <button onClick={openBooks}>手动搜书</button>
      <details><summary>故障详情</summary><small>{error}</small></details>
    </div> : <p role="alert">{error}</p>)}
  </section>;
}
