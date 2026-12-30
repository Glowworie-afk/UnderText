import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import type { Background } from "../../features/research/background";

export type FieldSuggestions = { topic: string; fields: string[] };
type Props = {
  topic: string;
  fields: string;
  background: string;
  context?: Background;
  suggestions?: FieldSuggestions;
  setSuggestions: (data: FieldSuggestions) => void;
  busy: string;
  error: string;
  close: () => void;
  generate: (fields: string[], notes: string) => void;
};

export default function Settings({ topic, fields, background, context, suggestions, setSuggestions,
  busy, error, close, generate }: Props) {
  const [chosen, setChosen] = useState(fields.split("、").filter(Boolean));
  const [custom, setCustom] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [notes, setNotes] = useState(background);
  const [failed, setFailed] = useState("");
  const recommended = suggestions?.topic === topic ? suggestions.fields : undefined;
  const choices = [...new Set([...(recommended ?? []), ...fields.split("、").filter(Boolean), ...custom])];
  const typed = input.split(/[、，,]/).map(v => v.trim()).filter(Boolean);
  const combined = [...new Set([...chosen, ...typed])];
  const invalid = combined.length > 10 || combined.some(v => v.length > 50);

  useEffect(() => {
    if (recommended || !topic) return;
    const controller = new AbortController();
    fetch("/research", {
      method: "POST", headers: { "Content-Type": "application/json", "x-undertext": "research" },
      body: JSON.stringify({ task: "fields", topic }), signal: controller.signal,
    }).then(async res => {
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.fields)) throw Error();
      if (!controller.signal.aborted) setSuggestions({ topic, fields: data.fields });
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(topic);
    });
    return () => controller.abort();
  }, [topic, recommended, setSuggestions]);

  function add() {
    if (!typed.length || invalid) return;
    setCustom([...new Set([...custom, ...typed])]);
    setChosen(combined);
    setInput("");
  }

  return <section className="research settings" aria-label="生成研究问题" onKeyDown={e => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
  }}>
    <div className="question-head"><h2>生成研究问题</h2><button className="quiet" onClick={close}>关闭</button></div>
    <div className="research-scroll">
      <div className="topic-preview"><small>当前选题</small>{topic || "未命名文章"}</div>
      <div className="row"><strong>从哪些领域切入？</strong><small>可多选</small></div>
      <p>{recommended?.length ? "根据选题推荐，留空则不限领域。" :
        failed === topic || recommended ? "暂无推荐，可自行输入或留空。" : "正在根据选题推荐领域…"}</p>
      <div className="tools word-list">
        {choices.map(field => {
          const picked = chosen.includes(field);
          return <button key={field} aria-pressed={picked} disabled={!!busy || (!picked && chosen.length >= 10)}
            onClick={() => setChosen(picked ? chosen.filter(v => v !== field) : [...chosen, field])}>
            {picked && <Check size={14}/>}{field}</button>;
        })}
      </div>
      <form className="field-input" onSubmit={e => { e.preventDefault(); add(); }}>
        <input aria-label="自定义领域" placeholder="也可以输入其他领域" value={input}
          disabled={!!busy} onChange={e => setInput(e.target.value)}/>
        <button disabled={!!busy || invalid || !typed.length}>添加</button>
      </form>
      {invalid && <small role="alert">最多 10 个领域，每个不超过 50 字。</small>}
      <strong>补充选题背景 <small>（可选）</small></strong>
      <p>仅用于生成研究问题，不会写进正文。</p>
      <textarea aria-label="选题背景" rows={4} maxLength={2400} value={notes} disabled={!!busy}
        placeholder="例如：我在咖啡馆也能专注，想比较两种公共空间的差别。"
        onChange={e => setNotes(e.target.value)}/>
      {context?.sources.map((source, i) => <div key={source.url} className="background-source">
        <a href={source.url} target="_blank" rel="noopener noreferrer">[{i + 1}] {source.title} ↗</a>
      </div>)}
      <p>自拟问题和已加入正文的问题会保留。</p>
      {busy && <small role="status">{busy}…</small>}
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="question-foot">
      <button onClick={close}>取消</button>
      <button className="primary" disabled={!!busy || invalid || !topic}
        onClick={() => generate(combined, notes)}>生成新问题</button>
    </div>
  </section>;
}
