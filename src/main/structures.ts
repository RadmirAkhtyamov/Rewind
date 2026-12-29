import type { DatabaseSync } from "node:sqlite";
import { deflateSync, inflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import type { Layout, Binding, Structure } from "../picker/model.ts";
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export function install(db: DatabaseSync) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS media.layouts(digest TEXT PRIMARY KEY,data BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS media.geometry(frame INTEGER PRIMARY KEY,digest TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS media.by_layout ON geometry(digest);
 CREATE TABLE IF NOT EXISTS media.bindings(frame INTEGER,node INTEGER,source TEXT NOT NULL,name TEXT NOT NULL,hash TEXT NOT NULL,area TEXT,PRIMARY KEY(frame,node));`);
}
export function purge(db: DatabaseSync) {
  db.exec(`DELETE FROM media.bindings WHERE NOT EXISTS (SELECT 1 FROM media.frames WHERE id=bindings.frame);
 DELETE FROM media.geometry WHERE NOT EXISTS (SELECT 1 FROM media.frames WHERE id=geometry.frame);
 DELETE FROM media.layouts WHERE NOT EXISTS (SELECT 1 FROM media.geometry WHERE digest=layouts.digest)`);
}
export function store(db: DatabaseSync, id: number, text: string) {
  if (Buffer.byteLength(text) > 5000000) return;
  const data = deflateSync(text, { level: 4 });
  if (data.length > 1048576) return;
  const key = digest(data);
  db.prepare("INSERT OR IGNORE INTO media.layouts VALUES(?,?)").run(key, data);
  db.prepare("INSERT INTO media.geometry VALUES(?,?)").run(id, key);
}
export function elements(db: DatabaseSync, id: number): Structure {
  const row = db
    .prepare(
      "SELECT digest,data FROM media.geometry JOIN media.layouts USING(digest) WHERE frame=?",
    )
    .get(id);
  let layout: Layout | undefined;
  if (row) {
    const data = row.data as Uint8Array;
    if (digest(data) !== row.digest) throw Error("INTEGRITY");
    const parsed = JSON.parse(
      inflateSync(data, { maxOutputLength: 5000000 }).toString(),
    );
    if (parsed.version === 1) layout = parsed;
  }
  const bindings = db
    .prepare(
      "SELECT node,source path,name,b.hash,area FROM media.bindings b JOIN media.frames f ON f.id=b.frame JOIN files s ON s.shot=f.shot AND s.path=b.source AND s.hash=b.hash WHERE b.frame=?",
    )
    .all(id)
    .map(
      (v) =>
        ({
          ...v,
          area: v.area ? JSON.parse(String(v.area)) : undefined,
        }) as Binding,
    );
  return { layout, bindings };
}
export function bind(db: DatabaseSync, frame: number, b: Binding) {
  if (!b.path) {
    db.prepare("DELETE FROM media.bindings WHERE frame=? AND node=?").run(
      frame,
      b.node,
    );
    return;
  }
  const file = db
    .prepare(
      "SELECT hash FROM files WHERE path=? AND shot=(SELECT shot FROM media.frames WHERE id=?)",
    )
    .get(b.path, frame);
  const { bindings, layout } = elements(db, frame);
  if (
    !file ||
    file.hash !== b.hash ||
    typeof b.name !== "string" ||
    b.name.length > 256 ||
    !Number.isSafeInteger(b.node) ||
    (!bindings.some((v) => v.node === b.node) && bindings.length >= 256)
  )
    throw Error("STALE");
  let area = null;
  if (b.node < 0 && !layout?.nodes.length && b.area) {
    const { x, y, width, height } = b.area;
    if (
      ![x, y, width, height].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      width <= 0 ||
      height <= 0 ||
      x + width > 16001 ||
      y + height > 16001
    )
      throw Error("REQUEST");
    area = JSON.stringify({ x, y, width, height });
  } else if (!layout?.nodes[b.node - 1]) throw Error("REQUEST");
  db.prepare("INSERT OR REPLACE INTO media.bindings VALUES(?,?,?,?,?,?)").run(
    frame,
    b.node,
    b.path,
    b.name,
    b.hash,
    area,
  );
}
