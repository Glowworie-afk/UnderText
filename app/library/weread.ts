"use server";

import { highlightKey } from "../../features/library/store";
import { highlightPage, ReadError, recentHighlights } from "../../features/weread/client";

async function read<T>(task: Promise<T>) {
  try { return { data: await task }; }
  catch (e) {
    return { error: e instanceof ReadError ? e.message : e instanceof Error && e.name === "TimeoutError"
      ? "微信读书请求超时，请重试。" : "暂时无法读取微信读书，请稍后重试。" };
  }
}

export async function synchronize() {
  return read(recentHighlights());
}

export async function historyPage(cursor?: number) {
  return read(highlightPage(cursor).then(page => ({
    ...page, rows: page.rows.map(row => ({ ...row, highlightId: highlightKey(row.key) })),
  })));
}
