import { posix as p } from "node:path";
import { unique, type Unit } from "./model.ts";
import { config } from "./parser.ts";
type Alias = { base: string; paths: Record<string, string[]> };
export function connect(units: Unit[], read: (s: string) => string) {
  const map = new Map(units.map((u) => [u.path, u]));
  const aliases = new Map<string, Alias>(),
    stack = new Set<string>();
  const entries = new Set<string>();
  for (const u of units) {
    const dir = p.dirname(u.path);
    if (/^(?:[cm]?ts|tsx)$/.test(u.lang)) stack.add("TypeScript");
    if (u.symbols.length || u.imports.some((l) => l.spec === "react"))
      stack.add("React");
    if (/\.module\.s?css$/.test(u.path)) stack.add("CSS Modules");
    if (/^tailwind\.config\./.test(p.basename(u.path)))
      stack.add("Tailwind CSS");
    if (u.kind !== "config") continue;
    try {
      const c = config(read(u.path));
      if (p.basename(u.path) === "package.json") {
        for (const k of Object.keys({
          ...c.dependencies,
          ...c.devDependencies,
        }))
          if (
            [
              "react",
              "typescript",
              "vite",
              "next",
              "tailwindcss",
              "sass",
              "electron",
            ].includes(k) &&
            !["react", "typescript"].includes(k)
          )
            stack.add(k === "tailwindcss" ? "Tailwind CSS" : k);
        for (const name of [c.main, c.module, c.source])
          if (typeof name === "string") entries.add(p.join(dir, name));
      } else {
        const settings = c.compilerOptions;
        if (settings)
          aliases.set(dir, {
            base: p.join(dir, settings.baseUrl || "."),
            paths: settings.paths || {},
          });
      }
    } catch {
      u.error = "JSON";
    }
  }
  function resolve(from: Unit, spec: string) {
    const dir = p.dirname(from.path);
    const local = /^\.{0,2}\//.test(spec) || /^(html?|s?css)$/.test(from.lang);
    if (spec === "?") return { missing: true };
    const raw = spec.split(/[?#]/)[0],
      candidates: string[] = [];
    let scope = dir;
    while (!aliases.has(scope) && scope !== ".") scope = p.dirname(scope);
    const a = aliases.get(scope);
    let alias = false;
    if (local)
      candidates.push(raw.startsWith("/") ? raw.slice(1) : p.join(dir, raw));
    else if (a) {
      for (const [pattern, mapping] of Object.entries(a.paths)) {
        const [left, right] = pattern.split("*");
        if (
          !Array.isArray(mapping) ||
          !(right === undefined
            ? pattern === raw
            : raw.startsWith(left) && raw.endsWith(right))
        )
          continue;
        alias = true;
        for (const target of mapping)
          if (typeof target === "string")
            candidates.push(
              p.join(
                a.base,
                target.replace(
                  "*",
                  raw.slice(left.length, raw.length - (right?.length || 0)),
                ),
              ),
            );
      }
      candidates.push(p.join(a.base, raw));
    }
    for (const name of candidates) {
      if (map.has(name)) return { path: name };
      const stem = name.replace(/\.jsx?$/, "");
      for (const suffix of [
        ".ts",
        ".tsx",
        ".js",
        ".jsx",
        ".mjs",
        ".cjs",
        ".json",
        ".css",
        ".scss",
      ]) {
        for (const base of [
          stem,
          stem + "/index",
          ...(from.lang === "scss"
            ? [p.join(p.dirname(stem), "_" + p.basename(stem))]
            : []),
        ])
          if (map.has(base + suffix)) return { path: base + suffix };
      }
    }
    return { missing: local || alias || /^[@~]\//.test(raw) };
  }
  for (const u of units) {
    u.entry =
      entries.has(u.path) ||
      /^(main|index|app|entry)\.(?:html?|[jt]sx?)$/i.test(p.basename(u.path));
    for (const l of u.imports) {
      const r = resolve(u, l.spec);
      if (r.path) {
        l.target = r.path;
        u.edges.push(r.path);
        map.get(r.path)!.parents.push(u.path);
      } else (r.missing ? u.missing : u.external).push(l.spec);
    }
    u.edges = unique(u.edges);
  }
  const seen = new Set<string>(),
    end: Unit[] = [];
  for (const root of units) {
    root.parents = unique(root.parents);
    if (seen.has(root.path)) continue;
    const q: [Unit, boolean][] = [[root, false]];
    while (q.length) {
      const [u, done] = q.pop()!;
      if (done) {
        end.push(u);
        continue;
      }
      if (seen.has(u.path)) continue;
      seen.add(u.path);
      q.push([u, true]);
      for (const name of u.edges)
        if (!seen.has(name)) q.push([map.get(name)!, false]);
    }
  }
  seen.clear();
  for (const root of end.reverse()) {
    if (seen.has(root.path)) continue;
    const group: Unit[] = [],
      q = [root];
    while (q.length) {
      const u = q.pop()!;
      if (seen.has(u.path)) continue;
      group.push(u);
      seen.add(u.path);
      for (const name of u.parents) q.push(map.get(name)!);
    }
    if (group.length > 1 || root.edges.includes(root.path))
      for (const u of group) u.cycle = true;
  }
  return Array.from(stack);
}
