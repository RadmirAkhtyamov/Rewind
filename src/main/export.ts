import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { inside, blocked } from "./files.ts";

export function parts(name: string) {
  const names = name.split("/");
  if (
    names.some(
      (s) =>
        !s ||
        s === "." ||
        s === ".." ||
        blocked.test(s) ||
        /[\\:*?"<>|\x00-\x1f]|[. ]$/.test(s) ||
        /^(?:con(?:in\$|out\$)?|prn|aux|nul|(?:com|lpt)[\d¹²³]) *(?:\.|$)/i.test(
          s,
        ),
    )
  )
    throw Error("PATH");
  return names;
}
export function exportCopy(
  db: DatabaseSync,
  store: string,
  id: number,
  parent: string,
  only?: string,
) {
  const dest = fs.realpathSync.native(parent);
  if (
    inside(store, dest) ||
    db
      .prepare("SELECT path FROM projects")
      .all()
      .some((p) => inside(String(p.path), dest))
  )
    throw Error("DEST");
  const rows = db
    .prepare("SELECT path,hash FROM files WHERE shot=? ORDER BY path")
    .all(id)
    .filter((r) => only === undefined || only === r.path);
  if (!rows.length) throw Error("EMPTY");
  const read = db.prepare("SELECT data FROM objects WHERE hash=?");
  function get(key: string) {
    const data = read.get(key)?.data as Uint8Array;
    if (!data || createHash("sha256").update(data).digest("hex") !== key)
      throw Error("INTEGRITY");
    return data;
  }
  for (const row of rows) {
    parts(String(row.path));
    get(String(row.hash));
  }
  const root = fs.mkdtempSync(path.join(dest, "Rewind-" + id + "-"));
  try {
    for (const row of rows) {
      const names = parts(String(row.path));
      let dir = root;
      if (fs.realpathSync.native(root) !== root) throw Error("PATH");
      for (const part of names.slice(0, -1)) {
        dir = path.join(dir, part);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir);
        if (
          fs.lstatSync(dir).isSymbolicLink() ||
          fs.realpathSync.native(dir) !== dir
        )
          throw Error("PATH");
      }
      const file = path.join(dir, names.at(-1)!);
      if (!inside(root, file)) throw Error("PATH");
      fs.writeFileSync(file, get(String(row.hash)), {
        flag: "wx",
        flush: true,
      });
    }
    return root;
  } catch (e) {
    throw Error("PARTIAL " + root + " " + String(e));
  }
}
