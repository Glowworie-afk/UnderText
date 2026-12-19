import { database } from "../../lib/db";
import { fetchFeed, type Feed } from "../../features/discovery/boards";
import { cleanup, collect, listTopics } from "../../features/discovery/store";

const now = () => Math.floor(Date.now() / 1000);
const lastAttempt = new Map<Feed, number>();
const failed = new Set<Feed>();

// Keep slow upstream requests off the editor's serial Server Action queue.
export async function POST(request: Request) {
  if (request.headers.get("x-undertext") !== "discovery") return new Response(null, { status: 403 });
  const force = new URL(request.url).searchParams.has("force");
  const db = await database();
  const enabled: Feed[] = process.env.UNDERTEXT_OFFLINE === "1" ? [] : ["bilibili", "douban"];
  if (enabled.length && process.env.UNDERTEXT_ZHIHU === "1") enabled.push("zhihu");
  const batches = await Promise.all(enabled.map(async source => {
    const time = now();
    if (time - (lastAttempt.get(source) ?? 0) < (force ? 120 : 3600)) return;
    lastAttempt.set(source, time);
    try {
      return { source, rows: await fetchFeed(source), time };
    } catch {
      failed.add(source);
    }
  }));
  for (const batch of batches) {
    if (!batch) continue;
    await collect(db, batch.rows, batch.time);
    failed.delete(batch.source);
  }
  await cleanup(db, now());
  return Response.json({ rows: await listTopics(db, now()), enabled, failed: [...failed],
    throttled: force && enabled.length > 0 && batches.every(b => !b) && !failed.size });
}
