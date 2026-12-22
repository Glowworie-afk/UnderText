import { localModel, ModelError } from "../../features/research/model";
import { requestSchema, research } from "../../features/research/recommend";
import { ReadError } from "../../features/weread/client";

export async function POST(request: Request) {
  if (request.headers.get("x-undertext") !== "research") return new Response(null, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "请检查问题、研究方向和检索词。" }, { status: 400 });
  try {
    const model = await localModel(request.signal);
    return Response.json(await research(parsed.data, model, request.signal));
  } catch (e) {
    const error = e instanceof ModelError || e instanceof ReadError ? e.message : "微信读书未能返回可用资料，请稍后重试。";
    return Response.json({ error }, { status: 502 });
  }
}
