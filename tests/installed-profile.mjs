import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { _electron } from "playwright";

const [mode, executablePath, version, root, label, expectedProfile] =
  process.argv.slice(2);
assert.ok(["blank", "fresh", "seed", "check", "hold"].includes(mode));
const project = path.join(root, "Upgrade fixture");
const file = path.join(project, "main.ts");
const first = "export const value = 'first';\n";
const second = "export const value = 'second';\n";
const profile =
  mode === "blank" ? path.join(root, "clean-profile") : expectedProfile;
assert.ok(profile);
const args = mode === "blank" ? ["--user-data-dir=" + profile] : [];
const app = await _electron.launch({ executablePath, args });
try {
  const page = await app.firstWindow();
  await page.locator("aside").waitFor();
  assert.equal(await app.evaluate(({ app }) => app.getVersion()), version);
  assert.equal(
    (await app.evaluate(({ app }) => app.getPath("userData"))).toLowerCase(),
    profile.toLowerCase(),
  );
  const run = (r) => page.evaluate((request) => window.ark.run(request), r);
  if (mode === "blank" || mode === "fresh") {
    assert.deepEqual((await run({ op: "list" })).projects, []);
    await page.screenshot({ path: path.join(root, label + ".png") });
  } else if (mode === "seed") {
    fs.mkdirSync(project);
    fs.writeFileSync(file, first, { flag: "wx" });
    const state = await run({ op: "list" });
    assert.deepEqual(state.projects, []);
    await run({
      op: "settings",
      value: { ...state.settings, lang: "en", theme: "light", delay: 120 },
    });
    const id = await run({ op: "add", path: project });
    let points = [];
    for (let n = 0; n < 100 && !points.length; n++) {
      points = await run({ op: "history", id });
      if (!points.length) await wait(100);
    }
    assert.equal(points.length, 1);
    const [point] = points;
    await run({ op: "pin", id: point.id });
    await run({ op: "active", id });
    fs.writeFileSync(file, second);
    await run({ op: "snapshot", id, label: "Upgrade marker" });
  } else if (mode === "hold") {
    fs.writeFileSync(path.join(root, "running"), "ready", { flag: "wx" });
    const stop = path.join(root, "close-running");
    for (let n = 0; n < 1800 && !fs.existsSync(stop); n++) await wait(100);
    assert.ok(fs.existsSync(stop));
  } else {
    const state = await run({ op: "list" });
    assert.equal(state.settings.lang, "en");
    assert.equal(state.settings.theme, "light");
    assert.equal(state.projects.length, 1);
    const [saved] = state.projects;
    assert.equal(saved.path.toLowerCase(), project.toLowerCase());
    const [latest, original] = await run({ op: "history", id: saved.id });
    assert.equal(latest.label, "Upgrade marker");
    assert.equal(original.pinned, 1);
    assert.equal(
      await run({ op: "read", id: original.id, path: "main.ts" }),
      first,
    );
    assert.equal(
      await run({ op: "read", id: latest.id, path: "main.ts" }),
      second,
    );
    assert.equal(fs.readFileSync(file, "utf8"), second);
    assert.ok((await run({ op: "verify" })) >= 2);
    await page.locator(".card").filter({ hasText: "Upgrade fixture" }).click();
    await page.locator(".track").waitFor();
    await page.screenshot({ path: path.join(root, label + ".png") });
  }
  console.log("INSTALLED PROFILE PASS", mode, version, profile, executablePath);
} finally {
  await app.close();
}
