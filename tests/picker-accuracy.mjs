import path from "node:path";
import fs from "node:fs";
import { DatabaseSync, backup } from "node:sqlite";
import assert from "node:assert/strict";
import { Engine } from "../src/main/engine.ts";
import { Indexer } from "../src/ai/indexer.ts";
import { matcher } from "../src/picker/match.ts";
import { chain } from "../src/picker/geometry.ts";
// Independent ground truth for pickerFixture.mjs. Never passed to the matcher.
const original = path.resolve(process.argv[2] || "");
assert.equal(path.dirname(original), process.cwd());
assert.match(path.basename(original), /^\.test-picker-\w+$/);
const temp = fs.mkdtempSync(path.resolve(".test-accuracy-"));
for (const name of ["history.sqlite", "visual.sqlite"]) {
  const db = new DatabaseSync(path.join(original, "profile", "vault", name), {
    readOnly: true,
  });
  await backup(db, path.join(temp, name));
  db.close();
}
const engine = new Engine(temp),
  idx = new Indexer(engine);
const counts = {},
  errors = [];
try {
  for (let shot = 1; shot <= 3; shot++) {
    const data = engine.run({ op: "elements", frame: shot });
    assert.equal(data.bindings.length, 0);
    const index = idx.index({ id: 1, shot });
    const match = matcher(index, data);
    for (const node of data.layout.nodes) {
      const tags = chain(data.layout, node).map((n) => n.tag);
      if (!tags.includes("main")) continue;
      const expected = tags.includes("nav")
        ? "Navigation"
        : tags.includes("aside")
          ? shot === 3 && node.tag === "button"
            ? "Account"
            : "Sidebar"
          : tags.includes("article")
            ? "Card"
            : tags.includes("section")
              ? "Workspace"
              : "App";
      const first = match(node)[0];
      const confidence = first?.confidence || "UNRESOLVED";
      const bucket = (counts[confidence] ??= {
        correct: 0,
        wrong: 0,
        unresolved: 0,
      });
      if (!first?.name) bucket.unresolved++;
      else if (first.name === expected) bucket.correct++;
      else {
        bucket.wrong++;
        errors.push([shot, tags.join(">"), expected, first.name, confidence]);
      }
    }
  }
  console.log(JSON.stringify({ counts, errors }, null, 2));
} finally {
  idx.db.close();
  engine.db.close();
}
