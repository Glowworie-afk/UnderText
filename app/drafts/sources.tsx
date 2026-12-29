import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import SourceText from "../library/source-text";
import type { Source } from "../../features/drafts/document";
import { loadFavorites } from "../library/actions";

export default function Sources({ insert, sync }: { sync: () => void; insert: (id: number) => Promise<Source[] | undefined> }) {
  const [rows, setRows] = useState<Source[]>([]);
  const [query, setQuery] = useState("");
  const [empty, setEmpty] = useState(false);
  const [message, setMessage] = useState("正在读取收藏…");
  useEffect(() => {
    loadFavorites().then(items => {
      setRows(items);
      setEmpty(!items.length);
      setMessage(items.length ? "" : "还没有收藏，可以从同步划线中收藏。");
    }).catch(() => setMessage("读取失败，请重新打开素材库。"));
  }, []);
  const matches = rows.filter(r => [r.bookTitle, r.chapter, r.personalInsight, r.excerpt].join(" ")
    .toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="materials">
    <input type="search" aria-label="搜索收藏" placeholder="搜索书名、章节或个人理解" value={query}
      onChange={e => { setQuery(e.target.value); if (rows.length) setMessage(""); }}/>
    <small aria-live="polite">{message || (!matches.length && "没有匹配的收藏")}</small>
    {empty && <div><button onClick={sync}>去同步划线</button></div>}
    {matches.map(item => <article key={item.id}>
      <SourceText item={item}/>
      <div><button onClick={async () => {
        try {
          if (await insert(item.id)) setMessage("已在文中引用。");
        } catch { setMessage("插入失败，请重新打开素材库后重试。"); }
      }}><Plus size={15}/>插入引用</button></div>
    </article>)}
  </section>;
}
