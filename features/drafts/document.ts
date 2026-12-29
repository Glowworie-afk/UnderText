import { Node, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { z } from "zod";

export const question = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200),
  direction: z.string().trim().max(50),
  keywords: z.array(z.string().trim().min(1).max(80)).max(30),
});
export type Question = z.infer<typeof question>;

const QuestionNode = Node.create({
  name: "question",
  group: "block",
  atom: true,
  addAttributes: () => ({ id: {}, title: {}, direction: {}, keywords: {} }),
  renderHTML: ({ node }) => [
    "div", { class: "question", id: "q-" + node.attrs.id },
    ["small", node.attrs.direction || "研究问题"], ["h2", node.attrs.title],
  ],
  renderText: ({ node }) => node.attrs.title,
});

export function sourceLabel(source: Source) {
  const time = source.highlightedAt ? " · " + new Date(source.highlightedAt * 1000).toLocaleString("sv-SE") : "";
  return "《" + source.bookTitle + "》 · " + (source.chapter || "章节未知") + time;
}

export const extensions = (sources = new Map<number, Source>(), editableNotes = false) => [
  Node.create({
    name: "citation", group: "block", atom: true,
    addAttributes: () => ({ materialId: {} }),
    renderHTML: ({ node }) => {
      const source = sources.get(node.attrs.materialId);
      if (!source) return ["div", { class: "citation" }, "来源缺失"];
      return ["div", { class: "citation", "data-material": source.id },
        ...(source.excerpt ? [["div", { class: "source-quote" },
          ["strong", "原文"], ["p", source.excerpt]] as const] : []),
        ["small", sourceLabel(source)],
        ["div", { class: "reader-note", hidden: source.personalInsight ? null : "hidden" },
          ["strong", "我的理解"], ["p", { class: "insight" }, source.personalInsight]],
        ...(editableNotes ? [["button", { type: "button", "data-insight": source.id },
          source.personalInsight ? "编辑个人理解" : "添加个人理解"] as const] : [])];
    },
    renderText: ({ node }) => {
      const source = sources.get(node.attrs.materialId);
      return source ? [source.excerpt && "原文：" + source.excerpt, sourceLabel(source), source.personalInsight && "我的理解：" + source.personalInsight].filter(Boolean).join("\n") : "";
    },
  }),
  StarterKit.configure({ link: false, heading: false, codeBlock: false }),
  QuestionNode,
];

export function questions(doc: JSONContent): Question[] {
  const result: Question[] = [];
  function visit(node: JSONContent) {
    if (node.type === "question") result.push(question.parse(node.attrs));
    node.content?.forEach(visit);
  }
  visit(doc);
  return result;
}

export type Source = { highlightedAt?: number | null; personalInsight: string; id: number; bookTitle: string; chapter: string | null; excerpt: string | null };

export function references(doc: JSONContent, section?: string) {
  const ids = new Set<number>();
  let current = "";
  function visit(node: JSONContent) {
    if (node.type === "question") current = node.attrs?.id;
    if (node.type === "citation" && (section === undefined || section === current))
      ids.add(z.int().positive().parse(node.attrs?.materialId));
    node.content?.forEach(visit);
  }
  visit(doc);
  return ids;
}
