import type { Engine } from "./engine.ts";
import type { Ref, Comparison } from "../workspace.ts";
import { randomUUID, createHash } from "node:crypto";
import ignore from "ignore";
import { scan } from "./files.ts";
import { checkedRoot } from "./capture.ts";
import { decode, digest, live } from "./safeFiles.ts";
import { parts } from "./export.ts";
import { git, oid, marker } from "./git.ts";

export type Reader = Pick<Engine, "db" | "settings" | "location">;
export type Manifest = Map<string, string>;
export type RevisionData = {
  ref: Ref;
  root: string;
  hashes: Manifest;
  read: (name: string) => Buffer | null;
  omitted: number;
};
export function rootFor(e: Reader, id: number) {
  return checkedRoot(e.db, e.location, id);
}
export function latest(e: Engine, id: number) {
  return Number(
    e.db.prepare("SELECT max(id) n FROM shots WHERE project=?").get(id)?.n,
  );
}
function gitTree(root: string, hash: string) {
  oid(hash);
  if (!marker(root)) throw Error("GIT_REF");
  if (git(root, ["cat-file", "-t", hash]).toString().trim() !== "commit")
    throw Error("GIT_REF");
  const records = git(root, ["ls-tree", "-rlz", hash])
    .toString()
    .split("\0")
    .filter(Boolean);
  const ids = new Map<string, string>(),
    hashes: Manifest = new Map();
  let total = 0,
    batch: string[] = [],
    size = 0;
  const byName = new Map<string, string[]>(),
    cache = new Map<string, Buffer>();
  function fetchBatch(batch: string[], initial: boolean) {
    if (!batch.length) return;
    cache.clear();
    const data = git(
      root,
      ["cat-file", "--batch"],
      batch.map((n) => ids.get(n)).join("\n") + "\n",
    );
    let cursor = 0;
    for (const name of batch) {
      const end = data.indexOf(10, cursor);
      const [id, type, len] = data.toString("utf8", cursor, end).split(" ");
      if (
        id !== ids.get(name) ||
        type !== "blob" ||
        end < 0 ||
        !Number.isSafeInteger(+len)
      )
        throw Error("INTEGRITY");
      const bytes = data.subarray(end + 1, end + 1 + Number(len));
      if (
        bytes.length !== Number(len) ||
        createHash(hash.length === 40 ? "sha1" : "sha256")
          .update("blob " + len + "\0")
          .update(bytes)
          .digest("hex") !== id
      )
        throw Error("INTEGRITY");
      if (initial) {
        hashes.set(name, digest(bytes)!);
        byName.set(name, batch);
      } else cache.set(name, bytes);
      cursor = end + 2 + bytes.length;
    }
  }
  function flush() {
    fetchBatch(batch, true);
    batch = [];
    size = 0;
  }
  for (const record of records) {
    const [info, name] = record.split("\t");
    const [mode, type, id, length] = info.split(/\s+/);
    if (
      type !== "blob" ||
      !["100644", "100755"].includes(mode) ||
      !name ||
      name.includes("\ufffd") ||
      record.split("\t").length !== 2
    )
      continue;
    try {
      parts(name);
    } catch {
      continue;
    }
    if (+length > 32 * 1024 ** 2 || (total += Number(length)) > 1024 ** 3)
      throw Error("LIMIT");
    ids.set(name, oid(id));
    batch.push(name);
    size += Number(length);
    if (size >= 8 * 1024 ** 2 || batch.length >= 3000) flush();
  }
  flush();
  return {
    hashes,
    omitted: records.length - hashes.size,
    load: (name: string) => {
      if (!cache.has(name)) fetchBatch(byName.get(name)!, false);
      return cache.get(name)!;
    },
  };
}
export type DiskIndex = Map<string, { stamp: string; hash: string }>;
export function revision(
  engine: Reader,
  ref: Ref,
  cache?: DiskIndex,
): RevisionData {
  const root = rootFor(engine, ref.id);
  const extra = engine.settings().exclude;
  let hashes: Manifest = new Map(),
    omitted = 0;
  let load = (name: string) => live(root, name);
  if (ref.kind === "disk") {
    // Only the optional analysis index can reuse metadata. Actual reads still verify SHA-256.
    const next: DiskIndex = new Map();
    scan(
      root,
      extra,
      (name, b) => {
        const hash = digest(b)!;
        hashes.set(name, hash);
        if (cache) next.get(name)!.hash = hash;
      },
      undefined,
      cache
        ? (name, stat) => {
            const stamp = [
              stat.dev,
              stat.ino,
              stat.size,
              stat.ctimeMs,
              stat.mtimeMs,
              stat.birthtimeMs,
            ].join(":");
            const old = cache.get(name);
            if (old && old.stamp === stamp) {
              next.set(name, old);
              hashes.set(name, old.hash);
              return true;
            }
            next.set(name, { stamp, hash: "" });
            return false;
          }
        : undefined,
    );
    if (cache) {
      cache.clear();
      for (const [k, v] of next) cache.set(k, v);
    }
  } else if (ref.kind === "shot") {
    if (
      !engine.db
        .prepare("SELECT 1 FROM shots WHERE id=? AND project=?")
        .get(ref.shot, ref.id)
    )
      throw Error("STALE");
    for (const row of engine.db
      .prepare("SELECT path,hash FROM files WHERE shot=?")
      .iterate(ref.shot))
      hashes.set(String(row.path), String(row.hash));
    const query = engine.db.prepare("SELECT data FROM objects WHERE hash=?");
    load = (name) =>
      Buffer.from(query.get(hashes.get(name)!)?.data as Uint8Array);
  } else if (ref.kind === "commit") {
    const tree = gitTree(root, ref.hash);
    ({ hashes, load, omitted } = tree);
  } else if (ref.kind !== "empty") throw Error("REQUEST");
  const read = (name: string) => {
    const expected = hashes.get(name);
    if (!expected) return null;
    const bytes = load(name);
    if (digest(bytes) !== expected) throw Error("CONFLICT " + name);
    return bytes;
  };
  if (ref.kind === "commit" || ref.kind === "shot") {
    const user = ignore().add(extra);
    const rules = new Map<string, ReturnType<typeof ignore>>();
    for (const name of hashes.keys()) {
      try {
        parts(name);
      } catch {
        hashes.delete(name);
        omitted++;
        continue;
      }
      if (name === ".gitignore" || name.endsWith("/.gitignore")) {
        const bytes = read(name)!;
        if (bytes.length > 1048576) throw Error("LIMIT");
        rules.set(name.slice(0, -10), ignore().add(bytes.toString()));
      }
    }
    for (const name of hashes.keys()) {
      let base = "";
      let excluded = user.ignores(name);
      for (const segment of name.split("/")) {
        if (rules.get(base)?.ignores(name.slice(base.length))) excluded = true;
        base += segment + "/";
      }
      if (excluded) {
        hashes.delete(name);
        omitted++;
      }
    }
  }
  return { ref, root, hashes, read, omitted };
}
export function compareHashes(a: Manifest, b: Manifest) {
  const files: Comparison["files"] = [];
  let same = 0;
  for (const path of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    if (a.get(path) === b.get(path)) {
      same++;
      continue;
    }
    files.push({ path, kind: a.has(path) ? (b.has(path) ? "~" : "-") : "+" });
  }
  return { files, same };
}
export class Comparisons {
  private current?: { token: string; a: RevisionData; b: RevisionData };
  compare(e: Engine, left: Ref, right: Ref) {
    const token = randomUUID();
    const a = revision(e, left),
      b = revision(e, right);
    this.current = { token, a, b };
    return { token, ...compareHashes(a.hashes, b.hashes) };
  }
  get(token: string) {
    if (this.current?.token !== token || !this.current) throw Error("STALE");
    return this.current;
  }
  pair(token: string, name: string) {
    const { a, b } = this.get(token);
    return [decode(a.read(name)), decode(b.read(name))];
  }
}
