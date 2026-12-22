"use client";

import { useState } from "react";
import { transition } from "./drafts/actions";
import type { Version } from "../features/drafts/store";

export default function ArchiveToggle({ row }: { row: Version }) {
  const [state, setState] = useState("");
  const published = row.status === "published";
  async function toggle() {
    if (published && !confirm("改为未发布并清除本地发布时间和链接？不会影响平台上的内容。")) return;
    setState("保存中");
    try {
      const next = await transition(row);
      if (!next) return setState("记录已变更，请刷新");
      window.location.replace("/?view=archive&status=" + next);
    } catch {
      setState("保存失败，请重试");
    }
  }
  return <div>
    <button disabled={state === "保存中"} onClick={toggle}>{published ? "改为未发布" : "标记已发布"}</button>
    {state && <small role="status">{state}</small>}
  </div>;
}
