"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { database } from "../../lib/db";
import { materials } from "../../lib/db/schema";
import { favorites, type InsertTarget, appendFavorite, applyHighlights, saveInsight, targets, type Selection, type Destination } from "../../features/library/store";

export async function loadFavorites() {
  return favorites(await database());
}

export async function apply(selected: Selection | number, target?: InsertTarget) {
  return applyHighlights(await database(), selected, target);
}

export async function choose() {
  return targets(await database());
}

export async function append(target: Destination, id: number) {
  return appendFavorite(await database(), target, id);
}

export async function unstar(id: number) {
  await (await database()).update(materials).set({ isFavorite: false })
    .where(eq(materials.id, z.int().positive().parse(id)));
}

export async function editInsight(id: number, previous: string, value: string) {
  return saveInsight(await database(), id, previous, value);
}
