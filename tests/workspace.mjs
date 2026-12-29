import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const root = fs.mkdtempSync(path.resolve(".test-workspace-"));
console.log(root);
const executablePath = path.resolve(
  fs.readFileSync("release/latest.txt", "utf8").trim(),
);
import { Engine } from "../src/main/engine.ts";
const project = path.join(root, "Тест дерева");
fs.mkdirSync(path.join(project, "many"), { recursive: true });
fs.writeFileSync(path.join(project, "demo.ts"), "const demo=1");
for (let i = 0; i < 5000; i++)
  fs.writeFileSync(
    path.join(project, "many", String(i) + ".ts"),
    "export const index=" + i,
  );

const e = new Engine(path.join(root, "user", "vault"));
const id = e.run({ op: "add", path: project });
e.capture(id, "first");
e.db.close();
const app = await _electron.launch({
  executablePath,
  args: ["--user-data-dir=" + path.join(root, "user")],
});
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.locator(".card").click({ timeout: 30000 });
  await page.locator(".modes button").first().click();
  await page
    .locator(".treeView button[title='many']")
    .waitFor({ timeout: 30000 });
  const start = performance.now();
  await page.locator(".treeView button[title='many']").click();
  await page.locator(".treeView button[title='many/0.ts']").waitFor();
  console.log(
    "5000 files expand ms",
    Math.round(performance.now() - start),
    "DOM",
    await page.locator(".treeView button").count(),
  );
  assert.ok((await page.locator(".treeView button").count()) < 100);
  await page.locator(".treeView").press("End");
  await page.locator(".treeView button[title='many/4999.ts']").waitFor();
  await page.locator(".treeView").press("Home");
  await page.locator(".treeView button[title='many']").click();
  await page.locator(".treeView button[title='demo.ts']").click();
  await page.locator(".sourceView").waitFor();
  await page.locator(".canvas .strip button").first().click();
  await page
    .locator(".sourceMeta")
    .filter({ hasText: "Рабочая папка" })
    .waitFor();
  const file = path.join(project, "demo.ts");
  const t = performance.now();
  fs.writeFileSync(file, "const demo=2");
  await page.waitForFunction(() =>
    document.querySelector(".sourceView")?.textContent.includes("demo=2"),
  );
  console.log("Watch to preview ms", Math.round(performance.now() - t));
  await page.locator(".canvas .strip button").first().click();
  await page.waitForFunction(() =>
    document.querySelector(".sourceView")?.textContent.includes("demo=1"),
  );
  assert.equal(fs.readFileSync(file, "utf8"), "const demo=2");
  await page.keyboard.press("Control+Tab");
  await page.waitForTimeout(300);
  await page.keyboard.press("Control+Tab");
  await page.locator(".sourceView").waitFor();
  for (const mode of ["full", "off"]) {
    await page.locator(".backHome").click();
    await page.locator("aside button").last().click();
    await page.locator(".settingsPage nav input").fill("эффекты");
    await page
      .locator('.prefs select:has(option[value="full"])')
      .selectOption(mode);
    await page.locator("aside button").first().click();
    await page.locator(".card").click();
    await page.locator(".modes button").first().click();
    await page.locator(".sourceView").waitFor();
    await wait(900);
    const sample = () =>
      app.evaluate(({ app }) =>
        app
          .getAppMetrics()
          .reduce(
            (v, p) => [
              v[0] + p.memory.workingSetSize / 1024,
              v[1] + Math.max(0, p.cpu.percentCPUUsage),
            ],
            [0, 0],
          ),
      );
    await sample();
    let rss = 0,
      cpu = 0;
    for (let i = 0; i < 4; i++) {
      await wait(700);
      const [m, c] = await sample();
      rss += m;
      cpu += c;
    }
    console.log(
      "effects",
      mode,
      "MiB",
      (rss / 4).toFixed(2),
      "cpu",
      (cpu / 4).toFixed(2),
    );
  }
  console.log("WORKSPACE PASS");
} finally {
  await app.close();
}
