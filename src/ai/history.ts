import { related } from "./relations.ts";
import { createTwoFilesPatch, diffLines } from "diff";
import type { Indexer, Source } from "./indexer.ts";
import {
  unique,
  type Report,
  type Selection,
  type Unit,
  type Version,
} from "./model.ts";
const symbol = (u: Unit | undefined, name: string) =>
  u?.symbols.find((x) => x.name === name);
function match(current: Unit, name: string, src: Source) {
  const s = symbol(current, name);
  const same = src.map.get(current.path);
  if (same && (!name || symbol(same, name)))
    return {
      path: current.path,
      name,
      confidence: 100,
      alternatives: [] as string[],
    };
  const candidates: { path: string; name: string; confidence: number }[] = [];
  for (const u of src.units) {
    if (u.hash === current.hash) {
      candidates.push({ path: u.path, name, confidence: 100 });
      continue;
    }
    if (!s) continue;
    for (const other of u.symbols) {
      const score =
        s.hash === other.hash
          ? 98
          : (s.name === other.name ? 40 : 0) +
            (s.shape === other.shape ? 42 : 0) +
            (u.path === current.path ? 24 : 0) +
            (current.imports.some((l) =>
              u.imports.some((x) => x.spec === l.spec),
            )
              ? 8
              : 0) +
            (current.exports.some(([n]) => u.exports.some(([v]) => v === n))
              ? 6
              : 0);
      if (score >= 40)
        candidates.push({
          path: u.path,
          name: other.name,
          confidence: Math.min(96, score),
        });
    }
  }
  candidates.sort((a, b) => b.confidence - a.confidence);
  const top = candidates[0],
    safe =
      top &&
      top.confidence >= 86 &&
      (!candidates[1] || top.confidence - candidates[1].confidence >= 10);
  return {
    path: safe ? top.path : "",
    name: safe ? top.name : name,
    confidence: top?.confidence || 0,
    alternatives: safe
      ? []
      : unique(candidates.map((x) => x.path)).slice(0, 12),
  };
}
function content(src: Source, path: string, name: string) {
  const u = src.map.get(path);
  if (!u || u.kind === "asset") return "";
  const text = src.read(path),
    s = symbol(u, name);
  return s ? text.slice(s.start, s.end) : text;
}
const difference = (a: string[], b: string[]) => [
  ...a.filter((x) => !b.includes(x)).map((x) => "- " + x),
  ...b.filter((x) => !a.includes(x)).map((x) => "+ " + x),
];
export function versions(
  engine: Indexer,
  target: Source,
  current: Unit,
  name: string,
  includeMissing = false,
) {
  const history: Version[] = [];
  const rows = engine.reader.db
    .prepare(
      "SELECT id,time,label,gitHead FROM shots WHERE project=? ORDER BY id DESC",
    )
    .all(target.ref.id);
  let anchor = current,
    last = "",
    signature = "";
  const hash = engine.reader.db.prepare(
    "SELECT h FROM members WHERE shot=? AND n=(SELECT id FROM names WHERE path=?)",
  );
  let watched: string[] = [];
  const fingerprintOf = (shot: number) =>
    watched.map((n) => hash.get(shot, n)?.h || 0).join(",");
  for (const row of rows) {
    const shot = Number(row.id);
    if (signature && fingerprintOf(shot) === signature) {
      Object.assign(history.at(-1)!, {
        shot,
        time: Number(row.time),
        label: String(row.label),
        git: String(row.gitHead || ""),
      });
      continue;
    }
    const src = engine.index({ id: target.ref.id, shot }, "", false, true);
    const m = match(anchor, name, src),
      u = src.map.get(m.path);
    if (!u) {
      signature = "";
      last = "";
      if (includeMissing || m.alternatives.length)
        history.push({
          ...m,
          shot,
          time: Number(row.time),
          label: String(row.label),
          git: String(row.gitHead || ""),
          added: 0,
          removed: 0,
          delta: [],
          style: [],
        });
      continue;
    }
    name = m.name;
    anchor = u;
    watched = [
      u.path,
      ...u.edges,
      ...src.units.filter((v) => v.kind === "config").map((v) => v.path),
    ];
    signature = fingerprintOf(shot);
    const styles = u.edges
      .filter((n) => src.map.get(n)?.kind === "style")
      .map((n) => n + " · " + src.map.get(n)!.hash.slice(0, 8));
    const deps = unique([...u.edges, ...u.external, ...u.missing]);
    const text = content(src, u.path, name);
    const fingerprint = JSON.stringify([
      u.path,
      u.hash,
      symbol(u, name)?.hash,
      styles,
      deps,
      u.edges.map((n) =>
        src.map.get(n)?.kind === "type" ? src.map.get(n)?.hash : "",
      ),
    ]);
    if (fingerprint === last && history.length) {
      Object.assign(history.at(-1)!, {
        shot,
        time: Number(row.time),
        label: String(row.label),
        git: String(row.gitHead || ""),
      });
      continue;
    }
    last = fingerprint;
    history.push({
      ...m,
      shot,
      time: Number(row.time),
      label: String(row.label),
      git: String(row.gitHead || ""),
      added: 0,
      removed: 0,
      delta: deps,
      style: styles,
    });
    texts.set(history.at(-1)!, text);
  }
  let old = "",
    deps: string[] = [],
    styles: string[] = [];
  for (const h of history.reverse()) {
    if (!h.path) continue;
    const text = texts.get(h)!;
    const changes = diffLines(old, text, { timeout: 100 }) || [];
    for (const c of changes) {
      if (c.added) h.added += c.count;
      if (c.removed) h.removed += c.count;
    }
    const a = h.delta,
      b = h.style;
    h.delta = difference(deps, a);
    h.style = difference(styles, b);
    old = text;
    deps = a;
    styles = b;
  }
  return history;
}
const texts = new WeakMap<Version, string>();
export function pair(engine: Indexer, s: Selection, reuse = true) {
  const path = s.files[0],
    b = engine.index(s.to, path, false, reuse),
    a = engine.index(s.from, path, false, reuse);
  const u = b.map.get(path);
  if (!u) throw Error("STALE");
  const m = match(u, s.symbol, a);
  const oldPath = s.oldPath || m.path;
  return { a, b, u, oldPath, oldName: m.name };
}
export function report(engine: Indexer, s: Selection): Report {
  const { a, b, u, oldPath, oldName } = pair(engine, s);
  const prev = a.map.get(oldPath);
  const left = content(a, oldPath, oldName),
    right = content(b, u.path, s.symbol);
  const types = (src: Source, v?: Unit) =>
    v
      ? [...v.types, ...v.edges.flatMap((n) => src.map.get(n)?.types || [])]
      : [];
  const shared = types(b, u);
  const props = difference(
    [...(symbol(prev, oldName)?.props || []), ...types(a, prev)],
    [...(symbol(u, s.symbol)?.props || []), ...shared],
  );
  const removed = (prev?.exports || [])
    .map(([k]) => k)
    .filter(
      (k) =>
        !u.exports.some(([n]) => n === k) &&
        prev?.parents.some((n) =>
          a.map
            .get(n)
            ?.imports.some(
              (l) =>
                l.target === oldPath && l.bindings.some(([, v]) => v === k),
            ),
        ),
    );
  const history = versions(engine, b, u, s.symbol);
  engine.recent.clear();
  for (const x of [a, b])
    engine.recent.set(
      JSON.stringify([x.ref.id, x.ref.shot, x.ref.commit]) +
        engine.reader.settings().exclude,
      x,
    );
  return {
    sourceLinks: [...related(a.map, oldPath, 5, false, oldName).entries()],
    a: left,
    b: right,
    patch:
      createTwoFilesPatch(oldPath || "∅", u.path, left, right, "", "", {
        timeout: 300,
      }) ?? "Δ …",
    history,
    props,
    removed,
    shared,
    oldPath,
  };
}
