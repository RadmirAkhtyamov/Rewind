import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Engine } from "../src/main/engine.ts";
import type { Entry } from "../src/shared.ts";

test("Explorer isolates working tree from immutable snapshots and other projects", () => {
  const dir = fs.mkdtempSync(path.resolve(".test-explorer-")),
    root = path.join(dir, "Проект");
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "src", "тест.ts"), "one");
  fs.writeFileSync(path.join(root, "src", ".gitignore"), "skip.ts");
  fs.writeFileSync(path.join(root, "src", "skip.ts"), "ignored");
  fs.writeFileSync(path.join(root, ".env"), "test only");
  const e = new Engine(path.join(dir, "vault"));
  try {
    const id = e.run({ op: "add", path: root }) as number;
    e.capture(id, "first");
    const shot = Number(e.db.prepare("select max(id) n from shots").get()!.n);
    const tree = (n: number, d: string, show = false, deep = false) =>
      e.run({ op: "tree", id, shot: n, dir: d, show, deep }) as Entry[];
    assert.deepEqual(
      tree(0, "", true).map((x) => x.path),
      ["src"],
    );
    assert.equal(
      tree(0, "src", true).find((f) => f.path.endsWith("skip.ts"))?.excluded,
      true,
    );
    assert.equal(tree(0, "", true, true).length, 2);
    const read = (name: string, n = 0, p = id) =>
      e.run({ op: "source", id: p, shot: n, path: name });
    for (const bad of ["../x", "src/skip.ts", ".env", "src/../.env"])
      assert.throws(() => read(bad));
    assert.throws(() => tree(0, ".."));
    fs.unlinkSync(path.join(root, "src", "тест.ts"));
    e.capture(id, "removed");
    assert.throws(() => read("src/тест.ts"));
    assert.throws(() => read("src/тест.ts", shot, id + 1));
    assert.deepEqual(read("src/тест.ts", shot), { text: "one", bytes: 3 });
    assert.equal(tree(shot, "src").length, 2);
    assert.equal(tree(0, "src").length, 1);
    const other = path.join(dir, "other");
    fs.mkdirSync(other);
    fs.symlinkSync(other, path.join(root, "link"), "junction");
    assert.throws(() => tree(0, "link"));
    assert.equal(tree(0, "").length, 1);
  } finally {
    e.db.close();
  }
});
