import { diffLines } from "diff";
export type Block = { old: string; next: string; change: number };
export function blocks(old: string, next: string) {
  const parts = diffLines(old, next, { maxEditLength: 8000, timeout: 300 });
  if (!parts) throw Error("TOO_LARGE");
  const result: Block[] = [];
  let n = 0;
  for (const part of parts) {
    if (!part.added && !part.removed)
      result.push({ old: part.value, next: part.value, change: -1 });
    else {
      let last = result.at(-1);
      if (!last || last.change < 0) {
        last = { old: "", next: "", change: n++ };
        result.push(last);
      }
      if (part.added) last.next += part.value;
      else last.old += part.value;
    }
  }
  return result;
}
export function partial(old: string, next: string, selection: number[]) {
  const chunks = blocks(old, next);
  const count = chunks.filter((c) => c.change >= 0).length;
  const set = new Set(selection);
  if (
    !set.size ||
    selection.some((n) => !Number.isInteger(n) || n < 0 || n >= count)
  )
    throw Error("REQUEST");
  return chunks.map((c) => (set.has(c.change) ? c.next : c.old)).join("");
}
