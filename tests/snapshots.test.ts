import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Engine } from "../src/main/engine.ts";
import { Tracker } from "../src/main/tracker.ts";
import type { Cleanup, Shot, Revision } from "../src/shared.ts";

function fixture() {
  const dir = fs.mkdtempSync(path.resolve(".test-engine-"));
  const store = path.join(dir, "db");
  const root = path.join(dir, "Пример");
  fs.mkdirSync(root);
  const e = new Engine(store);
  const id = e.run({ op: "add", path: root }) as number;
  const file = (name: string) => path.join(root, name);
  const write = (name: string, text: string) =>
    fs.writeFileSync(file(name), text);
  const history = () => e.run({ op: "history", id }) as Shot[];
  const capture = (...names: string[]) =>
    e.capture(id, "", true, names.length ? new Set(names) : undefined);
  return { dir, store, root, e, id, file, write, history, capture };
}

test("migrate 0.1 schema twice without losing manual snapshots or bookmarks", () => {
  const dir = fs.mkdtempSync(path.resolve(".test-migration-"));
  const db = new DatabaseSync(path.join(dir, "history.sqlite"));
  db.exec(`CREATE TABLE shots(id INTEGER PRIMARY KEY,project INTEGER,time INTEGER,label TEXT,changes INTEGER,pinned INTEGER);
 INSERT INTO shots VALUES(1,1,1,'',0,1),(2,1,2,'Первая',0,0);`);
  db.close();
  for (let n = 0; n < 2; n++) {
    const e = new Engine(dir);
    const [manual, auto] = e.run({ op: "history", id: 1 }) as Shot[];
    assert.equal(auto.pinned, 1);
    assert.equal(auto.automatic, 1);
    assert.equal(manual.label, "Первая");
    assert.equal(manual.automatic, 0);
    e.db.close();
  }
});

test("SQLite full rolls back a snapshot, releases the lock and preserves the prior version", () => {
  const { e, write, capture, history, id, root } = fixture();
  try {
    write("main.ts", "safe");
    capture();
    const first = history()[0];
    const count = e.db.prepare("PRAGMA main.page_count").get()!.page_count;
    e.db.exec("PRAGMA main.max_page_count=" + count);
    write("main.ts", "a".repeat(256 * 1024));
    assert.throws(() => capture(), /full/i);
    assert.equal(e.db.isTransaction, false);
    assert.deepEqual(history(), [first]);
    assert.equal(e.run({ op: "read", id: first.id, path: "main.ts" }), "safe");
    assert.equal(
      e.db.prepare("PRAGMA integrity_check").get()!.integrity_check,
      "ok",
    );
    e.db.exec("PRAGMA main.max_page_count=1000000");
    capture();
    const size = () =>
      (e.run({ op: "list" }) as { projects: { size: number }[] }).projects[0]
        .size;
    assert.equal(size(), 262148);
    assert.equal(size(), 262148);
    fs.renameSync(root, root + "-offline");
    assert.throws(() => e.capture(id, "offline"));
    assert.equal(history().length, 2);
  } finally {
    e.db.close();
  }
});

test("incremental capture, subtree rename, rules, missing events and file history", () => {
  const { e, id, root, file, write, capture, history } = fixture();
  fs.mkdirSync(file("src"));
  fs.mkdirSync(file("src2"));
  write("src/a", "1");
  write("src2/a", "other");
  write("src/b", "test");
  capture();
  write("src/a", "2");
  assert.equal(capture("src/a").reads, 1);
  assert.equal(capture("src/a").created, false);
  fs.renameSync(file("src"), file("new"));
  capture("src", "new");
  assert.equal(history()[0].changes, 4);
  write("new/.gitignore", "a");
  capture("new/.gitignore");
  assert.equal(e.run({ op: "read", id: 4, path: "new/a" }), "");
  write("lost", "found");
  assert.equal(capture("src2/a").created, false);
  assert.equal(capture().created, true);
  const revisions = e.run({ op: "revisions", id, path: "src/a" }) as Revision[];
  assert.deepEqual(
    revisions.map((r) => r.kind),
    ["-", "~", "+"],
  );
  assert.equal(e.run({ op: "read", id: 5, path: "src2/a" }), "other");
  fs.renameSync(root, root + "-old");
  fs.mkdirSync(root);
  write("index", "unexpected");
  assert.throws(() => capture(), /REPLACED/);
  assert.equal(history().length, 5);
  e.db.close();
});

