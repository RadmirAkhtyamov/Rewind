import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Engine } from "../src/main/engine.ts";
import type { Shot } from "../src/shared.ts";
function fixture() {
  const dir = fs.mkdtempSync(path.resolve(".test-restore-"));
  const root = path.join(dir, "Пример");
  fs.mkdirSync(root);
  const store = path.join(dir, "vault");
  const e = new Engine(store);
  const id = e.run({ op: "add", path: root }) as number;
  const file = (name: string) => path.join(root, name);
  function write(name: string, value: string | Buffer) {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), value);
  }
  const read = (name: string) => fs.readFileSync(file(name), "utf8");
  return { dir, root, store, id, e, file, write, read };
}
test("multiple files, binary, Unicode, long paths, undo after restart", () => {
  const { store, id, e, file, write, read } = fixture();
  const deep = "папка/".repeat(48) + "данные.ts";
  write(deep, "one");
  write("image", Buffer.from([0, 2, 255]));
  write("removed", "deleted");
  e.capture(id, "v1");
  fs.unlinkSync(file("removed"));
  write("extra", "keep");
  write(deep, "two");
  write("image", "text");
  e.capture(id, "v2");
  const p = e.restore.plan(id, 1);
  assert.equal(p.entries.length, 3);
  assert.ok(p.entries.find((x) => x.path === "image")?.binary);
  e.restore.apply(p.token, false);
  assert.equal(read(deep), "one");
  assert.equal(read("removed"), "deleted");
  assert.deepEqual(fs.readFileSync(file("image")), Buffer.from([0, 2, 255]));
  assert.equal(read("extra"), "keep");
  assert.equal((e.run({ op: "history", id }) as Shot[])[1].automatic, 0);
  e.db.close();
  const next = new Engine(store);
  const undo = next.restore.plan(id, 0, undefined, true);
  next.restore.apply(undo.token, true);
  assert.equal(read(deep), "two");
  assert.equal(read("image"), "text");
  assert.equal(fs.existsSync(file("removed")), false);
  assert.equal(next.restore.state(id), undefined);
  next.db.close();
});
test("conflicting preview, late change, no other writes, refused undo", () => {
  const { id, e, write, read } = fixture();
  write("a", "old");
  write("b", "old");
  e.capture(id, "v1");
  write("a", "new");
  write("b", "new");
  const p = e.restore.plan(id, 1);
  assert.ok(p.entries.every((item) => item.conflict));
  assert.throws(() => e.restore.apply(p.token, false), /CONFLICT/);
  const q = e.restore.plan(id, 1);
  write("b", "race");
  assert.throws(() => e.restore.apply(q.token, true), /CONFLICT/);
  assert.equal(read("a"), "new");
  assert.equal(read("b"), "race");
  e.restore.apply(e.restore.plan(id, 1, ["a"]).token, true);
  assert.equal(read("a"), "old");
  assert.equal(read("b"), "race");
  write("a", "later");
  assert.throws(() => e.restore.plan(id, 0, undefined, true), /CONFLICT/);
  assert.equal(read("a"), "later");
  e.db.close();
});
test("a new ignore rule after the protective point stops the pending write", () => {
  const { id, e, write, read } = fixture();
  write("file.ts", "first");
  e.capture(id, "first");
  write("file.ts", "second");
  e.capture(id, "second");
  const plan = e.restore.plan(id, 1);
  const capture = e.capture.bind(e);
  e.capture = (...args) => {
    const point = capture(...args);
    write(".gitignore", "file.ts\n");
    return point;
  };
  assert.throws(() => e.restore.apply(plan.token, false), /EXCLUDED file\.ts/);
  assert.equal(read("file.ts"), "second");
  assert.deepEqual(e.restore.state(id), { pending: true, backup: 3 });
  e.restore.apply(e.restore.plan(id, 0, undefined, true).token, false);
  assert.equal(e.restore.state(id), undefined);
  e.db.close();
});
test("fragment keeps BOM, CRLF and unrelated edits", () => {
  const { id, e, write, read } = fixture();
  write("a", "\uFEFFfirst\r\nmiddle\r\nlast");
  e.capture(id, "v1");
  write("a", "\uFEFFsecond\r\nmiddle\r\nnew");
  const plan = e.restore.plan(id, 1, ["a"]);
  e.restore.apply(plan.token, true, [0]);
  assert.equal(read("a"), "\uFEFFfirst\r\nmiddle\r\nnew");
  e.restore.apply(e.restore.plan(id, 0, undefined, true).token, true);
  assert.equal(read("a"), "\uFEFFsecond\r\nmiddle\r\nnew");
  e.db.close();
});
test("excluded files, path escape, corrupted blobs, quota and invalid requests fail closed", () => {
  const { id, e, write, read } = fixture();
  write("a", "old");
  e.capture(id, "1");
  write("a", "new");
  write(".gitignore", "a");
  assert.throws(() => e.restore.plan(id, 1), /EXCLUDED/);
  write(".gitignore", "");
  assert.throws(() => e.restore.plan(id, 1, ["../a"]), /STALE/);
  assert.throws(() => e.restore.plan(id + 1, 1), /PATH/);
  const p = e.restore.plan(id, 1);
  e.run({ op: "settings", value: { ...e.settings(), quota: 1 } });
  write("huge", Buffer.alloc(1200000));
  assert.throws(() => e.restore.apply(p.token, true), /QUOTA/);
  e.db.exec("UPDATE objects SET data=x'00'");
  assert.throws(() => e.restore.plan(id, 1), /INTEGRITY/);
  assert.equal(read("a"), "new");
  e.db.close();
});
test("process interrupted between two atomic replacements can be rolled back", () => {
  const { id, e, write, read, store } = fixture();
  write("a", "1");
  write("b", "1");
  e.capture(id, "v1");
  write("a", "2");
  write("b", "2");
  e.capture(id, "v2");
  e.db.close();
  const result = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--input-type=module",
      "-e",
      `
 import fs from "node:fs"
 import {Engine} from "./src/main/engine.ts"
 const e=new Engine(process.argv[1])
 const rename=fs.renameSync
 fs.renameSync=(a,b)=>{rename(a,b);process.exit(79)}
 e.restore.apply(e.restore.plan(1,1).token,true)
 `,
      store,
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  assert.equal(result.status, 79, result.stderr);
  const next = new Engine(store);
  assert.equal(next.restore.state(id)?.pending, true);
  assert.equal(read("a"), "1");
  assert.equal(read("b"), "2");
  const plan = next.restore.plan(id, 0, undefined, true);
  assert.equal(plan.entries.length, 1);
  next.restore.apply(plan.token, true);
  assert.equal(read("a"), "2");
  assert.equal(read("b"), "2");
  assert.equal(next.restore.state(id), undefined);
  next.db.close();
});

