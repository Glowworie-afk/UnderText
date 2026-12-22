import { eq } from "drizzle-orm";
import { z } from "zod";
import { database } from "../../../lib/db";
import { topics } from "../../../lib/db/schema";
import { lookup } from "../../../features/research/background";

export async function POST(request: Request) {
  if (request.headers.get("x-undertext") !== "research") return new Response(null, { status: 403 });
  const id = z.int().positive().safeParse(await request.json().catch(() => null));
  if (!id.success) return new Response(null, { status: 400 });
  const db = await database();
  const topic = await db.select({ source: topics.source, title: topics.title })
    .from(topics).where(eq(topics.id, id.data)).get();
  if (!topic) return new Response(null, { status: 404 });
  return Response.json(await lookup(topic, request.signal));
}