test("cleanup preview, stale consent, protected points, shared blobs and recomputed deltas", () => {
  const { e, id, dir, write, capture, history } = fixture();
  const plan = () => e.run({ op: "preview", id, days: 0 }) as Cleanup;
  for (const value of [
    "shared",
    "keep",
    "named",
    "manual",
    "bookmarked",
    "orphan",
    "last",
  ]) {
    write("a", value);
    if (value === "manual") e.capture(id, "M");
    else capture();
  }
  const second = path.join(dir, "other");
  fs.mkdirSync(second);
  fs.writeFileSync(path.join(second, "b"), "shared");
  const key = e.run({ op: "add", path: second }) as number;
  e.capture(key, "", true);
  e.run({ op: "annotate", id: 2, label: "", note: "заметка" });
  e.run({ op: "annotate", id: 3, label: "name", note: "" });
  const stale = plan();
  e.run({ op: "pin", id: 5 });
  assert.throws(() => e.run({ op: "prune", plan: stale }), /STALE/);
  assert.equal(history().length, 7);
  const fresh = plan();
  assert.deepEqual(fresh.ids, [1, 6]);
  assert.equal(fresh.bytes, 6);
  e.run({ op: "prune", plan: fresh });
  assert.deepEqual(
    history().map((s) => s.id),
    [7, 5, 4, 3, 2],
  );
  assert.equal(history().at(-1)?.note, "заметка");
  assert.equal(e.run({ op: "verify" }), 6);
  assert.equal(e.run({ op: "read", id: 8, path: "b" }), "shared");
  assert.throws(() => e.run({ op: "prune", plan: fresh }), /STALE/);
  e.db.exec("UPDATE objects SET data=x'00'");
  assert.throws(() => e.run({ op: "verify" }), /INTEGRITY/);
  e.db.close();
});

test("process exit while writing WAL leaves the prior version intact", () => {
  const { e, id, store, write, capture } = fixture();
  write("a", "before");
  capture();
  e.db.close();
  write("a", "after");
  const child = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--input-type=module",
      "-e",
      `
 import {Engine} from "./src/main/engine.ts"
 const e=new Engine(process.argv[1])
 e.db.function("crash",()=>process.exit(73))
 e.db.exec("CREATE TEMP TRIGGER stop AFTER INSERT ON members BEGIN SELECT crash(); END;")
 e.capture(1,"partial")
 `,
      store,
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  assert.equal(child.status, 73, child.stderr);
  const next = new Engine(store);
  assert.equal((next.run({ op: "history", id }) as Shot[]).length, 1);
  assert.equal(next.run({ op: "read", id: 1, path: "a" }), "before");
  assert.equal(next.run({ op: "verify" }), 1);
  next.capture(id, "", true);
  assert.equal(next.run({ op: "read", id: 2, path: "a" }), "after");
  next.db.close();
});

test("large tree reads only changed paths on a batch", (t) => {
  const { e, file, write, capture, history } = fixture();
  for (let n = 0; n < 20; n++) {
    fs.mkdirSync(file("d" + n));
    for (let i = 0; i < 100; i++)
      write("d" + n + "/" + i + ".ts", String(n * 100 + i));
  }
  const start = performance.now();
  assert.equal(capture().reads, 2000);
  const mid = performance.now();
  write("d1/2.ts", "changed");
  assert.equal(capture("d1/2.ts").reads, 1);
  const end = performance.now();
  t.diagnostic(
    "2000 files " +
      Math.round(mid - start) +
      " ms, single edit " +
      Math.round(end - mid) +
      " ms",
  );
  assert.equal(history()[0].changes, 1);
  assert.equal(capture().created, false);
  e.db.close();
});

test("watcher handles offline roots, retry, pause and restart", async () => {
  const { root, write, e, id, history } = fixture();
  fs.renameSync(root, root + "-old");
  const tracker = new Tracker(e, () => {}, 100);
  try {
    assert.ok(e.errors[id]);
    fs.renameSync(root + "-old", root);
    write("a", "one");
    for (let i = 0; i < 30 && !history().length; i++) await sleep(100);
    assert.equal(history().length, 1);
    e.run({ op: "active", id });
    tracker.sync();
    write("a", "two");
    await sleep(250);
    assert.equal(history().length, 1);
    e.run({ op: "active", id });
    tracker.sync();
    await sleep(200);
    assert.equal(history().length, 2);
  } finally {
    tracker.close();
    e.db.close();
  }
});

test("watcher bounds continuous edits and groups short bursts", async () => {
  const { e, write, history } = fixture();
  e.run({ op: "settings", value: { ...e.settings(), delay: 2 } });
  write("index.ts", "initial");
  const tracker = new Tracker(e, () => {});
  try {
    await sleep(250);
    assert.equal(history().length, 1);
    for (let i = 0; i < 18; i++) {
      write("index.ts", String(i));
      await sleep(500);
    }
    assert.equal(history().length, 2);
    await sleep(2400);
    assert.equal(history().length, 3);
    assert.equal(
      e.run({ op: "read", id: history()[0].id, path: "index.ts" }),
      "17",
    );
  } finally {
    tracker.close();
    e.db.close();
  }
});

test("pruning is atomic on failure and permits reusing released space", () => {
  const { e, id, write, history, capture } = fixture();
  write("large", "a".repeat(1150000));
  capture();
  write("large", "b");
  capture();
  const plan = () => e.run({ op: "preview", id, days: 0 }) as Cleanup;
  const before = plan();
  e.db.exec(
    "CREATE TEMP TRIGGER fail BEFORE DELETE ON shots BEGIN SELECT RAISE(ABORT,'abort'); END;",
  );
  assert.throws(() => e.run({ op: "prune", plan: before }), /abort/);
  assert.equal(history().length, 2);
  assert.equal(e.run({ op: "verify" }), 2);
  e.db.exec("DROP TRIGGER fail");
  e.run({ op: "prune", plan: plan() });
  e.run({ op: "settings", value: { ...e.settings(), quota: 1 } });
  write("large", "ok");
  capture();
  assert.equal(history().length, 2);
});
