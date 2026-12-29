import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { _electron } from "playwright";
import { Engine } from "../src/main/engine.ts";

const root = fs.mkdtempSync(path.resolve(".test-rc-load-"));
const baseline = path.resolve(
  process.argv[2] ?? "release/0.8.0-aLsx72/win-unpacked/ARK-Rewind.exe",
);
const candidate = path.resolve(
  fs.readFileSync("release/latest.txt", "utf8").trim(),
);
const fixtureRoot = process.argv[3] ? fs.realpathSync(process.argv[3]) : root;
const reuse = fixtureRoot !== root;
if (
  reuse &&
  (path.dirname(fixtureRoot).toLowerCase() !== process.cwd().toLowerCase() ||
    !path.basename(fixtureRoot).startsWith(".test-rc-load-"))
)
  throw new Error("Reuse requires a previous disposable benchmark fixture");
const resultPath = path.join(root, "measurements.json");
const samples = [];
const environment = {
  platform: os.platform(),
  arch: os.arch(),
  release: os.release(),
  cpu: os.cpus()[0].model,
  logicalCpus: os.cpus().length,
  ramBytes: os.totalmem(),
  node: process.version,
  workspace: process.cwd(),
  fixtureRoot,
};
const write = () =>
  fs.writeFileSync(
    resultPath,
    JSON.stringify({ environment, samples }, null, 2),
  );
console.log(root, JSON.stringify(environment));

const source = path.join(fixtureRoot, "project-50000");
const firstFile = path.join(source, "src0", "0.ts");
const history = path.join(fixtureRoot, "project-5000-points");
const seed = path.join(fixtureRoot, "seed");
const texts = Array.from(
  { length: 50_000 },
  (_, i) => `export const n = ${i};\n`,
);
const fixtureBytes = texts.reduce(
  (total, text) => total + Buffer.byteLength(text),
  0,
);
if (reuse) {
  for (const directory of [source, history, seed])
    assert.equal(
      fs.realpathSync(directory).toLowerCase(),
      directory.toLowerCase(),
    );
  assert.equal(
    fs.realpathSync(firstFile).toLowerCase(),
    firstFile.toLowerCase(),
  );
} else {
  fs.mkdirSync(source);
  for (const [i, text] of texts.entries()) {
    const folder = path.join(source, "src" + Math.floor(i / 250));
    if (i % 250 === 0) fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, i + ".ts"), text);
  }
  fs.mkdirSync(history);
  const historyDb = new Engine(path.join(seed, "vault"));
  const projectId = historyDb.run({ op: "add", path: history });
  historyDb.run({ op: "active", id: projectId });
  for (let i = 1; i <= 5000; i++) {
    fs.writeFileSync(
      path.join(history, "main.ts"),
      "export const count = " + i,
    );
    historyDb.capture(projectId, "Revision " + i);
  }
  historyDb.db.close();
}

