"use client";

import "./studio.css";
import Sources from "./sources";
import Link from "next/link";
import { Editor, type JSONContent } from "@tiptap/core";
import { BookOpen, Scan, X, Library, Bold, Italic, List, Trash2, Undo2 } from "lucide-react";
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
  const [fields, setFields] = useState("");
  const [generatedFor, setGeneratedFor] = useState("");
  const [selections, setSelections] = useState(() => new Map<string, string[]>());
  const [revision, setRevision] = useState(0);
  const manual = useRef<HTMLDetailsElement>(null);
  const [ideas, setIdeas] = useState<Suggestion[]>([]);
  const [context, setContext] = useState<Background>();
  const [showBackground, setShowBackground] = useState(false);
  const [background, setBackground] = useState("");
  const [batches, setBatches] = useState(() => new Map<string, Batch>());
  const [tab, setTab] = useState("研究取材");
  const [open, setOpen] = useState(startResearch);
  const [started, setStarted] = useState(startResearch);
  const [focus, setFocus] = useState(false);
  const [located, setLocated] = useState(false);
  const [length, setLength] = useState(0);
  const writable = draft.status === "draft" || draft.status === "editing";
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
  const [status, setStatus] = useState("已自动保存");
  const [locked, setLocked] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const version = useRef<Version>({ status: draft.status, id: draft.id, topicId: draft.topicId, revision: draft.revision });
  const flush = useRef<() => Promise<boolean>>(async () => true);
  const current = items.find(q => q.id === active) ?? items[0];

  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (focus) setFocus(false);
      else setOpen(false);
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [focus]);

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
      setStatus("已自动保存");
      return true;
    }

    function commit() {
      clearTimeout(timer);
      if (conflict) return Promise.resolve(false);
      writing ??= drain().finally(() => { writing = undefined; });
      return writing;
    }
    flush.current = commit;

    function refresh(editor: Editor) {
      const doc = editor.getJSON();
      if (writable) setItems(questions(doc));
      setLength(editor.state.doc.textContent.replace(/\s/g, "").length);
      setUsed(references(doc));
    }
    const instance = new Editor({
      element: mount.current!, extensions: extensions(sources, writable), content: JSON.parse(draft.content),
      editorProps: {
        handleDOMEvents: { click: (_, event) => {
          const id = (event.target as HTMLElement).dataset.insight;
          if (!id) return false;
          setInsight(sources.get(Number(id)));
          return true;
        } },
        attributes: { role: "textbox", "aria-label": isDraft ? "编辑板" : "正文", "aria-multiline": "true" } },
      onFocus: () => setLocated(true),
      onUpdate({ editor }) {
        refresh(editor);
        schedule.current();
      },
    });
    editor.current = instance;
    refresh(instance);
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
  }, [draft.content, draft.title, isDraft, sources, writable]);

  async function submitHighlights(selection: Selection | number, insert = true) {
    if (!insert) return (await applyHighlights(selection))?.entries;
    if (locked) return;
    setLocked(true);
    const instance = editor.current!;
    instance.setEditable(false, false);
    try {
      if (!await flush.current()) return;
      const caret = located ? instance.state.selection.to : undefined;
      const result = await applyHighlights(selection, { ...version.current, caret, section: current?.id || "" });
      if (result?.revision === undefined) {
        setStatus("版本冲突");
        return;
      }
      for (const entry of result.entries) sources.set(entry.id, entry);
      version.current.revision = result.revision;
      instance.commands.setContent(result.doc, { emitUpdate: false });
      setUsed(references(result.doc));
      setLength(instance.state.doc.textContent.replace(/\s/g, "").length);
      if (window.matchMedia("(max-width: 880px)").matches) setOpen(false);
      const id = result.entries.at(-1)?.id;
      let after = 0;
      instance.state.doc.descendants((node, pos) => {
        if (node.type.name === "citation" && node.attrs.materialId === id &&
            (!after || Math.abs(pos - (caret ?? 0)) < Math.abs(after - (caret ?? 0)))) after = pos + node.nodeSize;
      });
      if (after) {
        instance.commands.setTextSelection(after);
        const inserted = instance.view.nodeDOM(after - 1);
        if (inserted instanceof HTMLElement && !matchMedia("(prefers-reduced-motion: reduce)").matches)
          inserted.animate([{ backgroundColor: "#f4ddac" }, { backgroundColor: "#edf1e9" }], 1400);
        instance.commands.scrollIntoView();
        setLocated(true);
      }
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
    setLocated(false);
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
    if (editing?.id) {
      setSelections(prev => {
        const next = new Map(prev);
        next.delete(q.id);
        return next;
      });
      setRevision(r => r + 1);
      updateQuestion(q);
      setActive(q.id);
    } else addQuestion(q);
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
          if (next === "archived") url = "/?view=archive&archived=" + draft.id;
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

  return <div className={"draft studio" + (focus ? " focused" : "")}>
    <div className="studio-head">
      <Link prefetch={false} href={isDraft ? "/?view=drafts" : isEditing ? "/?view=recent" : "/?view=archive&status=" + draft.status}>
        ← {isDraft ? "全部草稿" : isEditing ? "最近编辑" : "归档"}
      </Link>
      <small role="status">{status}</small>
      <button onClick={() => setFocus(!focus)}><Scan size={16}/>{focus ? "退出专注" : "专注"}</button>
      {writable && <button className="primary" aria-expanded={open} onClick={() => {
        if (tab === "研究取材") setStarted(true);
        setOpen(!open);
      }}><BookOpen size={16}/>{open ? "收起资料" : "查找资料"}</button>}
      <button disabled={locked} onClick={() => finish()}>
        {isDraft ? "转为文章" : isEditing ? "归档文章" : "保存修改"}
      </button>
      {isDraft && <details><summary aria-label="更多操作">•••</summary>
        <button disabled={locked} onClick={() => finish(true)}><Trash2 size={15}/>删除草稿</button>
      </details>}
    </div>
    {status === "保存失败" && <p role="alert">内容仍在本页。<button onClick={() => flush.current()}>重试保存</button></p>}
    {status === "版本冲突" && <p role="alert">稿件或状态已在另一处修改。请先复制本页内容，再刷新查看最新版本。
      <button onClick={() => navigator.clipboard.writeText(editor.current!.getText())}>复制本页文字</button></p>}
    {(status === "操作失败" || status === "删除失败") && <p role="alert">操作未完成，请重试。</p>}
    <div className="studio-layout">
      <div className="paper">
        <div className="manuscript">
          <div className="landscape" aria-hidden="true"/>
          <small className="stage">UnderText　 /　 {isDraft ? "草稿" : isEditing ? "文章 · 已转入最近编辑" : "归档"}</small>
          {isDraft ? <h1>{draft.title}</h1> : <input aria-label="文章标题" placeholder="未命名文章" maxLength={150}
            disabled={locked} className="article-title" ref={title} defaultValue={draft.title}
            onChange={() => schedule.current()}/>}
          <div className="row toolbar">
            <button aria-label="加粗" onClick={() => editor.current?.chain().focus().toggleBold().run()}><Bold size={16}/></button>
            <button aria-label="斜体" onClick={() => editor.current?.chain().focus().toggleItalic().run()}><Italic size={16}/></button>
            <button aria-label="列表" onClick={() => editor.current?.chain().focus().toggleBulletList().run()}><List size={16}/></button>
            <button aria-label="撤销" onClick={() => editor.current?.chain().focus().undo().run()}><Undo2 size={16}/></button>
            <small>{length} 字</small>
          </div>
          <div className="sheet" ref={mount}/>
          {insight && <Insight source={insight} close={() => setInsight(undefined)} onSave={updated => {
            sources.set(updated.id, updated);
            // Citations are atomic views. Refresh every occurrence without rewriting the manuscript.
            mount.current?.querySelectorAll(`[data-material="${updated.id}"]`).forEach(block => {
              block.querySelector<HTMLElement>(".reader-note")!.hidden = !updated.personalInsight;
              block.querySelector(".insight")!.textContent = updated.personalInsight;
              block.querySelector("button")!.textContent = updated.personalInsight ? "编辑个人理解" : "添加个人理解";
            });
          }}/>}
        </div>
      </div>
      {writable && <div className="resources" hidden={!open || focus} role="region" aria-label="研究资料">
        <div className="row"><Library size={19}/><h2>研究资料</h2>
          <button aria-label="关闭资料" onClick={() => setOpen(false)}><X size={18}/></button></div>
        <div className="tools writing-tabs">
          {["研究取材", "同步划线", "素材库"].map(name => <button key={name} aria-pressed={tab === name}
            onClick={() => { if (name === "研究取材") setStarted(true); setTab(name); }}>{name}</button>)}
        </div>
        <fieldset disabled={locked}>
          <div hidden={tab !== "研究取材"}>
            <button className="background-toggle" aria-expanded={showBackground} onClick={() => setShowBackground(!showBackground)}>选题背景 {showBackground ? "⌃" : "⌄"}</button>
            {started && <Panel key={(current?.id || "topic") + revision}
              selected={current && selections.get(current.id)}
              remember={words => { if (current) setSelections(prev => new Map(prev).set(current.id, words)); }}
              fields={fields} setFields={setFields} generatedFor={generatedFor} setGeneratedFor={setGeneratedFor}
              openBooks={() => {
                if (manual.current) {
                  manual.current.open = true;
                  manual.current.querySelector("input")?.focus();
                }
              }} topic={draft.title} topicId={draft.topicId} context={context} setContext={setContext}
              showBackground={showBackground} select={id => { setLocated(false); setActive(id); }} remove={removeQuestion} edit={edit} current={current} questions={items} batches={batches}
              saveBatch={(key, batch) => setBatches(prev => new Map(prev).set(key, batch))}
              ideas={ideas} setIdeas={setIdeas} background={background} setBackground={setBackground}
              propose={item => addQuestion({ id: crypto.randomUUID(), title: item.question, direction: item.direction, keywords: [] })} confirm={updateQuestion}/>}
            <details ref={manual}><summary>手动搜索书籍</summary><Books key={current?.id || "manual"} keywords={current?.keywords || []}/></details>
          </div>
          {tab !== "研究取材" && <p className="target">插入位置 · {located ? "正文光标处" : current?.title || "文末"}</p>}
          <div hidden={tab !== "同步划线"}><Highlights used={used} submit={submitHighlights}/></div>
          {tab === "素材库" && <Sources sync={() => setTab("同步划线")} insert={submitHighlights}/>}
        </fieldset>
      </div>}
    </div>
    <dialog ref={dialog} aria-label="研究问题">
      <form key={JSON.stringify(editing)} onSubmit={e => { e.preventDefault(); apply(new FormData(e.currentTarget)); }}>
        <h2>{editing?.id ? "修改问题" : "添加问题"}</h2>
        <label>研究问题<input name="title" required maxLength={200} defaultValue={editing?.title} placeholder="你想弄清楚什么？"/></label>
        <label>研究方向<input name="direction" maxLength={50} defaultValue={editing?.direction} placeholder="例如，心理学"/></label>
        <small>自动推荐需要研究方向。可先留空，之后补填或直接手动搜书。</small>
        <label>检索词<input name="keywords" defaultValue={editing?.keywords.join("、")} placeholder="用顿号或逗号分隔"/></label>
        <small>最多保存 30 个词。每次打开默认选前 5 个，可换用备选词。</small>
        {invalid && <p role="alert">请填写不重复的问题，检索词最多 30 个，每个不超过 80 字。</p>}
        <div className="buttons"><button type="button" onClick={() => dialog.current?.close()}>取消</button>
          <button className="primary">确认</button></div>
      </form>
    </dialog>
  </div>;
}
