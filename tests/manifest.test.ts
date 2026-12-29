import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { upgrade, transaction } from "../src/main/storage.ts";
test("v5 dictionaries roll back on failure, migrate existing snapshots and retain shared objects", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE shots(id INTEGER PRIMARY KEY);
 CREATE TABLE objects(hash TEXT PRIMARY KEY,data BLOB);
 CREATE TABLE files(shot INTEGER REFERENCES shots,path TEXT,hash TEXT REFERENCES objects,PRIMARY KEY(shot,path)) WITHOUT ROWID;
 CREATE INDEX file_objects ON files(hash);
 INSERT INTO shots VALUES (1),(2),(3);
 INSERT INTO objects VALUES('a',X'41'),('b',X'42');
 INSERT INTO files VALUES (1,'src/код.ts','a'),(2,'src/код.ts','b'),(3,'src/код.ts','a');
 PRAGMA user_version=5;
 CREATE TABLE members(block INTEGER);`);
  const contents = () =>
    db.prepare("SELECT shot,path,hash FROM files ORDER BY shot").all();
  const before = contents();
  assert.throws(() => upgrade(db), /members/);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 5);
  assert.deepEqual(contents(), before);
  assert.equal(
    db.prepare("SELECT 1 FROM sqlite_master WHERE name='names'").get(),
    undefined,
  );
  db.exec("DROP TABLE members");
  upgrade(db);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 6);
  assert.deepEqual(contents(), before);
  assert.throws(() =>
    transaction(db, () =>
      db.exec("INSERT INTO files VALUES(1,'src/код.ts','b')"),
    ),
  );
  assert.deepEqual(contents(), before);
  assert.equal(db.prepare("SELECT count(*) n FROM names").get()?.n, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM digests").get()?.n, 2);
  db.close();
});
