import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import assert from "node:assert/strict";
const root = fs.mkdtempSync(path.resolve(".test-nav-"));
const fixture = fs
  .readFileSync(process.argv[2] || ".test-perf66.log", "utf8")
  .split(/\r?\n/)
  .find((s) => s.startsWith(process.cwd()))
  .split(" " + process.cwd())[0];
assert.equal(path.dirname(fixture), process.cwd());
assert.match(path.basename(fixture), /^\.test-perf-\w+$/);
const db = new DatabaseSync(
  path.join(fixture, "user5000/vault/history.sqlite"),
  { readOnly: true },
);
const project = db.prepare("SELECT path,active FROM projects").get();
assert.equal(project.path, path.join(fixture, "history5000"));
assert.equal(project.active, 0);
const latest = path.resolve(
  fs.readFileSync("release/latest.txt", "utf8").trim(),
);
const releases = process.env.AUDIT_BASELINE
  ? [path.resolve(process.env.AUDIT_BASELINE), latest]
  : [latest];
for (const [i, executablePath] of releases.entries()) {
  const profile = path.join(root, String(i));
  fs.mkdirSync(path.join(profile, "vault"), { recursive: true });
  await backup(db, path.join(profile, "vault/history.sqlite"));
  const app = await _electron.launch({
    executablePath,
    args: ["--user-data-dir=" + profile],
  });
  try {
    const page = await app.firstWindow();
    await page.locator(".card").waitFor();
    const open = performance.now();
    await page.locator(".card").click();
    await page.locator(".added").first().waitFor();
    console.log(executablePath, Math.round(performance.now() - open));
    const times = [];
    for (const n of [1, 2500, 5000, 2499, 2, 4999, 2501]) {
      const reel = page.locator(".track");
      await reel.evaluate(
        (el, p) => (el.scrollLeft = p * (el.scrollWidth - el.clientWidth)),
        n / 5000,
      );
      const card = reel.getByText("Revision " + n, { exact: true });
      await card.waitFor();
      const before = performance.now();
      await card.click();
      await page
        .locator(".added")
        .getByText("export const count = " + n, { exact: true })
        .first()
        .waitFor();
      times.push(Math.round(performance.now() - before));
    }
    console.log(
      "switch ms",
      times.join(", "),
      "median",
      times.sort((a, b) => a - b)[3],
    );
  } finally {
    await app.close();
  }
}
db.close();
