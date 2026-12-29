import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
const root = fs.mkdtempSync(path.resolve(".test-desktop-"));
console.log(root);
const executablePath = path.resolve(
  fs.readFileSync("release/latest.txt", "utf8").trim(),
);
const args = ["--user-data-dir=" + path.join(root, "profile")];
async function launch(demo = false) {
  const app = await _electron.launch({
    executablePath,
    args: [...args, ...(demo ? ["--rewind-demo"] : [])],
  });
  const page = await app.firstWindow();
  await page.locator("aside").waitFor({ timeout: 15000 });
  await app.evaluate(({ app }) => {
    globalThis.repeated = false;
    app.once("second-instance", () => (globalThis.repeated = true));
  });
  return { app, page };
}
const main = await launch();
let demo;
try {
  assert.equal(await main.page.title(), "Rewind");
  const icon = await main.app.evaluate(async ({ app }) =>
    (await app.getFileIcon(process.execPath, { size: "large" })).toPNG(),
  );
  fs.writeFileSync(path.join(root, "app-icon.png"), Buffer.from(icon));
  const secondary = spawn(executablePath, args, {
    windowsHide: true,
    stdio: "ignore",
  });
  const closed = await once(secondary, "exit", {
    signal: AbortSignal.timeout(12000),
  });
  console.log("second", closed);
  assert.ok(await main.app.evaluate(() => globalThis.repeated));
  demo = await launch(true);
  const page = demo.page;
  await page.locator(".card").first().waitFor();
  await main.page.locator(".guide").click();
  await main.page.locator(".demo").click();
  for (
    let n = 0;
    n < 40 && !(await demo.app.evaluate(() => globalThis.repeated));
    n++
  )
    await page.waitForTimeout(200);
  assert.ok(await demo.app.evaluate(() => globalThis.repeated));
  assert.equal(await main.page.locator(".card").count(), 0);
  await page.locator(".card").click();
  await page.keyboard.press("Alt+1");
  await page.locator(".notes summary").click();
  await page.getByText("Заметка", { exact: true }).click();
  await page.locator("dialog").waitFor();
  await page.screenshot({ path: path.join(root, "note.png") });
  await page.keyboard.press("Escape");
  await page.getByTitle("История файла").click();
  await page.locator(".events button").first().waitFor();
  await page.screenshot({ path: path.join(root, "files.png") });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+s");
  await page.locator("dialog input").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.name), "name");
  await page.keyboard.press("Escape");
  await page.getByTitle("Приостановить", { exact: true }).click();
  await page.getByText("Продолжить", { exact: true }).click();
  await page.getByTitle("Приостановить", { exact: true }).waitFor();
  await page.locator(".backHome").click();
  await page.locator("aside button").first().click();
  const sort = page.locator(".tools select");
  for (const key of ["name", "time", "recent"]) {
    await sort.selectOption(key);
    assert.equal(await sort.inputValue(), key);
  }
  await page.locator("aside button").nth(2).click();
  await page.locator(".card").first().waitFor();
  await page.locator("aside button").last().click();
  await page.locator("select").nth(1).selectOption("system");
  await page.locator('select:has(option:text-is("8192"))').selectOption("8192");
  await page.locator("textarea").fill("scratch/**");
  await page.getByText("Сохранить", { exact: true }).click();
  await page.waitForFunction(
    async () =>
      (await window.ark.run({ op: "list" })).settings.exclude === "scratch/**",
  );
  await demo.app.close();
  demo = await launch(true);
  const state = await demo.page.evaluate(() => window.ark.run({ op: "list" }));
  assert.equal(state.settings.theme, "system");
  assert.equal(state.settings.quota, 8192);
  assert.equal(state.settings.exclude, "scratch/**");
  assert.equal(state.projects.length, 1);
  console.log("DESKTOP PASS");
} finally {
  await demo?.app.close();
  await main.app.close();
}
