import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText } from "ai";
import { z } from "zod";
import { prompts } from "./prompts";

const text = z.string().trim().min(1);
const id = z.string().min(1).refine(s => s.trim() === s);
const outputs = {
  P01: z.strictObject({ questions: z.array(z.strictObject({
    question: text.max(200), direction: text.max(50),
  })).max(5) }),
  P02: z.strictObject({ keywords: z.array(text.max(80)).max(5) }),
  P03: z.strictObject({ bookIds: z.array(id).max(6) }),
  P04: z.strictObject({ selections: z.array(z.strictObject({
    bookId: id, chapterUids: z.array(id).min(1).max(3),
  })).max(3) }),
};
export class ModelError extends Error {}
export type Generate = (task: keyof typeof prompts, input: unknown) => Promise<unknown>;

export async function ask<K extends keyof typeof outputs>(generate: Generate, task: K, input: unknown) {
  const parsed = outputs[task].safeParse(await generate(task, input));
  if (!parsed.success) throw new ModelError("模型返回的格式不符合要求，请重试。");
  return parsed.data as z.infer<(typeof outputs)[K]>;
}

const host = "http://127.0.0.1:11434";
const provider = createOpenAICompatible({
  name: "ollama", baseURL: host + "/v1",
  fetch: (url, options) => fetch(url, { ...options, cache: "no-store", redirect: "error" }),
});

export async function localModel(signal: AbortSignal): Promise<Generate> {
  const name = process.env.OLLAMA_MODEL?.trim();
  if (!name || /cloud/i.test(name)) throw new ModelError("未配置本地模型。请设置 OLLAMA_MODEL，或继续手动搜书。");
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
    throw new ModelError("无法确认本机 Ollama 模型可用，请检查服务和模型名，或手动搜书。");
  }
  return async (task, input) => {
    try {
      const result = await generateText({
        model: provider.chatModel(name), system: prompts[task], prompt: JSON.stringify(input),
        providerOptions: { ollama: { reasoning_effort: "none", response_format: { type: "json_object" } } },
        temperature, maxRetries: 0, maxOutputTokens: 1200,
        abortSignal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
      });
      return JSON.parse(result.text);
    } catch {
      throw new ModelError("本地模型未完成或未返回有效 JSON，请重试或手动搜书。");
    }
  };
}
