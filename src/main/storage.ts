import { compact } from "./manifest.ts";
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import type { Cleanup } from "../shared.ts";

export function transaction<T>(db: DatabaseSync, fn: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
export function schemaVersion(db: DatabaseSync) {
  const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
  if (!Number.isInteger(version) || version < 0 || version > 6)
    throw Error("VERSION");
  return version;
}
export function upgrade(db: DatabaseSync, version = schemaVersion(db)) {
  if (version < 2)
    transaction(db, () =>
      db.exec(`
 ALTER TABLE shots ADD COLUMN note TEXT NOT NULL DEFAULT '';
 ALTER TABLE shots ADD COLUMN automatic INTEGER NOT NULL DEFAULT 0;
 UPDATE shots SET automatic=1 WHERE label='';
 ALTER TABLE projects ADD COLUMN identity TEXT;
 CREATE INDEX file_objects ON files(hash);
 PRAGMA user_version=2;`),
    );
  if (version < 3)
    transaction(db, () =>
      db.exec(`
 CREATE TABLE restore_log(project INTEGER PRIMARY KEY REFERENCES projects,backup INTEGER NOT NULL REFERENCES shots,items TEXT NOT NULL,phase TEXT NOT NULL);
 PRAGMA user_version=3;`),
    );
  if (version < 5)
    transaction(db, () =>
      db.exec(`
 ALTER TABLE shots ADD COLUMN gitHead TEXT;
 ALTER TABLE shots ADD COLUMN gitBranch TEXT;
 CREATE TABLE variants(id INTEGER PRIMARY KEY REFERENCES projects, family INTEGER REFERENCES projects,parent INTEGER REFERENCES projects,created INTEGER,origin TEXT,anchor INTEGER REFERENCES shots,sourceShot INTEGER REFERENCES shots,color TEXT,description TEXT,archived INTEGER DEFAULT 0,removed INTEGER DEFAULT 0,worktree INTEGER,owned TEXT,original TEXT);
 CREATE INDEX variant_family ON variants(family);
 CREATE TABLE variant_jobs(dest TEXT PRIMARY KEY, family INTEGER, id INTEGER, original TEXT, undo INTEGER);
 PRAGMA user_version=5;`),
    );
  if (version < 6)
    transaction(db, () => {
      compact(db);
      db.exec("PRAGMA user_version=6");
    });
}

export function verify(db: DatabaseSync) {
  if (
    db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok" ||
    db.prepare("PRAGMA foreign_key_check").get()
  )
    throw Error("INTEGRITY");
  let count = 0;
  for (const row of db.prepare("SELECT hash,data FROM objects").iterate()) {
    if (
      createHash("sha256")
        .update(row.data as Uint8Array)
        .digest("hex") !== row.hash
    )
      throw Error("INTEGRITY");
    count++;
  }
  return count;
}

export function changes(db: DatabaseSync, from: number, to: number) {
  return db
    .prepare(
      `WITH a AS (SELECT * FROM files WHERE shot=?),b AS (SELECT * FROM files WHERE shot=?)
 SELECT coalesce(a.path,b.path) path,CASE WHEN a.hash IS NULL THEN '+' WHEN b.hash IS NULL THEN '-' ELSE '~' END kind FROM a FULL JOIN b USING(path) WHERE a.hash IS NOT b.hash ORDER BY 1`,
    )
    .all(from, to);
}

export function revisions(db: DatabaseSync, id: number, path: string) {
  return db
    .prepare(
      `WITH versions AS (
 SELECT s.*,f.hash,lag(f.hash) over(order by s.id) previous
 FROM shots s LEFT JOIN files f ON f.shot=s.id AND f.path=? WHERE s.project=?
 ) SELECT id,time,label,changes,pinned,note,automatic,
 CASE WHEN previous IS NULL THEN '+' WHEN hash IS NULL THEN '-' ELSE '~' END kind
 FROM versions WHERE hash IS NOT previous ORDER BY id DESC`,
    )
    .all(path, id);
}

// Temporary candidate set is rebuilt under the write lock at confirmation.
function candidates(
  db: DatabaseSync,
  project: number,
  cutoff: number,
): Cleanup {
  db.exec(
    "CREATE TEMP TABLE IF NOT EXISTS candidates(id INTEGER PRIMARY KEY); DELETE FROM candidates",
  );
  db.prepare(
    `INSERT INTO candidates SELECT id FROM shots WHERE project=? AND time<=?
 AND NOT EXISTS (SELECT 1 FROM media.frames f WHERE f.shot=shots.id AND f.fav=1)
 AND NOT EXISTS (SELECT 1 FROM variants v WHERE v.sourceShot=shots.id OR v.anchor=shots.id)
 AND automatic=1 AND pinned=0 AND note='' AND label=''
 AND id<>(SELECT max(id) FROM shots WHERE project=?)`,
  ).run(project, cutoff, project);
  const rows = db
    .prepare("SELECT id,time FROM shots WHERE id IN candidates ORDER BY id")
    .all();
  const ids = rows.map((row) => Number(row.id));
  const times = rows.map((row) => Number(row.time));
  const bytes = Number(
    db
      .prepare(
        `SELECT coalesce(sum(length(data)),0) n FROM objects
 WHERE hash IN (SELECT hash FROM files WHERE shot IN candidates)
 AND NOT EXISTS (SELECT 1 FROM files WHERE files.hash=objects.hash AND shot NOT IN candidates)`,
      )
      .get()?.n,
  );
  return { ids, times, bytes, cutoff, project };
}
export function preview(db: DatabaseSync, project: number, days: number) {
  if (![0, 7, 30, 90].includes(days)) throw Error("REQUEST");
  return candidates(db, project, Date.now() - days * 86400000);
}
export function prune(db: DatabaseSync, plan: Cleanup) {
  transaction(db, () => {
    const fresh = candidates(db, plan.project, plan.cutoff);
    if (
      !fresh.ids.length ||
      plan.cutoff > Date.now() ||
      fresh.bytes !== plan.bytes ||
      JSON.stringify(fresh.ids) !== JSON.stringify(plan.ids)
    )
      throw Error("STALE");
    const affected = db
      .prepare(
        `WITH chain AS (SELECT id,lag(id) OVER(ORDER BY id) prev FROM shots WHERE project=?)
 SELECT id FROM chain WHERE prev IN candidates AND id NOT IN candidates`,
      )
      .all(plan.project);
    db.exec(`DELETE FROM members WHERE shot IN candidates;
 DELETE FROM digests WHERE id NOT IN (SELECT h FROM members);
 DELETE FROM names WHERE id NOT IN (SELECT n FROM members);
 DELETE FROM shots WHERE id IN candidates;
 DELETE FROM objects WHERE NOT EXISTS (SELECT 1 FROM digests WHERE digests.hash=objects.hash);`);
    const prev = db.prepare(
      "SELECT max(id) id FROM shots WHERE project=? AND id<?",
    );
    const update = db.prepare("UPDATE shots SET changes=? WHERE id=?");
    for (const row of affected) {
      const from = Number(prev.get(plan.project, row.id)?.id ?? 0);
      update.run(changes(db, from, Number(row.id)).length, row.id);
    }
  });
}
