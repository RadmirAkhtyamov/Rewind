import type { DatabaseSync } from "node:sqlite";
// Keep each snapshot self-contained. Only the dictionaries are shared.
export function compact(db: DatabaseSync) {
  if (
    db.prepare("SELECT type FROM sqlite_master WHERE name='files'").get()
      ?.type === "view"
  )
    return;
  db.exec(`
 CREATE TABLE names(id INTEGER PRIMARY KEY,path TEXT NOT NULL UNIQUE);
 CREATE TABLE digests(id INTEGER PRIMARY KEY,hash TEXT NOT NULL UNIQUE REFERENCES objects);
 CREATE TABLE members(shot INTEGER NOT NULL REFERENCES shots,n INTEGER NOT NULL REFERENCES names,h INTEGER NOT NULL REFERENCES digests,PRIMARY KEY(shot,n)) WITHOUT ROWID;
 INSERT INTO names(path) SELECT DISTINCT path FROM files;
 INSERT INTO digests(hash) SELECT DISTINCT hash FROM files;
 INSERT INTO members SELECT shot,names.id,digests.id FROM files JOIN names USING(path) JOIN digests USING(hash);
 CREATE INDEX member_objects ON members(h);
 `);
  if (
    db
      .prepare(
        "SELECT (SELECT count(*) FROM files) != (SELECT count(*) FROM members) bad",
      )
      .get()?.bad ||
    db.prepare("PRAGMA foreign_key_check").get()
  )
    throw Error("INTEGRITY");
  db.exec(`
 DROP TABLE files;
 CREATE VIEW files AS SELECT shot,path,hash FROM members JOIN names ON names.id=n JOIN digests ON digests.id=h;
 CREATE TRIGGER add_member INSTEAD OF INSERT ON files BEGIN
 INSERT INTO names(path) VALUES(new.path) ON CONFLICT DO NOTHING;
 INSERT INTO digests(hash) VALUES(new.hash) ON CONFLICT DO NOTHING;
 INSERT INTO members VALUES(new.shot,(SELECT id FROM names WHERE path=new.path),(SELECT id FROM digests WHERE hash=new.hash));
 END;`);
}
export function writeManifest(db: DatabaseSync, shot: number | bigint) {
  db.exec(`INSERT OR IGNORE INTO names(path) SELECT path FROM stage;
 INSERT OR IGNORE INTO digests(hash) SELECT hash FROM stage;`);
  db.prepare(
    "INSERT INTO members SELECT ?,names.id,digests.id FROM stage JOIN names USING(path) JOIN digests USING(hash)",
  ).run(shot);
}
