import { writeManifest } from "./manifest.ts";
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { identity, rootOf, scan } from "./files.ts";
import type { Settings } from "../shared.ts";
import { transaction } from "./storage.ts";

export function checkedRoot(db: DatabaseSync, store: string, id: number) {
  const project = db
    .prepare("SELECT path,identity FROM projects WHERE id=?")
    .get(id);
  if (!project) throw Error("PATH");
  const root = String(project.path);
  if (rootOf(root, store) !== root) throw Error("PATH");
  const key = identity(root);
  if (project.identity === null)
    db.prepare(
      "UPDATE projects SET identity=? WHERE id=? AND identity IS NULL",
    ).run(key, id);
  else if (project.identity !== key) throw Error("REPLACED");
  return root;
}

function canPatch(paths: Set<string>) {
  return (
    paths.size > 0 &&
    paths.size <= 64 &&
    Array.from(paths).every(
      (name) =>
        !name.includes("\\") &&
        !name.includes(":") &&
        name
          .split("/")
          .every(
            (p) =>
              !!p &&
              p !== "." &&
              p !== ".." &&
              p.toLowerCase() !== ".gitignore",
          ),
    )
  );
}

export function capture(
  db: DatabaseSync,
  store: string,
  settings: Settings,
  id: number,
  label: string,
  auto: boolean,
  paths?: Set<string>,
) {
  const root = checkedRoot(db, store, id);
  const prev = Number(
    db.prepare("SELECT max(id) id FROM shots WHERE project=?").get(id)?.id || 0,
  );
  const dirty = auto && prev && paths && canPatch(paths) ? paths : undefined;
  const pageSize = Number(db.prepare("PRAGMA page_size").get()?.page_size);
  const used = db.prepare(
    "SELECT page_count-freelist_count AS n FROM pragma_page_count,pragma_freelist_count",
  );
  function checkLimit() {
    if (Number(used.get()?.n) * pageSize > settings.quota * 1024 ** 2)
      throw Error("QUOTA");
  }
  let reads = 0;
  return transaction(db, () => {
    db.exec(
      "CREATE TEMP TABLE IF NOT EXISTS stage(path TEXT PRIMARY KEY,hash TEXT) WITHOUT ROWID; DELETE FROM stage",
    );
    if (dirty) {
      db.prepare(
        "INSERT INTO stage SELECT path,hash FROM files WHERE shot=?",
      ).run(prev);
      const remove = db.prepare(
        "DELETE FROM stage WHERE path=? OR (path>=? AND path<?)",
      );
      for (const name of dirty) remove.run(name, name + "/", name + "0");
    }
    const exists = db.prepare("SELECT data FROM objects WHERE hash=?");
    const put = db.prepare("INSERT INTO objects VALUES(?,?)");
    const file = db.prepare("INSERT INTO stage VALUES(?,?)");
    scan(
      root,
      settings.exclude,
      (name, data) => {
        reads++;
        const hash = createHash("sha256").update(data).digest("hex");
        const stored = exists.get(hash);
        if (!stored) {
          put.run(hash, data);
          checkLimit();
        } else if (!data.equals(stored.data as Uint8Array))
          throw Error("INTEGRITY");
        file.run(name, hash);
      },
      dirty,
    );
    checkedRoot(db, store, id);
    if (
      dirty &&
      Number(
        db
          .prepare(
            "SELECT sum(length(data)) n FROM stage JOIN objects USING(hash)",
          )
          .get()?.n,
      ) >
        1024 ** 3
    )
      throw Error("LIMIT");
    const count = Number(
      db
        .prepare(
          "WITH old AS MATERIALIZED (SELECT path,hash FROM files WHERE shot=?) SELECT count(*) n FROM old FULL JOIN stage USING(path) WHERE old.hash IS NOT stage.hash",
        )
        .get(prev)?.n,
    );
    if (auto && prev && !count) return { created: false, reads };
    const shot = db
      .prepare(
        "INSERT INTO shots(project,time,label,changes,automatic) VALUES(?,?,?,?,?)",
      )
      .run(
        id,
        Date.now(),
        label.trim().slice(0, 120),
        count,
        Number(auto),
      ).lastInsertRowid;
    writeManifest(db, shot);
    checkLimit();
    return { created: true, reads };
  });
}
