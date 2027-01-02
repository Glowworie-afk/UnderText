import { historyPage } from "./weread";
import type { Reading } from "../../features/weread/client";

export type Mark = Reading & { highlightId: string };

export async function* historyBatches() {
  const found = new Map<string, Mark>();
  let cursor: number | undefined;
  do {
    const page = await historyPage(cursor);
    if (!page.data) {
      yield { error: page.error };
      return;
    }
    for (const row of page.data.rows) found.set(row.key, row);
    yield {
      rows: [...found.values()].sort((a, b) => b.highlightedAt - a.highlightedAt),
      partial: page.data.partial,
    };
    cursor = page.data.next;
  } while (cursor !== undefined);
}
