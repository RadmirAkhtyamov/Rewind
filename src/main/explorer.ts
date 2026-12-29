import fs from "node:fs";

import ignore from "ignore";
import { rootFor } from "./revisions.ts";
import { allowed, resolveFile, live, decode } from "./safeFiles.ts";
import { parts } from "./export.ts";
import type { Request, Entry } from "../shared.ts";
import type { Engine } from "./engine.ts";

export function verifiedFile(e: Engine, id: number, name: string) {
  const root = rootFor(e, id),
    file = resolveFile(root, name);
  allowed(root, name, e.settings().exclude);
  const stat = fs.lstatSync(file);
  if (
    !stat.isFile() ||
    stat.nlink !== 1 ||
    fs.realpathSync.native(file) !== file
  )
    throw Error("PATH");
  return file;
}

type ReadRequest = Extract<Request, { op: "tree" | "source" }>;
export function explore(e: Engine, r: ReadRequest) {
  if (
    r.shot !== 0 &&
    !e.db
      .prepare("SELECT id FROM shots WHERE id=? AND project=?")
      .get(r.shot, r.id)
  )
    throw Error("PATH");
  if (r.op === "source") {
    parts(r.path);
    if (r.shot) {
      const row = e.db
        .prepare(
          "SELECT length(data) n FROM files JOIN objects USING(hash) WHERE shot=? AND path=?",
        )
        .get(r.shot, r.path);
      if (!row) throw Error("PATH");
      return {
        text: e.run({ op: "read", id: r.shot, path: r.path }),
        bytes: Number(row.n),
      };
    }
    const file = verifiedFile(e, r.id, r.path);
    if (fs.statSync(file).size > 524288) throw Error("BINARY");
    const bytes = live(rootFor(e, r.id), r.path);
    if (!bytes) throw Error("PATH");
    return { text: decode(bytes), bytes: bytes.length };
  }
  const { show, deep } = r;
  const entries: Entry[] = [],
    prefix = r.dir ? r.dir + "/" : "";
  if (r.dir) parts(r.dir);
  if (r.shot) {
    const seen = new Set<string>();
    for (const row of e.db
      .prepare("SELECT path FROM files WHERE shot=? AND path>=? AND path<?")
      .iterate(r.shot, prefix, r.dir ? r.dir + "0" : "\u{10ffff}")) {
      const name = String(row.path);
      const i = deep ? -1 : name.indexOf("/", prefix.length);
      const key = i < 0 ? name : name.slice(0, i);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ path: key, folder: i >= 0 });
    }
  } else {
    const root = rootFor(e, r.id),
      user = ignore().add(e.settings().exclude);
    const rules = new Map<string, ReturnType<typeof ignore>>();
    function load(base: string) {
      const config = base + ".gitignore",
        file = resolveFile(root, config);
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (stat) {
        if (stat.size > 1048576) throw Error("PATH");
        rules.set(base, ignore().add(live(root, config)!.toString("utf8")));
      }
    }
    let parent = "";
    if (r.dir)
      for (const step of parts(r.dir)) {
        load(parent);
        parent += step + "/";
        if (excluded(parent)) throw Error("PATH");
      }
    function excluded(name: string) {
      if (user.ignores(name)) return true;
      for (const [base, rule] of rules)
        if (rule.ignores(name.slice(base.length))) return true;
      return false;
    }
    function walk(base: string) {
      const dir = base ? resolveFile(root, base.slice(0, -1)) : root;
      if (
        fs.realpathSync.native(dir) !== dir ||
        fs.lstatSync(dir).isSymbolicLink()
      )
        throw Error("PATH");
      load(base);
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!f.isDirectory() && !f.isFile()) continue;
        try {
          parts(f.name);
        } catch {
          continue;
        }
        const name = base + f.name,
          folder = f.isDirectory(),
          skip = excluded(name + (folder ? "/" : ""));
        if (skip && (!show || deep)) continue;
        if (folder && deep) walk(name + "/");
        else entries.push({ path: name, folder, excluded: skip });
      }
      rules.delete(base);
    }
    walk(prefix);
  }
  const collator = new Intl.Collator(undefined, { numeric: true });
  return entries.sort(
    (a, b) =>
      Number(b.folder) - Number(a.folder) || collator.compare(a.path, b.path),
  );
}
