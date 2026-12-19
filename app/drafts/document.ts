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

export const extensions = [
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
