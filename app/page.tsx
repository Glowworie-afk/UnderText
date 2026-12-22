import Link from "next/link";
import Discovery from "./discovery/discovery";
import { listTopics } from "../features/discovery/store";
import ArchiveToggle from "./archive-toggle";
import DraftEditor from "./drafts/editor";
import NewTopic from "./drafts/new-topic";
import { Archive, BookOpen, HardDrive, Library, Radar } from "lucide-react";
import { and, desc, eq } from "drizzle-orm";
import { database } from "../lib/db";
import LibraryView from "./library/library";
import { favorites, citations } from "./library/store";
import { articles } from "../lib/db/schema";

const recentSection = { id: "recent", label: "最近编辑", icon: BookOpen, empty: "暂无文章", hint: "保存为文章后会出现在这里。" };
const sections = [
  { id: "discover", label: "热点发现", icon: Radar, empty: "暂无热点", hint: "可以先自定义选题。" },
  { id: "drafts", label: "写作工作区", icon: BookOpen, empty: "还没有草稿", hint: "选定热点或自拟题目后，草稿会出现在这里。" },
  { id: "library", label: "素材库", icon: Library, empty: "还没有收藏的划线", hint: "主动收藏的微信读书划线会保留书名和章节。" },
  { id: "archive", label: "归档", icon: Archive, empty: "暂无归档文章", hint: "保存并归档的文章会按发布状态整理。" },
];

async function workspace(section: string, id: string | undefined, published: boolean) {
  const db = await database();
  const status = section === "drafts" ? "draft" : section === "recent" ? "editing"
    : section === "archive" ? (published ? "published" : "archived") : null;
  const order = [desc(articles.updatedAt), desc(articles.id)];
  const recent = await db.select({ id: articles.id, title: articles.title })
    .from(articles).where(eq(articles.status, "editing")).orderBy(...order).limit(8);
  if (status) {
    const filter = eq(articles.status, status);
    const draft = id && Number.isSafeInteger(Number(id)) ? await db.select({
      id: articles.id, title: articles.title, topicId: articles.topicId, status: articles.status,
      revision: articles.revision, content: articles.content,
    }).from(articles).where(and(eq(articles.id, Number(id)), filter)).get() : undefined;
    const rows = draft ? [] : await db.select({
      id: articles.id, topicId: articles.topicId, title: articles.title, status: articles.status,
      revision: articles.revision, updatedAt: articles.updatedAt,
    }).from(articles).where(filter).orderBy(...order);
    return { recent, rows, draft: draft && { ...draft, sources: await citations(db, draft.id) }, total: rows.length };
  }
  if (section === "discover") return { recent, board: await listTopics(db, Math.floor(Date.now() / 1000)) };
  return { recent, library: await favorites(db) };
}

export default async function Home({ searchParams }: {
  searchParams: Promise<{ view?: string; id?: string; status?: string; research?: string }>;
}) {
  const { view, id, status, research } = await searchParams;
  const published = status === "published";
  const active = [...sections, recentSection].find(item => item.id === view) ?? sections[0];
  const data = await workspace(active.id, id, published).catch(() => null);
  const Icon = active.icon;
  return (
    <>
      <aside>
        <div className="brand"><span>U</span>UnderText</div>
        <NewTopic/>
        <nav aria-label="工作区">
          {sections.map(({ label, id, icon: Symbol }) => (
            <a key={id} href={`/?view=${id}`} aria-current={active.id === id ? "page" : undefined}>
              <Symbol size={18} />{label}
            </a>
          ))}
        </nav>
        <section className="recent">
          <h2>最近编辑</h2>
          {data?.recent.slice(0, 7).map(row => <a key={row.id} href={`/?view=recent&id=${row.id}`}
            aria-current={view === "recent" && id === String(row.id) ? "page" : undefined}>
            {row.title || "未命名文章"}</a>)}
          {data && data.recent.length > 7 && <Link prefetch={false} href={`/?view=recent`}>查看全部</Link>}
          {data?.recent.length === 0 && <p>暂无编辑中的文章</p>}
        </section>
        <footer><HardDrive size={16} />本地工作区</footer>
      </aside>
      <main>
        <header>工作区　/　{active.label}
          <span className={data ? "ready" : "failed"}>{data ? "本地数据库已连接" : "数据库不可用"}</span>
        </header>
        <div className="content">
          {data?.draft ? <DraftEditor key={data.draft.id} draft={data.draft} startResearch={research === "1"}/> : data?.library ? <LibraryView initial={data.library}/> : data?.board ? <Discovery initial={data.board}/> : <>
          <h1>{active.label}</h1>
          {id && data?.rows && <p role="alert">稿件已删除或状态已改变，请查看最近编辑或归档。</p>}
          {view === "archive" && <div className="tabs">
            <Link prefetch={false} href={`/?view=archive`} aria-current={!published ? "page" : undefined}>未发布</Link>
            <Link prefetch={false} href={`/?view=archive&status=published`} aria-current={published ? "page" : undefined}>已发布</Link>
            <small>发布状态只在本机记录</small>
          </div>}
          {data?.rows?.length ? data.rows.map(row =>
            <div className="record" key={row.id}>
              <a className="draft-link" href={`/?view=${active.id}&status=${row.status}&id=${row.id}`}>
                <strong>{row.title || "未命名文章"}</strong>
                <small>{new Date(row.updatedAt * 1000).toLocaleString("zh-CN")}</small>
              </a>
              {view === "archive" && <ArchiveToggle row={row}/>}
            </div>) :
          <section className="empty">
            <Icon size={36} strokeWidth={1.4} />
            {data ? <>
              <h2>{data.total ? `已有 ${data.total} 条记录` : active.empty}</h2>
              <p>{data.total ? "当前版本仅显示数量。" : active.hint}</p>
            </> : <div role="alert">
              <h2>无法读取本地数据</h2>
              <p>请检查 data 目录的读写权限和数据库迁移文件，然后刷新页面。</p>
            </div>}
          </section>}
          </>}
        </div>
      </main>
    </>
  );
}
