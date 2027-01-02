# UnderText · 技术架构

[项目介绍](../README.md) · [产品需求](PRD.md) · [数据模型](DATA_MODEL.md) · [界面与交互](UI_DESIGN.md)

## 1. 系统概览

UnderText 是本机单人使用的 Next.js 应用。浏览器负责编辑与交互，服务端通过 Drizzle 读写本地 SQLite。写作、保存和归档只依赖这两部分。热点、新闻、微信读书和本地模型按需接入，任一服务不可用时，作者仍能继续写作。

```mermaid
flowchart TD
    UI["浏览器 · React 与 Tiptap"]
    subgraph APP["本机 Next.js 应用"]
        R["Server Components · 页面读取"]
        A["Server Actions · 保存与同步"]
        H["Route Handlers · 热点与研究"]
        F["业务模块 · features"]
        R --> F
        A --> F
        H --> F
    end
    UI -->|打开页面| R
    UI -->|提交操作| A
    UI -->|POST| H
    F --> DB[("本机 SQLite")]
    F --> L["本机 Ollama"]
    F --> N["外部服务 · 榜单、新闻、微信读书"]
```

箭头表示调用方向。页面渲染直接调用服务端查询函数。编辑器通过 Server Actions 保存稿件、操作收藏、同步划线。热点刷新走独立的 POST 路由，避免慢请求占用编辑器的操作队列。研究请求通过 Route Handler 返回完整 JSON，客户端可以取消请求。

## 2. 从界面定位代码

| 用户操作 | 应用入口 | 主要职责 |
| --- | --- | --- |
| 打开工作区、归档或素材库 | [页面](../app/page.tsx) | [工作区查询](../features/workspace.ts)按视图读取列表或单篇稿件及其引文 |
| 刷新与收藏热点 | [刷新路由](../app/discovery/route.ts) · [选题操作](../app/discovery/actions.ts) | [来源适配](../features/discovery/boards.ts)解析榜单，[选题存储](../features/discovery/store.ts)合并与清理记录 |
| 编辑、保存、归档 | [编辑器](../app/drafts/editor.tsx) · [稿件操作](../app/drafts/actions.ts) | [文档结构](../features/drafts/document.ts)定义问题和引用节点，[稿件存储](../features/drafts/store.ts)校验并写入 |
| 提问、选词、推荐章节 | [研究面板](../app/research/panel.tsx) · [研究路由](../app/research/route.ts) | [推荐流程](../features/research/recommend.ts)组合本地推理和书目查询 |
| 同步与引用划线 | [写作侧栏](../app/library/highlights.tsx) · [素材库](../app/library/history.tsx) | [微信读书客户端](../features/weread/client.ts)读取资料，[素材存储](../features/library/store.ts)处理收藏与引用 |

## 3. 写作与保存

编辑器停止输入约 2 秒后触发保存。同一页面串行提交，等待写入期间的新输入留到下一次提交。服务端校验文档和问题 ID，再从节点提取检索词与引用关系。

归档分两步完成。编辑器先等待保存成功，再用最新修订号执行归档。若另一页面在此期间写入，归档会被拒绝，之前保存的正文仍然保留。条件更新、外键和迁移详见[数据模型](DATA_MODEL.md)。

## 4. 外部请求与故障隔离

### 热点与新闻

热点页打开时及每小时请求刷新。服务端按来源在进程内限频，自动刷新间隔一小时，手动刷新间隔两分钟。单个来源失败时保留上次结果。应用关闭期间没有后台采集任务。

[背景路由](../app/research/background/route.ts)根据选题 ID 从本地读取来源和标题。[新闻检索](../features/research/background.ts)只发送受支持的公开榜单标题，跳过自拟选题。

### 本地推理与目录查询

研究路由将请求取消信号传给本机 Ollama 和微信读书。面板按问题及检索条件隔离候选和分页游标，避免迟到的结果覆盖当前问题。刷新页面会清空临时推荐。各阶段的模型输入、输出和校验见[提示词设计](PROMPT_DESIGN.md)。

### 微信读书划线

侧栏和素材库共用[分页迭代器](../app/library/history-batches.ts)。服务端按 `lastSort` 翻页，每次最多并发读取三本书。客户端合并并去重。游标停滞时终止翻页。用户停止同步后忽略尚未返回的批次，保留已加载的结果。

## 5. 本地运行边界

[数据库连接](../lib/db/index.ts)初始化 SQLite，开启外键并运行迁移。数据库与服务凭据由服务端访问。榜单、新闻、微信读书和本地推理均为可选依赖。新闻检索可单独关闭，未配置模型时仍可自拟问题、写作和同步划线。详见[配置与网络边界](../README.zh-CN.md#可选服务)。
