"use server";

import { database } from "../../lib/db";
import { advance, createOrResume, writeDocument, removeDraft, type Version } from "../../features/drafts/store";

export async function begin(form: FormData) {
  let row;
  try {
    row = await createOrResume(await database(), String(form.get("title") ?? ""));
  } catch {
    return "无法创建选题，请检查标题和本地数据库后重试。";
  }
  if (row.status !== "draft") return row.status === "editing"
    ? "这篇文章已保存，请从最近编辑打开。" : "这篇文章已归档，请前往归档。";
  return { id: row.id };
}

export async function save(input: Version, doc: string, title: string) {
  return writeDocument(await database(), input, JSON.parse(doc), title);
}

export async function discard(input: Version) {
  return removeDraft(await database(), input);
}

export async function transition(input: Version) {
  return advance(await database(), input);
}
