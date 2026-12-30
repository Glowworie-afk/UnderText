import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Sparkles, RefreshCw, Search } from "lucide-react";
import type { Question } from "../../features/drafts/document";
import type { Background } from "../../features/research/background";
import type { Batch } from "../../features/research/recommend";

import Settings, { type FieldSuggestions } from "./settings";

type Suggestion = { direction: string; question: string };
type Props = {
  selected?: string[];
  remember: (words: string[]) => void;
  fields: string;
  setFields: (value: string) => void;
  generatedFor: string;
  setGeneratedFor: (value: string) => void;
  options: Question[];
  suggestions?: FieldSuggestions;
  setSuggestions: (value: FieldSuggestions) => void;
  select: (id: string) => void;
  edit: (question?: Question) => void;
  topic: string;
  topicId: number;
  context?: Background;
  setContext: (context: Background) => void;
  current?: Question;
  questions: Question[];
  batches: Map<string, Batch>;
  saveBatch: (key: string, batch: Batch) => void;
  ideas: Question[];
  setIdeas: (ideas: Question[]) => void;
  background: string;
  setBackground: (value: string) => void;
  propose: (item: Question) => void;
  confirm: (item: Question) => void;
};

export default function Panel({ selected, remember, fields, setFields, generatedFor, setGeneratedFor, options, suggestions, setSuggestions, select, edit, topic, topicId, context, setContext, current, questions, batches, saveBatch, ideas, setIdeas, background, setBackground, propose, confirm }: Props) {
  const [replace, setReplace] = useState("");
  const [copied, setCopied] = useState("");
  const [settings, setSettings] = useState(false);
  const [terms, setTerms] = useState(selected?.every(w => current?.keywords.includes(w))
    ? selected : current?.keywords.slice(0, 5) ?? []);
  const pool = current?.keywords ?? [];
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const expandedButton = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController | null>(null);
  function savePool(next: string[], selected: string[]) {
    setTerms(selected);
    remember(selected);
    setReplace("");
    if (current && JSON.stringify(current.keywords) !== JSON.stringify(next))
      confirm({ ...current, keywords: next });
  }
  const focus = { direction: current?.direction, question: current?.title };
  const key = JSON.stringify([current?.id, focus, terms]);
  const batch = batches.get(key);
  const saved = questions.some(q => q.id === current?.id);

  function cancel() {
    active.current?.abort();
    setBusy("");
    setError("");
    setCopied("");
  }

  async function run(task: "P01" | "P02" | "recommend", directions: string[] = [], notes = background, nextBatch = false) {
    cancel();
    const controller = new AbortController();
    active.current = controller;
    const headers = { "Content-Type": "application/json", "x-undertext": "research" };
    try {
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
          notes = [notes, found.notice, ...excerpts].filter(Boolean).join("\n").slice(0, 2400);
          if (!settings) setBackground(notes);
        }
      }
      setBusy(task === "P01" ? "正在生成问题" : task === "P02" ? "正在生成检索词" : "正在检索书目并核对章节");
      const input = task === "P01" ? { task, topic, background: notes,
        directions: directions.length ? directions : undefined,
        previous: ideas.length ? ideas.slice(0, 5).map(i => i.title) : undefined } : task === "P02" ? { task, ...focus }
        : { task, ...focus, keywords: terms, cache: nextBatch ? batch?.cache : undefined };
      const response = await fetch("/research", {
        method: "POST", headers,
        body: JSON.stringify(input), signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) return setError(data.error || "请求失败，请重试。");
      if (task === "P01") {
        if (data.questions.length) {
          const candidates: Suggestion[] = data.questions;
          const fresh = candidates.filter(s => !options.some(q => q.title === s.question)).slice(0, 3);
          if (!fresh.length) return setError("没有新的问题，请调整领域或背景。");
          setFields(directions.join("、"));
          setBackground(notes);
          setSettings(false);
          select("");
          setIdeas(fresh
            .map(s => ({ id: crypto.randomUUID(), title: s.question, direction: s.direction, keywords: [] })));
          setGeneratedFor(directions.join("、") || "不限领域");
        }
        if (!data.questions.length) setError("暂时没有合适的问题，请补充背景或自行添加。");
      } else if (task === "P02") {
        if (data.keywords.length) {
          const merged = [...new Set([...pool, ...data.keywords])];
          if (merged.length > 30) setError("已达 30 个词的上限，请先编辑词库。");
          else savePool(merged, data.keywords);
        } else setError("暂时没有合适的检索词，可以手动输入。");
      } else if (current) {
        saveBatch(key, data);
      }
    } catch {
      if (!controller.signal.aborted) setError("连接中断，请重试。");
    } finally {
      if (!controller.signal.aborted) setBusy("");
    }
  }

  const suggest = useEffectEvent(() => {
    if (!options.length && !generatedFor) void run("P01");
    if (current?.direction && !current.keywords.length && !selected &&
        !questions.some(q => q.id === current.id)) void run("P02");
  });
  useEffect(() => {
    const button = expandedButton.current;
    const pane = button?.closest(".research-scroll");
    if (button && pane) {
      const top = button.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (top < 0 || top > pane.clientHeight - 260) pane.scrollTop += top - 12;
    }
    const timer = setTimeout(suggest, 0);
    return () => { clearTimeout(timer); active.current?.abort(); };
  }, []);

  function toggle(word: string) {
    cancel();
    if (terms.includes(word)) {
      savePool(pool, replace ? terms.map(w => w === word ? replace : w) : terms.filter(w => w !== word));
    } else if (terms.length === 5) {
      setReplace(replace === word ? "" : word);
    } else savePool(pool, [...terms, word]);
  }

  const feedback = <>
    {busy && <div className="tools"><small role="status">{busy}…</small><button onClick={cancel}>取消请求</button></div>}
    {error && <p role="alert">{error}</p>}
  </>;

  if (settings) return <Settings topic={topic} fields={fields} background={background} context={context}
    suggestions={suggestions} setSuggestions={setSuggestions} busy={busy} error={error}
    close={() => { cancel(); setSettings(false); }}
    generate={(chosen, notes) => run("P01", chosen, notes)}/>;

  return <section className="research">
    <div className="question-head">
      <h2>研究问题</h2>
      <button onClick={() => { cancel(); edit(); }}><Plus size={16}/>自拟</button>
      <button className="primary" onClick={() => { cancel(); setSettings(true); }}><Sparkles size={16}/>生成问题</button>
    </div>
    <div className="research-scroll">
      <small>生成范围 · {generatedFor || "不限领域"}</small>
      {!current && feedback}
      {options.map(q => {
        const expanded = current?.id === q.id;
        return <div className="research-question" key={q.id}>
          <button className="question-toggle" ref={expanded ? expandedButton : null} aria-expanded={expanded}
            onClick={() => { cancel(); select(expanded ? "" : q.id); }}>
            <span><small>{q.direction || "自定义"}{questions.some(item => item.id === q.id) && " · 已加入正文"}</small>{q.title}</span>
            <ChevronDown size={18}/>
          </button>
          {expanded && <div className="question-body">
            <div className="row">
              <strong>检索词 <small>{terms.length}/5</small></strong>
              <button className="quiet" onClick={() => { cancel(); edit(q); }}>编辑词库</button>
            </div>
            <div className="tools word-list">
              {pool.map(word => <button key={word} aria-pressed={terms.includes(word)} onClick={() => toggle(word)}>
                {terms.includes(word) && <Check size={14}/>}{word}</button>)}
            </div>
            {replace && <div className="tools"><small role="status">点一个已选词，用「{replace}」替换。</small>
              <button onClick={() => setReplace("")}>取消替换</button></div>}
            {feedback}
            {!q.direction ? <small>请在「编辑词库」中补充研究方向。</small> :
              !busy && !pool.length ? <button onClick={() => run("P02")}>生成检索词</button> :
              !batch && !busy && !replace && <small>{terms.length ? "调整选词后，在底部查找章节。" : "请选择至少一个检索词。"}</small>}
            {batch && <div className="row"><h2>推荐章节</h2>
              <button disabled={!!busy || batch.exhausted} onClick={() => run("recommend", [], background, true)}><RefreshCw size={15}/>换一批章节</button>
            </div>}
            {batch?.results.map((book, i) => <article key={JSON.stringify(book)}>
              <span aria-hidden="true" className="book-index">{String(i + 1).padStart(2, "0")}</span>
              <div className="book-result"><strong>{book.title}</strong>
                <button className="quiet" aria-label={"复制书名和目录 " + book.title} onClick={async () => {
                  const text = ["《" + book.title + "》", ...book.paths.map(path => path.join(" › "))].join("\n");
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopied(JSON.stringify(book));
                    setTimeout(() => setCopied(prev => prev === JSON.stringify(book) ? "" : prev), 1800);
                  } catch { setError("复制失败，请选中书名与目录手动复制。"); }
                }}>{copied === JSON.stringify(book) ? "已复制" : "复制"}</button>
                {book.paths.map((path, i) => <div key={i} className="chapter-path">{path.map((name, j) =>
                  <span key={j}>{name}</span>)}</div>)}
              </div>
            </article>)}
            {batch?.exhausted ? <p>当前候选已用完，请调整检索词。</p> :
              batch && !batch.results.length && <p>本批没有匹配的章节，可以换一批或调整检索词。</p>}
          </div>}
        </div>;
      })}
    </div>
    <div className="question-foot">
      <small title={current?.title}>{current ? "当前问题 · " + current.title : "展开一个问题后，可试搜或加入正文"}</small>
      <button disabled={!current || saved} onClick={() => current && propose(current)}>
        {saved ? <><Check size={16}/>已加入正文</> : <><Plus size={16}/>加入正文</>}</button>
      <button className="primary" disabled={!!busy || !terms.length || !current?.direction || !!replace}
        onClick={() => run("recommend")}><Search size={16}/>查找章节</button>
    </div>
  </section>;
}
