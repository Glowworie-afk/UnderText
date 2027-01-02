import { expect, it, vi } from "vitest";
import { historyBatches } from "./history-batches";
import { historyPage } from "./weread";

vi.mock("./weread", () => ({ historyPage: vi.fn() }));

const old = { key: "a", highlightId: "a", bookTitle: "书", chapter: "第一章", excerpt: "旧划线", highlightedAt: 10 };
const newer = { ...old, key: "b", highlightId: "b", highlightedAt: 20 };

it("follows history cursors and keeps unique highlights newest first", async () => {
  vi.mocked(historyPage)
    .mockResolvedValueOnce({ data: { rows: [old], partial: false, next: 100 } })
    .mockResolvedValueOnce({ data: { rows: [old, newer], partial: true, next: undefined } });
  const batches = [];
  for await (const batch of historyBatches()) batches.push(batch);
  expect(historyPage).toHaveBeenLastCalledWith(100);
  expect(batches).toEqual([{ rows: [old], partial: false }, { rows: [newer, old], partial: true }]);
});

it("does not request more pages after stopping", async () => {
  vi.mocked(historyPage).mockClear().mockResolvedValueOnce({ data: { rows: [old], partial: false, next: 100 } });
  const batches = historyBatches();
  await batches.next();
  await batches.return();
  expect(historyPage).toHaveBeenCalledTimes(1);
});
