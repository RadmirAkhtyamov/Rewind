import type { Index, Unit } from "../ai/model.ts";
import { chain } from "./geometry.ts";
import type {
  Candidate,
  Layout,
  Feature,
  ElementInfo as Node,
  Structure,
} from "./model.ts";

export function matcher(index: Index, structure: Structure) {
  const tags = new Map<string, { u: Unit; f: Feature }[]>();
  const files = new Map(index.units.map((u) => [u.path, u]));
  for (const u of index.units)
    for (const f of u.features || []) {
      const key = f.tag.toLowerCase(),
        list = tags.get(key) || [];
      list.push({ u, f });
      tags.set(key, list);
    }
  const cache = new Map<number, Candidate[]>();
  return (node: Node, mapped = "") => {
    if (!mapped && cache.has(node.id)) return cache.get(node.id)!;
    const candidates = new Map<string, Candidate & { rank: number }>();
    const path =
      structure.layout && node.id > 0
        ? chain(structure.layout, node).reverse().slice(1)
        : [];
    const direct = mapped || node.source;
    for (const { u, f } of tags.get(node.tag) || []) {
      const sym = u.symbols.find(
        (s) => s.start <= f.offset && s.end > f.offset,
      );
      const name = sym?.name || "";
      let rank = 0;
      const reasons: string[] = [];
      function add(reason: string, value: number) {
        rank += value;
        reasons.push(reason);
      }
      const exact =
        !!(mapped || f.source === direct) &&
        direct === u.path + ":" + f.line &&
        !u.error &&
        u.features!.filter((a) => a.line === f.line && a.tag === f.tag)
          .length === 1 &&
        (!f.ident || node.ident === f.ident);
      if (exact) add(mapped ? "map" : "direct", 100);
      if (f.ident && node.ident === f.ident) add("id", 6);
      const common = Array.from(new Set(f.classes)).filter((c) =>
        node.classes.some(
          (v) => v === c || v.includes("_" + c + "_") || v.startsWith(c + "__"),
        ),
      );
      if (common.length) add("class", 3 + Math.min(3, common.length));
      if (
        common.some((c) =>
          u.edges.some((p) => files.get(p)?.classes.includes(c)),
        )
      )
        add("style", 2);
      if (node.role && node.role === f.role) add("role", 2);
      if (f.ancestors[0] && path[0]?.tag === f.ancestors[0])
        add(
          "structure",
          f.ancestors[1] && path[1]?.tag === f.ancestors[1] ? 3 : 2,
        );
      if (name && node.hint === name) add("component", 5);
      if (
        name &&
        name.length > 2 &&
        [...node.classes, node.ident].some((v) =>
          v.toLowerCase().split(/[-_]/).includes(name.toLowerCase()),
        )
      )
        add("name", 2);
      if (
        path.some(
          (p) =>
            p.hint &&
            u.parents.some((k) =>
              files.get(k)?.symbols.some((s) => s.name === p.hint),
            ),
        )
      )
        add("parent", 2);
      if (!rank && tags.get(node.tag)!.length > 12) continue;
      const key = JSON.stringify([u.path, name]);
      if (!candidates.has(key) || candidates.get(key)!.rank < rank)
        candidates.set(key, {
          rank,
          path: u.path,
          name,
          line: sym?.line || f.line,
          last: sym?.last || f.line,
          reasons: ["tag", ...reasons],
          confidence: "LOW",
        });
    }
    const list = Array.from(candidates.values())
      .sort((a, b) => b.rank - a.rank)
      .slice(0, 10);
    for (const x of list) {
      const clear = x === list[0] && (!list[1] || x.rank - list[1].rank >= 3);
      x.confidence =
        clear && x.rank >= 100
          ? "EXACT"
          : clear &&
              x.rank >= 6 &&
              x.reasons.length >= 3 &&
              !files.get(x.path)?.error
            ? "HIGH"
            : x.rank >= 3
              ? "MEDIUM"
              : "LOW";
    }
    const b = structure.bindings.find((v) => v.node === node.id),
      u = b && files.get(b.path);
    if (b && u && u.hash === b.hash) {
      const sym = u.symbols.find((s) => s.name === b.name);
      if (!b.name || sym)
        list.unshift({
          rank: 0,
          path: b.path,
          name: b.name,
          line: sym?.line || 1,
          last: sym?.last || 1,
          confidence: "MANUAL",
          reasons: ["manual"],
        });
    }
    if (cache.size > 512) cache.clear();
    if (!mapped) cache.set(node.id, list);
    return list as Candidate[];
  };
}
export function counterpart(
  layout: Layout,
  source: Node,
  c: Candidate,
  match: ReturnType<typeof matcher>,
  bindings: Structure["bindings"],
) {
  const manual = bindings.filter((b) => b.path === c.path && b.name === c.name);
  if (manual.length === 1 && manual[0].node > 0)
    return layout.nodes[manual[0].node - 1];
  if (!["HIGH", "EXACT", "MANUAL"].includes(c.confidence)) return;
  const hits = layout.nodes.filter(
    (n) => n.tag === source.tag && (!source.ident || n.ident === source.ident),
  );
  if (hits.length > 500) return;
  const found = hits.filter((n) => {
    const m = match(n)[0];
    return (
      m &&
      m.path === c.path &&
      m.name === c.name &&
      ["EXACT", "HIGH", "MANUAL"].includes(m.confidence)
    );
  });
  if (found.length === 1) return found[0];
}
