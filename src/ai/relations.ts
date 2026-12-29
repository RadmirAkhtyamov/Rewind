import type { Unit } from "./model.ts";
import { unique } from "./model.ts";
export function related(
  map: Map<string, Unit>,
  root: string,
  depth: number,
  reverse = false,
  symbol = "",
) {
  const result = new Map<string, number>(),
    q = [root];
  result.set(root, 0);
  for (let i = 0; i < q.length; i++) {
    const path = q[i],
      n = result.get(path)!,
      u = map.get(path);
    if (!u || n >= depth) continue;
    const sym = n === 0 ? u.symbols.find((s) => s.name === symbol) : undefined;
    for (const file of reverse ? u.parents : u.edges) {
      if (result.has(file)) continue;
      if (
        !reverse &&
        sym &&
        u.imports
          .filter((x) => x.target === file)
          .every(
            (x) =>
              x.bindings.length &&
              !x.type &&
              !x.bindings.some(([local]) => sym.uses.includes(local)),
          ) &&
        u.symbols.length > 1 &&
        map.get(file)?.kind !== "style"
      )
        continue;
      result.set(file, n + 1);
      q.push(file);
    }
  }
  result.delete(root);
  return result;
}
export function impact(map: Map<string, Unit>, path: string, symbol: string) {
  const u = map.get(path);
  const upstream = related(map, path, Infinity, true);
  const names =
    u?.exports.filter(([, local]) => local === symbol).map(([name]) => name) ??
    [];
  const uses: string[] = [],
    seen = new Set<string>();
  function trace(file: Unit, names: string[], depth: number) {
    const k = JSON.stringify([file.path, names]);
    if (depth > 32 || seen.has(k)) return;
    seen.add(k);
    for (const p of file.parents) {
      const parent = map.get(p)!;
      for (const l of parent.imports.filter(
        (link) => link.target === file.path,
      )) {
        const bindings = l.bindings.filter(
          ([, remote]) => !symbol || names.includes(remote) || remote === "*",
        );
        if (l.re) {
          const forwarded = bindings.flatMap(([n]) =>
            n === "*" ? names.filter((x) => x !== "default") : [n],
          );
          if (forwarded.length) trace(parent, forwarded, depth + 1);
        } else
          for (const s of parent.symbols)
            if (
              bindings.some(
                ([local, remote]) => remote !== "*" && s.uses.includes(local),
              )
            )
              uses.push(p + " · " + s.name);
      }
    }
  }
  if (u) trace(u, names, 0);
  return {
    uses: unique(uses),
    direct: u?.parents || [],
    indirect: [...upstream.keys()].filter((k) => upstream.get(k)! > 1),
    styles: (u?.edges || []).filter((n) => map.get(n)?.kind === "style"),
  };
}
