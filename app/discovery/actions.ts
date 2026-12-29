"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { database } from "../../lib/db";
import { topics } from "../../lib/db/schema";
import { createOrResume } from "../../features/drafts/store";

export async function favorite(id: number, value: boolean) {
  const db = await database();
  const rows = await db.update(topics).set({ isFavorite: z.boolean().parse(value) })
    .where(eq(topics.id, z.int().positive().parse(id))).returning({ id: topics.id });
  if (!rows.length) throw Error("Topic unavailable");
}

export async function openTopic(id: number, research: boolean) {
  const row = await createOrResume(await database(), z.int().positive().parse(id));
  const view = row.status === "editing" ? "drafts" : "archive";
  return "/?view=" + view + "&id=" + row.id +
    (research && row.status === "editing" ? "&research=1" : "");
}
