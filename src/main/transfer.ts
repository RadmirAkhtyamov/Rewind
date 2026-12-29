import { blocks } from "../delta.ts";
import type { Engine } from "./engine.ts";
import type { RevisionData } from "./revisions.ts";
import { rootFor, revision } from "./revisions.ts";
import { decode, digest, live, allowed, type Content } from "./safeFiles.ts";
import type { Variant } from "../workspace.ts";

function edits(base: string, text: string) {
  let start = 0;
  return blocks(base, text).flatMap((b) => {
    const at = start;
    start += b.old.length;
    return b.change < 0 ? [] : [{ at, end: start, text: b.next }];
  });
}
// Combine disjoint edits in common-base coordinates. Ambiguous insertions
// or edits on overlapping lines always require an explicit choice.
export function combine(base: Content, source: Buffer, target: Content) {
  const conflict = { data: source, conflict: true };
  if (digest(base) === digest(target)) return { data: source, conflict: false };
  if (!base || !target || digest(base) === digest(source)) return conflict;
  try {
    const text = decode(base);
    const left = edits(text, decode(source)),
      right = edits(text, decode(target));
    const result = right.slice();
    for (const a of left) {
      if (
        right.some((b) => a.at === b.at && a.end === b.end && a.text === b.text)
      )
        continue;
      if (right.some((b) => a.at === b.at || (a.at < b.end && b.at < a.end)))
        return conflict;
      result.push(a);
    }
    let out = "",
      start = 0;
    for (const change of result.sort((a, b) => a.at - b.at)) {
      out += text.slice(start, change.at) + change.text;
      start = change.end;
    }
    return { data: Buffer.from(out + text.slice(start)), conflict: false };
  } catch {
    return conflict;
  }
}
type BranchPoint = Pick<
  Variant,
  "id" | "parent" | "family" | "anchor" | "removed" | "archived"
> & { sourceShot: number | null };
function ancestry(e: Engine, id: number) {
  const result: BranchPoint[] = [];
  const query = e.db.prepare("SELECT * FROM variants WHERE id=?");
  const seen = new Set<number>();
  while (id) {
    if (seen.has(id)) throw Error("INTEGRITY");
    seen.add(id);
    const row = query.get(id) as unknown as BranchPoint | undefined;
    if (!result.length && (row?.archived || row?.removed)) throw Error("STALE");
    if (!row) {
      result.push({
        id,
        parent: 0,
        family: id,
        anchor: 0,
        sourceShot: null,
        removed: 0,
        archived: 0,
      });
      break;
    }
    result.push(row);
    id = row.parent;
  }
  return result.reverse();
}
function ancestor(e: Engine, a: number, b: number) {
  const left = ancestry(e, a),
    right = ancestry(e, b);
  if (left[0].id !== right[0].id || a === b) throw Error("REQUEST");
  let n = 1;
  while (left[n] && left[n].id === right[n]?.id) n++;
  const forks = [left[n], right[n]].filter(Boolean);
  // A Git commit may be unrelated to the parent's working history.
  // Only assume that base for a direct copy when its parent matches it.
  if (forks.some((f) => !f.sourceShot))
    return forks.length === 1
      ? revision(e, { kind: "shot", id: forks[0].id, shot: forks[0].anchor })
      : undefined;
  return revision(e, {
    kind: "shot",
    id: left[n - 1].id,
    shot: Math.min(...forks.map((f) => f.sourceShot!)),
  });
}
export function prepareTransfer(
  e: Engine,
  source: RevisionData,
  target: RevisionData,
  paths: string[],
) {
  if (source.ref.kind !== "disk" || target.ref.kind !== "disk" || !paths.length)
    throw Error("REQUEST");
  const from = source.ref.id,
    to = target.ref.id;
  const base = ancestor(e, from, to);
  const exclude = e.settings().exclude;
  const data = new Map<string, Buffer>(),
    conflicts = new Set<string>();
  let total = 0;
  for (const name of paths) {
    const src = source.read(name);
    if (!src) throw Error("STALE");
    allowed(source.root, name, exclude);
    const before = live(target.root, name);
    if (digest(before) !== (target.hashes.get(name) ?? null))
      throw Error("CONFLICT " + name);
    const proposal = base
      ? combine(base.read(name), src, before)
      : { data: src, conflict: true };
    if ((total += proposal.data.length) > 128 * 1024 ** 2) throw Error("LIMIT");
    data.set(name, proposal.data);
    if (proposal.conflict) conflicts.add(name);
  }
  return {
    from,
    data,
    conflicts,
    check: () => {
      if (rootFor(e, from) !== source.root || rootFor(e, to) !== target.root)
        throw Error("STALE");
      ancestry(e, from);
      ancestry(e, to);
      for (const name of paths) {
        allowed(source.root, name, exclude);
        source.read(name);
      }
    },
  };
}
export type Transfer = ReturnType<typeof prepareTransfer>;
