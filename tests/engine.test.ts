import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Engine } from "../src/main/engine.ts";
import type { State, Shot } from "../src/shared.ts";

test("Unicode lifecycle, deduplication, ignores, persistence, rollback and integrity", () => {
  const dir = fs.mkdtempSync(path.resolve(".test-db-"));
  const store = path.join(dir, "store");
  const root = path.join(dir, "Код");
  fs.mkdirSync(root);
  const file = (name: string) => path.join(root, name);
  const write = (name: string, text: string) =>
    fs.writeFileSync(file(name), text);
  let e = new Engine(store);
  assert.throws(() => e.run({ op: "add", path: dir }));
  const id = e.run({ op: "add", path: root }) as number;
  assert.equal(e.run({ op: "add", path: root }), id);
  e.run({
    op: "settings",
    value: { ...e.settings(), exclude: "*.skip", lang: "en" },
  });
  write(".gitignore", "abc/");
  for (const name of ["abc", "node_modules", ".git"]) {
    fs.mkdirSync(file(name));
    write(name + "/file", "bad");
  }
  for (const name of [
    ".env.local",
    "id_rsa",
    "cert.pem",
    "file.skip",
    "credentials.json",
  ])
    write(name, "bad");
  fs.symlinkSync(store, file("link"), "junction");
  write("я.ts", "one");
  write("copy", "one");
  e.capture(id, "first");
  const history = () => e.run({ op: "history", id }) as Shot[];
  assert.equal(history()[0].changes, 3);
  assert.equal(e.db.prepare("select count(*) n from objects").get()?.n, 2);
  e.capture(id, "", true);
  assert.equal(history().length, 1);
  write("я.ts", "two");
  fs.renameSync(file("copy"), file("moved"));
  e.capture(id, "second");
  assert.equal(history()[0].changes, 3);
  fs.unlinkSync(file("moved"));
  e.capture(id, "third");
  assert.deepEqual(
    JSON.parse(JSON.stringify(e.run({ op: "changes", from: 2, to: 3 }))),
    [{ kind: "-", path: "moved" }],
  );
  e.run({ op: "settings", value: { ...e.settings(), quota: 1 } });
  write("large", "a".repeat(1024 ** 2));
  assert.throws(() => e.capture(id, "quota"), /QUOTA/);
  assert.equal(history().length, 3);
  e.run({ op: "settings", value: { ...e.settings(), quota: 4096 } });
  write("large", "");
  fs.truncateSync(file("large"), 34 * 1024 ** 2);
  assert.throws(() => e.capture(id, "bad"), /LIMIT/);
  assert.equal(history().length, 3);
  e.db.close();
  e = new Engine(store);
  assert.equal((e.run({ op: "list" }) as State).projects.length, 1);
  assert.equal(e.settings().lang, "en");
  const read = () => e.run({ op: "read", id: 1, path: "я.ts" });
  assert.equal(read(), "one");
  const copy = (parent: string, only?: string) =>
    e.run({ op: "export", id: 1, parent, only }) as string;
  assert.throws(() => copy(root), /DEST/);
  const restored = copy(dir);
  assert.equal(fs.readFileSync(path.join(restored, "copy"), "utf8"), "one");
  assert.equal(fs.readFileSync(file("я.ts"), "utf8"), "two");
  assert.deepEqual(fs.readdirSync(copy(dir, "я.ts")), ["я.ts"]);
  e.db.exec("UPDATE names SET path='../escape' WHERE path='copy'");
  assert.throws(() => copy(dir), /PATH/);
  e.db.exec("UPDATE objects SET data=x'00'");
  assert.throws(read, /INTEGRITY/);
  e.db.close();
});
