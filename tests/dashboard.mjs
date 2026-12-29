import path from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";
import { DatabaseSync, backup } from "node:sqlite";
import { _electron } from "playwright";
import { Engine } from "../src/main/engine.ts";

const dir = fs.mkdtempSync(path.resolve(".test-home-"));
console.log(dir);
const fixture = (test) => {
  const source = fs
    .readFileSync(
      ".test-" + test + (process.env.AUDIT_LOG_SUFFIX || "") + ".log",
      "utf8",
    )
    .trim()
    .split(/\r?\n/)
    .find((line) => line.startsWith(process.cwd()));
  assert.equal(path.dirname(source), process.cwd());
  assert.match(path.basename(source), /^\.test-(branches|audit65)-\w+$/);
  return path.join(source, "profile");
};
const source = fixture("branches"),
  demo = path.join(fixture("audit65"), "DemoProfile", "vault");
const user = path.join(dir, "profile"),
  vault = path.join(user, "vault");
fs.mkdirSync(vault, { recursive: true });
for (const name of ["history.sqlite", "visual.sqlite"]) {
  const db = new DatabaseSync(path.join(source, "vault", name), {
    readOnly: true,
  });
  await backup(db, path.join(vault, name));
  db.close();
}
const e = new Engine(vault);
const sample = new DatabaseSync(path.join(demo, "history.sqlite"), {
  readOnly: true,
});
const images = new DatabaseSync(path.join(demo, "visual.sqlite"), {
  readOnly: true,
});
try {
  e.run({
    op: "settings",
    value: { ...e.settings(), lang: "ru", theme: "dark", grid: true },
  });
  for (const p of e.run({ op: "list" }).projects)
    assert.ok(p.path.startsWith(path.dirname(source) + path.sep));
  const project = path.join(dir, "Атлас · Demo");
  fs.mkdirSync(project);
  const id = e.run({ op: "add", path: project });
  for (const { shot, data, label } of sample
    .prepare(
      "SELECT files.shot,objects.data,shots.label FROM files JOIN shots ON shots.id=files.shot JOIN objects USING(hash) WHERE files.path='index.html' ORDER BY files.shot",
    )
    .all()) {
    fs.writeFileSync(path.join(project, "index.html"), data);
    e.capture(id, label);
    const pic = images
      .prepare(
        "SELECT width,height,device,route,png,thumb FROM frames JOIN images USING(hash) WHERE shot=?",
      )
      .get(shot);
    e.media.commit(
      {
        id,
        shot: e.run({ op: "history", id })[0].id,
        config: e.media.config(id),
      },
      [pic],
    );
  }
  e.run({ op: "fav", id });
} finally {
  e.db.close();
  sample.close();
  images.close();
}
const app = await _electron.launch({
  executablePath: path.resolve(
    fs.readFileSync("release/latest.txt", "utf8").trim(),
  ),
  args: ["--user-data-dir=" + user],
});
try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1366, 768),
  );
  await page.locator(".card .thumb img").nth(2).waitFor({ timeout: 8000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(dir, "01-projects.png") });
  for (const key of ["name", "time", "recent"]) {
    await page.locator(".tools select").selectOption(key);
    const names = await page.locator(".card .crumb").allTextContents();
    console.log(key, names);
    assert.equal(names.length, 3);
    if (key === "name")
      assert.deepEqual(
        names,
        names.slice().sort((a, b) => a.localeCompare(b, "ru")),
      );
  }
  for (const theme of ["light", "dark"]) {
    await page.locator("aside button").last().click();
    await page.locator("select").nth(1).selectOption(theme);
    await page.locator("aside button").first().click();
    await page.locator(".card .thumb img").nth(2).waitFor();
    await page.waitForTimeout(1600);
    await page.screenshot({ path: path.join(dir, theme + ".png") });
  }
  console.log("DASHBOARD PASS");
} finally {
  await app.close();
}
