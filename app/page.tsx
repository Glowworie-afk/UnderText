import { workspace } from "../features/workspace";
import Link from "next/link";
import Discovery from "./discovery/discovery";
import ArchiveToggle from "./archive-toggle";
import DraftEditor from "./drafts/editor";
import NewTopic from "./drafts/new-topic";
import { Archive, BookOpen, Library, Radar } from "lucide-react";
import LibraryView from "./library/library";

const sections = [
  { id: "discover", label: "热点发现", icon: Radar, empty: "暂无热点", hint: "可以先自定义选题。" },
  { id: "drafts", label: "写作工作区", icon: BookOpen, empty: "还没有未归档的稿件", hint: "选定热点或自拟题目后，草稿和编辑中的文章都会显示在这里。" },
  { id: "library", label: "素材库", icon: Library, empty: "还没有收藏的划线", hint: "主动收藏的微信读书划线会保留书名和章节。" },
  { id: "archive", label: "归档", icon: Archive, empty: "暂无归档文章", hint: "归档后的文章会按发布状态整理。" },
];

export default async function Home({ searchParams }: {
  searchParams: Promise<{ view?: string; id?: string; status?: string; research?: string; archived?: string }>;
}) {
  const { view: requested, id, status, research, archived } = await searchParams;
  const view = requested === "recent" ? "drafts" : requested;
  const published = status === "published";
  const active = sections.find(item => item.id === view) ?? sections[0];
  const data = await workspace(active.id, id, published).catch(() => null);
  const Icon = active.icon;
  return (
    <>
      <aside>
        <div className="brand"><span aria-hidden="true" />UnderText</div>
        <NewTopic/>
        <nav aria-label="工作区">
          {sections.map(({ label, id, icon: Symbol }) => (
            <a key={id} href={`/?view=${id}`} aria-current={active.id === id ? "page" : undefined}>
              <Symbol size={18} />{label}
            </a>
          ))}
        </nav>
      </aside>
      <main>
        <header>工作区　/　{active.label}
          <span className={data ? "ready" : "failed"}>{data ? "本地数据库已连接" : "数据库不可用"}</span>
        </header>
        <div className="content">
          {data?.draft ? <DraftEditor key={data.draft.id} draft={data.draft} startResearch={research === "1"}/> : data?.library ? <LibraryView initial={data.library}/> : data?.board ? <Discovery initial={data.board}/> : <>
          {id && data?.rows && <p role="alert">稿件已删除或状态已改变，请查看写作工作区或归档。</p>}
          {view === "archive" && data?.rows?.some(row => String(row.id) === archived && row.status === "archived") &&
            <p role="status">文章已归档，可在「归档 · 未发布」中找到。</p>}
          {view === "archive" && <div className="tabs">
            <Link prefetch={false} href={`/?view=archive`} aria-current={!published ? "page" : undefined}>未发布</Link>
            <Link prefetch={false} href={`/?view=archive&status=published`} aria-current={published ? "page" : undefined}>已发布</Link>
            <small>发布状态只在本机记录</small>
          </div>}
          {data?.rows?.length ? data.rows.map(row =>
            <div className="record" key={row.id}>
              <a className="draft-link" href={`/?view=${active.id}&status=${row.status}&id=${row.id}`}>
                <strong>{row.title || "未命名文章"}</strong>
                <small>{active.id === "drafts" && (row.status === "draft" ? "草稿 · " : "编辑中 · ")}
                  {new Date(row.updatedAt * 1000).toLocaleString("zh-CN")}</small>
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
