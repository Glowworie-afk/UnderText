import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText } from "ai";
import { z } from "zod";
import { prompts } from "./prompts";

const text = z.string().trim().min(1);
const id = z.string().min(1).refine(s => s.trim() === s);
const bookOutput = (bookId: z.ZodType<string>) => z.strictObject({ bookIds: z.array(bookId).max(6) });
const chapterOutput = (bookId: z.ZodType<string>, uid: z.ZodType<string>) =>
  z.strictObject({ selections: z.array(z.strictObject({
    bookId, chapterUids: z.array(uid).min(1).max(3),
  })).max(1) });

const outputs = {
  fields: z.strictObject({ fields: z.array(text.max(50)).max(6) }),
  P01: z.strictObject({ questions: z.array(z.strictObject({
    question: text.max(200), direction: text.max(50),
  })).max(5) }),
  P02: z.strictObject({ keywords: z.array(text.max(80)).max(5) }),
  P03: bookOutput(id),
  P04: chapterOutput(id, id),
};

// Restrict generation to this request's candidates, then verify membership again in recommend.ts.
function outputSchema(task: keyof typeof outputs, input: unknown) {
  if (task === "P03") {
    const { books } = z.object({ books: z.array(z.object({ bookId: id })).min(1) }).parse(input);
    return bookOutput(z.enum(books.map(b => b.bookId)));
  }
  if (task === "P04") {
    const { books: [book] } = z.object({ books: z.tuple([z.object({
      bookId: id, chapters: z.array(z.object({ chapterUid: id })).min(1),
    })]) }).parse(input);
    return chapterOutput(z.literal(book.bookId), z.enum(book.chapters.map(c => c.chapterUid)));
  }
  return outputs[task];
}

const stages = { fields: "推荐领域", P01: "生成问题", P02: "生成检索词", P03: "筛选书籍", P04: "筛选章节" };
export class ModelError extends Error {}
export type Generate = (task: keyof typeof prompts, input: unknown) => Promise<unknown>;

export async function ask<K extends keyof typeof outputs>(generate: Generate, task: K, input: unknown) {
  const parsed = outputs[task].safeParse(await generate(task, input));
  if (!parsed.success) throw new ModelError(`${stages[task]}时模型返回的格式不符合要求，请重试。`);
  return parsed.data as z.infer<(typeof outputs)[K]>;
}

const host = "http://127.0.0.1:11434";
const provider = createOpenAICompatible({
  name: "ollama", baseURL: host + "/v1",
  fetch: (url, options) => fetch(url, { ...options, cache: "no-store", redirect: "error" }),
});

export async function localModel(signal: AbortSignal): Promise<Generate> {
  const name = process.env.OLLAMA_MODEL?.trim();
  if (!name || /cloud/i.test(name)) throw new ModelError("未配置本地模型。请设置 OLLAMA_MODEL，或继续写作。");
  const temperature = Number(process.env.OLLAMA_TEMPERATURE ?? 0.3);
  if (!(temperature >= 0 && temperature <= 2)) throw new ModelError("OLLAMA_TEMPERATURE 应在 0 到 2 之间。");
  try {
    const response = await fetch(host + "/api/show", {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", redirect: "error",
      body: JSON.stringify({ model: name }), signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) throw Error();
    const info = await response.json();
    if (info.remote_model || info.remote_host || !info.details) throw Error();
  } catch {
    throw new ModelError("无法确认本机 Ollama 模型可用，请检查服务和模型名。");
  }
  return async (task, input) => {
    try {
      const result = await generateText({
        model: provider.chatModel(name), system: prompts[task], prompt: JSON.stringify(input),
        providerOptions: { ollama: {
          reasoning_effort: "none",
          response_format: {
            type: "json_schema",
            json_schema: { name: task, strict: true, schema: z.json().parse(z.toJSONSchema(outputSchema(task, input))) },
          },
        } },
        temperature, maxRetries: 0, maxOutputTokens: 1200,
        abortSignal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
      });
      return JSON.parse(result.text);
    } catch {
      throw new ModelError(`${stages[task]}时本地模型未完成或未返回有效 JSON，请重试。`);
    }
  };
}
