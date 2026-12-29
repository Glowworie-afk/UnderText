"use server";

import { highlightKey } from "../../features/library/store";
import { highlightPage, chapters, ReadError, recentHighlights, searchBooks } from "../../features/weread/client";

async function read<T>(task: Promise<T>) {
  try { return { data: await task }; }
  catch (e) {
    return { error: e instanceof ReadError ? e.message : e instanceof Error && e.name === "TimeoutError"
      ? "微信读书请求超时，请重试。" : "暂时无法读取微信读书，请稍后重试。" };
  }
}

export async function search(keyword: string, cursor?: number) {
  return read(searchBooks(keyword, cursor));
}

export async function catalog(bookId: string) {
  return read(chapters(bookId));
}

export async function synchronize(days: number) {
  return read(recentHighlights(days));
}

export async function historyPage(cursor?: number) {
  return read(highlightPage(cursor).then(page => ({
    ...page, rows: page.rows.map(row => ({ ...row, highlightId: highlightKey(row.key) })),
  })));
}
