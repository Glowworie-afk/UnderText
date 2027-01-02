"use client";

import { useActionState, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { begin } from "./actions";

export default function NewTopic() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState("");
  const [error, submit, pending] = useActionState(async (_: string, form: FormData) => {
    const result = await begin(form);
    if (typeof result === "string") return result;
    window.location.replace("/?view=drafts&id=" + result.id);
    return "";
  }, "");
  return <>
    <button className="new" onClick={() => dialog.current?.showModal()}><Plus size={17}/>自定义选题</button>
    <dialog ref={dialog} aria-label="自定义选题">
      <form action={submit}>
        <h2>自定义选题</h2>
        <label>想探讨什么？<input autoFocus required name="title" maxLength={150}
          value={title} onChange={e => setTitle(e.target.value)} placeholder="例如，为什么休息时也会有负罪感？"/></label>
        <small>已有同名未归档稿件时将继续编辑。</small>
        {error && <p role="alert">{error}</p>}
        <div className="buttons">
          <button type="button" onClick={() => dialog.current?.close()}>取消</button>
          <button className="primary" disabled={!title.trim() || pending}>进入工作区</button>
        </div>
      </form>
    </dialog>
  </>;
}
