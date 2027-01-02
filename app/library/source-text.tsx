import { sourceLabel, type Source } from "../../features/drafts/document";

export default function SourceText({ item }: { item: Source }) {
  return <>
    {!item.excerpt && <small>仅有出处 · 暂无原文</small>}
    {item.excerpt && <div className="source-quote"><strong>原文</strong><p>{item.excerpt}</p></div>}
    <small>{sourceLabel(item)}</small>
    {item.personalInsight && <div className="reader-note"><strong>我的理解</strong><p>{item.personalInsight}</p></div>}
  </>;
}