test("late external write after first replacement is preserved during recovery", () => {
  const { e, id, write, read } = fixture();
  write("a", "old");
  write("b", "old");
  e.capture(id, "old");
  write("a", "current");
  write("b", "current");
  e.capture(id, "current");
  const rename = fs.renameSync;
  try {
    fs.renameSync = (a, b) => {
      rename(a, b);
      write("b", "external");
    };
    assert.throws(
      () => e.restore.apply(e.restore.plan(id, 1).token, false),
      /CONFLICT/,
    );
  } finally {
    fs.renameSync = rename;
  }
  assert.equal(read("a"), "old");
  assert.equal(read("b"), "external");
  const recovery = e.restore.plan(id, 0, undefined, true);
  assert.deepEqual(recovery.skipped, ["b"]);
  assert.throws(() => e.restore.apply(recovery.token, false), /CONFLICT/);
  e.restore.apply(e.restore.plan(id, 0, undefined, true).token, true);
  assert.equal(read("a"), "current");
  assert.equal(read("b"), "external");
  assert.equal(e.restore.state(id), undefined);
  e.db.close();
});

test("junction substitution after preview cannot write outside project", () => {
  const { dir, e, id, file, write } = fixture();
  write("sub/a", "old");
  e.capture(id, "old");
  write("sub/a", "current");
  const plan = e.restore.plan(id, 1);
  const external = path.join(dir, "outside");
  fs.renameSync(file("sub"), external);
  fs.symlinkSync(external, file("sub"), "junction");
  assert.throws(() => e.restore.apply(plan.token, true), /PATH/);
  assert.equal(fs.readFileSync(path.join(external, "a"), "utf8"), "current");
  e.db.close();
});

test("large project restore and rollback avoid touching unselected paths", () => {
  const { e, id, write, read } = fixture();
  for (let n = 0; n < 1000; n++)
    write("d" + Math.floor(n / 50) + "/" + n + ".ts", "const i = " + n);
  e.capture(id, "initial");
  write("d0/0.ts", "changed");
  write("d19/999.ts", "other");
  e.capture(id, "later");
  const plan = e.restore.plan(id, 1);
  assert.equal(plan.entries.length, 2);
  e.restore.apply(plan.token, false);
  assert.equal(read("d0/0.ts"), "const i = 0");
  assert.equal(read("d19/999.ts"), "const i = 999");
  assert.equal(read("d10/525.ts"), "const i = 525");
  e.restore.apply(e.restore.plan(id, 0, undefined, true).token, true);
  assert.equal(read("d19/999.ts"), "other");
  e.db.close();
});

test("interruption between hard-link publication and staging cleanup", () => {
  const { e, id, file, write, store } = fixture();
  write("a", "snapshot");
  e.capture(id, "first");
  fs.unlinkSync(file("a"));
  e.capture(id, "deleted");
  e.db.close();
  const child = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--input-type=module",
      "-e",
      `
 import fs from "node:fs"
 import {Engine} from "./src/main/engine.ts"
 const e=new Engine(process.argv[1])
 const link=fs.linkSync
 fs.linkSync=(a,b)=>{link(a,b);process.exit(81)}
 e.restore.apply(e.restore.plan(1,1).token,true)
 `,
      store,
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  assert.equal(child.status, 81, child.stderr);
  const next = new Engine(store);
  assert.equal(fs.statSync(file("a")).nlink, 2);
  const plan = next.restore.plan(id, 0, undefined, true);
  assert.equal(fs.statSync(file("a")).nlink, 1);
  assert.equal(plan.entries[0].after, null);
  next.restore.apply(plan.token, true);
  assert.equal(fs.existsSync(file("a")), false);
  next.db.close();
});
