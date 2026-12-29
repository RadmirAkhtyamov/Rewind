import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { Engine } from "../src/main/engine.ts";
import { capture } from "../src/main/capture.ts";
const tmp = fs.mkdtempSync(path.resolve(".test-manifests-")),
  dir = path.join(tmp, "app");
fs.mkdirSync(dir);
for (let i = 0; i < 1000; i++)
  fs.writeFileSync(
    path.join(dir, "component-" + i + ".ts"),
    "export const n=" + i,
  );
const e = new Engine(path.join(tmp, "vault")),
  id = e.run({ op: "add", path: dir }),
  start = performance.now();
const used = () =>
  Number(
    e.db
      .prepare(
        "select (page_count-freelist_count)*4096 n from pragma_page_count,pragma_freelist_count",
      )
      .get().n,
  );
let first;
for (let i = 0; i < 150; i++) {
  fs.writeFileSync(path.join(dir, "test.ts"), String(i));
  capture(
    e.db,
    e.location,
    e.settings(),
    id,
    i === 0 ? "Initial" : "",
    i !== 0,
    new Set(["test.ts"]),
  );
  if (!i) first = used();
}
console.log({
  tmp,
  first,
  total: used(),
  growth: used() - first,
  ms: performance.now() - start,
});
const plan = e.run({ op: "preview", id, days: 0 });
assert.equal(plan.ids.length, 148);
e.run({ op: "prune", plan });
for (const i of [1, 150]) {
  assert.equal(e.run({ op: "read", id: i, path: "test.ts" }), String(i - 1));
  assert.equal(
    e.run({ op: "read", id: i, path: "component-800.ts" }),
    "export const n=800",
  );
}
e.run({ op: "verify" });
e.db.close();
console.log("PASS");
