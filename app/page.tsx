import DraftEditor from "./drafts/editor";
import NewTopic from "./drafts/new-topic";
import { Archive, BookOpen, HardDrive, Library, Radar } from "lucide-react";
import { and, desc, eq, gte, inArray, ne } from "drizzle-orm";
import { database } from "../lib/db";
import { articles, materials, topics } from "../lib/db/schema";

const sections = [
  { id: "discover", label: "热点发现", icon: Radar, empty: "近 72 小时暂无热点", hint: "接入榜单后，这里会按平台展示热点。" },
  { id: "drafts", label: "写作工作区", icon: BookOpen, empty: "还没有草稿", hint: "选定热点或自拟题目后，草稿会出现在这里。" },
  { id: "library", label: "素材库", icon: Library, empty: "还没有收藏的划线", hint: "主动收藏的微信读书划线会保留书名和章节。" },
  { id: "archive", label: "归档", icon: Archive, empty: "暂无归档文章", hint: "保存并归档的文章会按发布状态整理。" },
];

async function workspace(section: string, id?: string) {
  const db = await database();
  const recent = await db.select({ id: articles.id, title: articles.title })
    .from(articles).where(eq(articles.status, "editing")).orderBy(desc(articles.updatedAt)).limit(7);
  if (section === "drafts") {
    const drafts = await db.select({ id: articles.id, title: articles.title, updatedAt: articles.updatedAt })
      .from(articles).where(eq(articles.status, "draft"))
      .orderBy(desc(articles.updatedAt), desc(articles.id));
    const selected = drafts.find(row => String(row.id) === id);
    const draft = selected && await db.select({
      id: articles.id, title: articles.title, topicId: articles.topicId,
      revision: articles.revision, content: articles.content,
    }).from(articles).where(and(eq(articles.id, selected.id), eq(articles.status, "draft"))).get();
    return { recent, drafts, draft, total: drafts.length };
  }
  const cutoff = Math.floor(Date.now() / 1000) - 72 * 3600;
  const total = section === "discover"
    ? await db.$count(topics, and(ne(topics.source, "manual"), gte(topics.lastSeenAt, cutoff)))
    : section === "library"
      ? await db.$count(materials, eq(materials.isFavorite, true))
      : await db.$count(articles, inArray(articles.status, ["archived", "published"]));
  return { recent, total };
}

export default async function Home({ searchParams }: {
  searchParams: Promise<{ view?: string; id?: string }>;
}) {
  const { view, id } = await searchParams;
  const active = sections.find(item => item.id === view) ?? sections[0];
  const data = await workspace(active.id, id).catch(() => null);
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
          {data?.recent.map(row => <p key={row.id}>{row.title || "未命名文章"}</p>)}
          {data?.recent.length === 0 && <p>暂无编辑中的文章</p>}
        </section>
        <footer><HardDrive size={16} />本地工作区</footer>
      </aside>
      <main>
        <header>工作区　/　{active.label}
          <span className={data ? "ready" : "failed"}>{data ? "本地数据库已连接" : "数据库不可用"}</span>
        </header>
        <div className="content">
          {data?.draft ? <DraftEditor key={data.draft.id} draft={data.draft}/> : <>
          <h1>{active.label}</h1>
          {id && data?.drafts && <p role="alert">草稿已删除或已成文，请查看最近编辑或归档。</p>}
          {data?.drafts?.length ? data.drafts.map(row =>
            <a className="draft-link" key={row.id} href={`/?view=drafts&id=${row.id}`}>
              <strong>{row.title}</strong><small>{new Date(row.updatedAt * 1000).toLocaleString("zh-CN")}</small>
            </a>) :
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
