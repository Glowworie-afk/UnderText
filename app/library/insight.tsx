import { useEffect, useRef, useState } from "react";
import { sourceLabel, type Source } from "../../features/drafts/document";
import { editInsight } from "./actions";

export default function Insight({ source, onSave, close }: {
  source: Source; onSave: (source: Source) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function save(value: string) {
    setBusy(true);
    try {
      const updated = await editInsight(source.id, source.personalInsight, value);
      if (!updated) return setError("素材已变更，请先复制想法，刷新后重试。");
      onSave(updated);
      close();
    } catch { setError("保存失败，请重试。"); }
    finally { setBusy(false); }
  }
  return <dialog ref={dialog} onCancel={e => busy ? e.preventDefault() : close()} aria-label="个人理解">
    <form onSubmit={e => {
      e.preventDefault();
      void save(String(new FormData(e.currentTarget).get("insight")));
    }}>
      <h2>个人理解</h2>
      <small>{sourceLabel(source)}</small>
      <textarea autoFocus aria-label="个人理解" name="insight" rows={5} maxLength={3000}
        disabled={busy} defaultValue={source.personalInsight} placeholder="写下你的想法…"/>
      <small>保存后，所有引用这条素材的稿件都会显示更新后的理解。</small>
      {error && <p role="alert">{error}</p>}
      <div className="buttons">
        <button type="button" disabled={busy} onClick={close}>取消</button>
        <button className="primary" disabled={busy}>保存理解</button>
      </div>
    </form>
  </dialog>;
}
