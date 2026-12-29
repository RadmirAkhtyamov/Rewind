import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { Engine } from "../src/main/engine.ts";
import { defaults } from "../src/visual.ts";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { _electron } from "playwright";
const root = fs.mkdtempSync(path.resolve(".test-upgrade-picker-"));
console.log(root);
function from(name) {
  const base = fs
    .readFileSync(name, "utf8")
    .split(/\r?\n/)
    .find((v) => v.startsWith(process.cwd()));
  assert.equal(path.dirname(base), process.cwd());
  assert.match(path.basename(base), /^\.test-visual-\w+$/);
  return path.join(base, "profile", "vault");
}
async function copy(log, folder) {
  const dir = path.join(root, folder, "vault");
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ["history.sqlite", "visual.sqlite"]) {
    const source = new DatabaseSync(path.join(from(log), name), {
      readOnly: true,
    });
    await backup(source, path.join(dir, name));
    source.close();
  }
  return dir;
}
const folder = await copy(
  process.argv[2] || ".test-capture-final70.log",
  "old",
);
const legacy = new DatabaseSync(path.join(folder, "visual.sqlite"));
assert.equal(
  legacy
    .prepare("SELECT count(*) n FROM sqlite_master WHERE name='layouts'")
    .get().n,
  0,
);
const hashes = legacy.prepare("SELECT id,hash FROM frames ORDER BY id").all();
legacy.close();
assert.ok(hashes.length >= 80);
const e = new Engine(folder);
e.db.exec("UPDATE projects SET active=0");
for (const { id, hash } of hashes) {
  assert.equal(e.run({ op: "elements", frame: id }).layout, undefined);
  assert.equal(
    createHash("sha256")
      .update(e.run({ op: "frame", hash, thumb: false }))
      .digest("hex"),
    hash,
  );
}
e.db.close();
const app = await _electron.launch({
  executablePath: path.resolve(
    fs.readFileSync("release/latest.txt", "utf8").trim(),
  ),
  args: ["--user-data-dir=" + path.join(root, "old")],
});
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.locator(".card").first().click();
  await page.locator(".visualOpen").first().click();
  // The final offline snapshot has no image. Open a recorded frame explicitly.
  await page.locator(".film .track .thumb img").first().click();
  await page.locator(".pickToggle").click();
  await page.getByText("Ручной выбор", { exact: true }).waitFor();
  await page.screenshot({ path: path.join(root, "legacy-view.png") });
  const file = path.join(root, "old.png");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ filePath: file, canceled: false });
  }, file);
  await page.locator(".stagebar button").filter({ hasText: "PNG" }).click();
  await page.waitForTimeout(1000);
  assert.ok(
    hashes.some(
      (f) =>
        f.hash ===
        createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
    ),
  );
  console.log("Legacy PNG verified", hashes.length);
} finally {
  await app.close();
}
const engine = new Engine(
  await copy(process.argv[3] || ".test-capture71.log", "new"),
);
const frames = engine.run({ op: "visual", id: 1 }).frames;
const routes = new Set(),
  sizes = new Set();
let full = 0,
  count = 0;
for (const f of frames) {
  const { layout } = engine.run({ op: "elements", frame: f.id });
  if (!layout) continue;
  assert.equal(layout.dpr, f.scale);
  assert.ok(Math.abs(layout.width * f.scale - f.width) <= 1);
  assert.ok(Math.abs(layout.height * f.scale - f.height) <= 1);
  for (const node of layout.nodes)
    for (const r of node.rects) {
      assert.ok(
        r.x >= 0 &&
          r.y >= 0 &&
          r.x + r.width <= layout.width + 0.001 &&
          r.y + r.height <= layout.height + 0.001,
      );
    }
  if (f.full) full++;
  routes.add(f.route);
  sizes.add(f.viewport);
  count++;
}
assert.ok(full > 0 && routes.size >= 2 && sizes.size >= 3);
console.log(
  "Geometry",
  count,
  frames.length,
  full,
  [...routes],
  [...sizes],
  defaults.elements,
);
engine.db.close();
