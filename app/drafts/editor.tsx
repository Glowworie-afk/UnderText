"use client";

import Link from "next/link";
import { Editor, type JSONContent } from "@tiptap/core";
import { Bold, Italic, List, Trash2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { discard, save, transition } from "./actions";
import Panel, { type Suggestion } from "../research/panel";
import type { Background } from "../../features/research/background";
import type { Batch } from "../../features/research/recommend";
import Books from "../library/books";
import type { Selection } from "../../features/library/store";
import Insight from "../library/insight";
import Highlights from "../library/highlights";
import { apply as applyHighlights } from "../library/actions";
import { extensions, questions, question, references, type Source, type Question } from "../../features/drafts/document";
import type { Version } from "../../features/drafts/store";

type Draft = Version & { sources: Source[]; title: string; content: string };

export default function DraftEditor({ draft, startResearch }: { draft: Draft; startResearch: boolean }) {
  const [ideas, setIdeas] = useState<Suggestion[]>([]);
  const [context, setContext] = useState<Background>();
  const [showBackground, setShowBackground] = useState(false);
  const [background, setBackground] = useState("");
  const [batches, setBatches] = useState(() => new Map<string, Batch>());
  const [tab, setTab] = useState(startResearch && draft.status === "draft" ? "研究取材" : "编辑板");
  const [insight, setInsight] = useState<Source>();
  const [sources] = useState(() => new Map(draft.sources.map(s => [s.id, s])));
  const [used, setUsed] = useState(new Set<number>());
  const isDraft = draft.status === "draft";
  const isEditing = draft.status === "editing";
  const title = useRef<HTMLInputElement>(null);
  const schedule = useRef<() => void>(() => {});
  const mount = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<Question>();
  const [items, setItems] = useState(() => questions(JSON.parse(draft.content)));
  const [active, setActive] = useState("");
  const [status, setStatus] = useState("已保存");
  const [locked, setLocked] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const version = useRef<Version>({ status: draft.status, id: draft.id, topicId: draft.topicId, revision: draft.revision });
  const flush = useRef<() => Promise<boolean>>(async () => true);
  const current = items.find(q => q.id === active) ?? items[0];

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let pending: JSONContent | undefined;
    let writing: Promise<boolean> | undefined;
    let conflict = false;

    async function drain() {
      while (pending) {
        const snapshot = pending;
        setStatus("保存中…");
        try {
          const revision = await save(version.current, JSON.stringify(snapshot), title.current?.value ?? draft.title);
          if (revision === null) {
            conflict = true;
            setStatus("版本冲突");
            return false;
          }
          version.current.revision = revision;
          if (pending === snapshot) pending = undefined;
        } catch {
          setStatus("保存失败");
          return false;
        }
      }
      setStatus("已保存");
      return true;
    }

    function commit() {
      clearTimeout(timer);
      if (conflict) return Promise.resolve(false);
      writing ??= drain().finally(() => { writing = undefined; });
      return writing;
    }
    flush.current = commit;

    const instance = new Editor({
      element: mount.current!, extensions: extensions(sources, isDraft), content: JSON.parse(draft.content),
      editorProps: {
        handleDOMEvents: { click: (_, event) => {
          const id = (event.target as HTMLElement).dataset.insight;
          if (!id) return false;
          setInsight(sources.get(Number(id)));
          return true;
        } },
        attributes: { role: "textbox", "aria-label": isDraft ? "编辑板" : "正文", "aria-multiline": "true" } },
      onUpdate({ editor }) {
        if (isDraft) setItems(questions(editor.getJSON()));
        schedule.current();
      },
    });
    editor.current = instance;
    schedule.current = () => {
      pending = instance.getJSON();
      if (conflict) return;
      setStatus("待保存");
      clearTimeout(timer);
      timer = setTimeout(commit, 2000);
    };

    function guard(e: BeforeUnloadEvent) {
      if (pending) e.preventDefault();
    }
    async function navigate(e: MouseEvent) {
      const link = (e.target as Element).closest("a");
      const create = (e.target as Element).closest<HTMLButtonElement>("button.new");
      if (!pending || (!link && !create) || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (await commit()) {
        if (link) window.location.assign(link.href);
        else create?.click();
      }
    }
    window.addEventListener("beforeunload", guard);
    document.addEventListener("click", navigate, true);
    return () => {
      clearTimeout(timer);
      instance.destroy();
      window.removeEventListener("beforeunload", guard);
      document.removeEventListener("click", navigate, true);
    };
  }, [draft.content, draft.title, isDraft, sources]);

  function switchTab(next: string) {
    if (next === "同步划线") setUsed(references(editor.current!.getJSON(), current?.id || ""));
    setTab(next);
  }

  async function submitHighlights(selection: Selection, insert: boolean) {
    if (!insert) return (await applyHighlights(selection))?.entries;
    if (locked) return;
    setLocked(true);
    const instance = editor.current!;
    instance.setEditable(false, false);
    try {
      if (!await flush.current()) return;
      const result = await applyHighlights(selection, { ...version.current, section: current?.id || "" });
      if (result?.revision === undefined) {
        setStatus("版本冲突");
        return;
      }
      for (const entry of result.entries) sources.set(entry.id, entry);
      version.current.revision = result.revision;
      instance.commands.setContent(result.doc, { emitUpdate: false });
      setTab("编辑板");
      return result.entries;
    } finally {
      instance.setEditable(true, false);
      setLocked(false);
    }
  }

  function edit(q?: Question) {
    setEditing(q);
    dialog.current?.querySelector("form")?.reset();
    setInvalid(false);
    dialog.current?.showModal();
  }

  function removeQuestion(q: Question) {
    if (q.id) {
      if (!window.confirm(`删除「${q.title}」？编辑板中的问题标题会移除，正文和划线会保留。`)) return;
      const instance = editor.current!;
      instance.state.doc.descendants((node, pos) => {
        if (node.type.name === "question" && node.attrs.id === q.id)
          instance.commands.deleteRange({ from: pos, to: pos + node.nodeSize });
      });
    }
    setIdeas(ideas.filter(item => item.question !== q.title));
  }

  function updateQuestion(q: Question) {
    const instance = editor.current!;
    const tr = instance.state.tr;
    instance.state.doc.descendants((node, pos) => {
      if (node.type.name === "question" && node.attrs.id === q.id) tr.setNodeMarkup(pos, undefined, q);
    });
    instance.view.dispatch(tr);
  }

  function addQuestion(attrs: Question) {
    if (items.some(item => item.title === attrs.title)) return;
    const instance = editor.current!;
    instance.commands.insertContentAt(instance.state.doc.content.size, [
      { type: "question", attrs }, { type: "paragraph" },
    ]);
    setActive(attrs.id);
  }

  function apply(form: FormData) {
    const result = question.safeParse({
      id: editing?.id || crypto.randomUUID(),
      title: form.get("title"), direction: form.get("direction"),
      keywords: [...new Set(String(form.get("keywords")).split(/[、，,]/).map(s => s.trim()).filter(Boolean))],
    });
    if (!result.success) return setInvalid(true);
    const q = result.data;
    if (items.some(item => item.id !== q.id && item.title === q.title)) return setInvalid(true);
    if (editing?.id) { updateQuestion(q); setActive(q.id); }
    else addQuestion(q);
    dialog.current?.close();
  }

  async function finish(remove = false) {
    if (locked) return;
    if (remove && !window.confirm("确定删除这份草稿？文字将无法恢复，选题收藏会保留。")) return;
    setLocked(true);
    editor.current?.setEditable(false, false);
    try {
      if (await flush.current()) {
        let url: string | undefined;
        if (remove) {
          if (await discard(version.current)) url = "/?view=drafts";
        } else if (isDraft || isEditing) {
          const next = await transition(version.current);
          if (next === "editing") url = "/?view=recent&id=" + draft.id;
          if (next === "archived") url = "/?view=archive";
        } else {
          url = "/?view=archive&status=" + draft.status;
        }
        if (url) return window.location.replace(url);
        setStatus("版本冲突");
      }
    } catch {
      setStatus(remove ? "删除失败" : "操作失败");
    }
    editor.current?.setEditable(true, false);
    setLocked(false);
  }

  return <div className="draft">
    <div className="row">
      <Link prefetch={false} href={isDraft ? "/?view=drafts" : isEditing ? "/?view=recent" : "/?view=archive&status=" + draft.status}>
        ← {isDraft ? "全部草稿" : isEditing ? "最近编辑" : "归档"}
      </Link>
      <div className="buttons">
        {isDraft && <button disabled={locked} onClick={() => finish(true)}><Trash2 size={15}/>删除草稿</button>}
        <button className="primary" disabled={locked} onClick={() => finish()}>
          {isDraft ? "保存为文章" : isEditing ? "保存并归档" : "保存修改"}
        </button>
      </div>
    </div>
    {isDraft ? <>
    <div className="row topic-title">
      <h1>{draft.title}</h1>
      {tab === "研究取材" && <button aria-expanded={showBackground} onClick={() => setShowBackground(!showBackground)}>选题背景 {showBackground ? "⌃" : "⌄"}</button>}
    </div>
    <div className="tools writing-tabs">
      {["研究取材", "同步划线", "编辑板"].map(name => <button key={name} disabled={locked}
        aria-pressed={tab === name} onClick={() => switchTab(name)}>{name}</button>)}
    </div>
    {tab === "研究取材" && !locked && <Panel key={JSON.stringify(current) || "topic"} topic={draft.title} topicId={draft.topicId} context={context} setContext={setContext}
      showBackground={showBackground} select={setActive} remove={removeQuestion} edit={edit} current={current} questions={items} batches={batches}
      saveBatch={(key, batch) => setBatches(prev => new Map(prev).set(key, batch))}
      ideas={ideas} setIdeas={setIdeas} background={background} setBackground={setBackground}
      propose={item => addQuestion({ id: crypto.randomUUID(), title: item.question, direction: item.direction, keywords: [] })} confirm={updateQuestion}/>}
    <div hidden={tab !== "研究取材"}><Books key={current?.id || "manual"} keywords={current?.keywords || []}/></div>
    <div hidden={tab !== "同步划线"}><Highlights used={used} submit={submitHighlights}/></div>
    </> : <input aria-label="文章标题" placeholder="未命名文章" maxLength={150}
      disabled={locked} className="article-title" ref={title} defaultValue={draft.title}
      onChange={() => schedule.current()}/>}
    <div hidden={tab !== "编辑板"}>
    <div className="row toolbar">
      <strong>{isDraft ? "编辑板" : "正文"}</strong>
      <button aria-label="加粗" onClick={() => editor.current?.chain().focus().toggleBold().run()}><Bold size={16}/></button>
      <button aria-label="斜体" onClick={() => editor.current?.chain().focus().toggleItalic().run()}><Italic size={16}/></button>
      <button aria-label="列表" onClick={() => editor.current?.chain().focus().toggleBulletList().run()}><List size={16}/></button>
      <button aria-label="撤销" onClick={() => editor.current?.chain().focus().undo().run()}><Undo2 size={16}/></button>
      <small role="status">{status}</small>
    </div>
    {status === "保存失败" && <p role="alert">内容仍在本页。<button onClick={() => flush.current()}>重试保存</button></p>}
    {status === "版本冲突" && <p role="alert">稿件或状态已在另一处修改。请先复制本页内容，再刷新查看最新版本。
      <button onClick={() => navigator.clipboard.writeText(editor.current!.getText())}>复制本页文字</button></p>}
    {(status === "操作失败" || status === "删除失败") && <p role="alert">操作未完成，请重试。</p>}
    <div className="sheet" ref={mount}/>
    {insight && <Insight source={insight} close={() => setInsight(undefined)} onSave={updated => {
      sources.set(updated.id, updated);
      // Citations are atomic views. Refresh every occurrence without rewriting the manuscript.
      mount.current?.querySelectorAll(`[data-material="${updated.id}"]`).forEach(block => {
        block.querySelector(".insight")!.textContent = updated.personalInsight;
        block.querySelector("button")!.textContent = updated.personalInsight ? "编辑个人理解" : "添加个人理解";
      });
    }}/>}
    </div>
    <dialog ref={dialog} aria-label="研究问题">
      <form key={JSON.stringify(editing)} onSubmit={e => { e.preventDefault(); apply(new FormData(e.currentTarget)); }}>
        <h2>{editing?.id ? "修改问题" : "添加问题"}</h2>
        <label>研究问题<input name="title" required maxLength={200} defaultValue={editing?.title} placeholder="你想弄清楚什么？"/></label>
        <label>研究方向<input name="direction" maxLength={50} defaultValue={editing?.direction} placeholder="例如，心理学"/></label>
        <label>检索词<input name="keywords" defaultValue={editing?.keywords.join("、")} placeholder="用顿号或逗号分隔"/></label>
        {invalid && <p role="alert">请填写不重复的问题，检索词最多 30 个，每个不超过 80 字。</p>}
        <div className="buttons"><button type="button" onClick={() => dialog.current?.close()}>取消</button>
          <button className="primary">确认</button></div>
      </form>
    </dialog>
  </div>;
}