async function open(exe, profile, ready = "aside") {
  const t = performance.now();
  const app = await _electron.launch({
    executablePath: exe,
    args: ["--user-data-dir=" + profile],
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(150_000);
    await page.locator(ready).first().waitFor();
    return { app, page, elapsed: performance.now() - t };
  } catch (error) {
    console.error("Window readiness failed", exe, profile, page.url());
    await page
      .locator("body")
      .innerText({ timeout: 1000 })
      .then(
        (text) => console.error("Renderer state", text.slice(0, 1000)),
        () => {},
      );
    await app.close();
    throw error;
  }
}
async function startup(exe, profile) {
  const first = await open(exe, profile);
  const memoryMiB = [];
  try {
    await wait(1500);
    for (let n = 0; n < 4; n++) {
      await wait(1000);
      const rss = await first.app.evaluate(({ app }) =>
        app
          .getAppMetrics()
          .reduce((sum, p) => sum + p.memory.workingSetSize, 0),
      );
      memoryMiB.push(rss / 1024);
    }
  } finally {
    await first.app.close();
  }
  const warm = await open(exe, profile);
  await warm.app.close();
  return { firstMs: first.elapsed, warmMs: warm.elapsed, memoryMiB };
}
async function snapshots(exe, profile) {
  fs.writeFileSync(firstFile, "export const n = 0;\n");
  const e = new Engine(path.join(profile, "vault"));
  e.run({ op: "settings", value: { ...e.settings(), delay: 2 } });
  e.db.close();
  const { app, page } = await open(exe, profile);
  try {
    const run = (r) => page.evaluate((request) => window.ark.run(request), r);
    // Measure the first snapshot separately from the launch of the catalog.
    const start = performance.now();
    const id = await run({ op: "add", path: source });
    async function untilPoint(count) {
      const deadline = performance.now() + 150_000;
      while (performance.now() < deadline) {
        const points = await run({ op: "history", id });
        if (points.length >= count) return points;
        await wait(100);
      }
      throw Error(`Snapshot ${count} timed out for ${exe}`);
    }
    await untilPoint(1);
    const firstMs = performance.now() - start;
    const updateMs = [];
    for (let n = 1; n <= 7; n++) {
      const t = performance.now();
      fs.writeFileSync(firstFile, "export const edited = " + n + ";\n");
      await untilPoint(n + 1);
      updateMs.push(performance.now() - t);
    }
    const shots = await run({ op: "history", id });
    assert.equal(shots.length, 8);
    assert.ok(shots.slice(0, 7).every((point) => point.changes === 1));
    assert.equal(shots.at(-1).changes, 50_000);
    const t = performance.now();
    assert.equal(
      (await run({ op: "tree", id, shot: 0, dir: "", deep: true })).filter(
        (item) => !item.folder,
      ).length,
      50_000,
    );
    return {
      files: 50_000,
      fixtureBytes,
      firstMs,
      updateMs,
      treeMs: performance.now() - t,
    };
  } finally {
    await app.close();
  }
}
async function timeline(exe, profile) {
  fs.cpSync(seed, profile, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  const { app, page } = await open(exe, profile, ".card");
  try {
    const reel = page.locator(".track");
    const t = performance.now();
    await page.locator(".card").first().click();
    await page
      .locator(".added")
      .getByText("export const count = 5000", { exact: true })
      .first()
      .waitFor();
    const openMs = performance.now() - t;
    const baseStart = performance.now();
    await page
      .getByLabel(/Compare with|Сравнить с/)
      .first()
      .selectOption("1");
    await page
      .locator(".removed")
      .getByText("export const count = 1", { exact: true })
      .first()
      .waitFor();
    const baseMs = performance.now() - baseStart;
    const switchMs = [];
    for (const n of [2, 2500, 5000, 2499, 3, 4999, 2501]) {
      await reel.evaluate((el, fraction) => {
        el.scrollLeft = fraction * (el.scrollWidth - el.clientWidth);
      }, n / 5000);
      const card = reel.getByText("Revision " + n, { exact: true });
      await card.waitFor();
      const before = performance.now();
      await card.click();
      await page
        .locator(".added")
        .getByText("export const count = " + n, { exact: true })
        .first()
        .waitFor();
      switchMs.push(performance.now() - before);
    }
    return {
      points: 5000,
      openMs,
      baseMs,
      switchMs,
      domButtons: await reel.locator("button").count(),
    };
  } finally {
    await app.close();
  }
}

for (let round = 1; round <= 3; round++) {
  const order =
    round === 2
      ? [
          ["rc", candidate],
          ["baseline", baseline],
        ]
      : [
          ["baseline", baseline],
          ["rc", candidate],
        ];
  for (const [label, exe] of order) {
    const prefix = path.join(root, `${round}-${label}`);
    const sample = { exe, label, round };
    samples.push(sample);
    console.log(`Round ${round} ${label} ${exe}`);
    write();
    sample.startup = await startup(exe, prefix + "-startup");
    write();
    sample.snapshots = await snapshots(exe, prefix + "-snapshots");
    write();
    sample.timeline = await timeline(exe, prefix + "-timeline");
    write();
    const log = fs.openSync(prefix + "-regression.log", "wx");
    try {
      execFileSync(process.execPath, ["tests/regression-ui.mjs", exe], {
        stdio: ["ignore", log, log],
        timeout: 180_000,
      });
    } finally {
      fs.closeSync(log);
    }
    const output = fs.readFileSync(prefix + "-regression.log", "utf8");
    sample.regression = JSON.parse(
      output.match(/^Regression timings (.+)$/m)[1],
    );
    sample.regression.profile = output.match(/^Profile (.+)$/m)[1];
    write();
    console.log(JSON.stringify(sample));
  }
}
console.log("RC LOAD PASS", resultPath);
