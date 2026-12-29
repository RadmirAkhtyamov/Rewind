import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const dir = fs.mkdtempSync(path.resolve(".test-ui-"));
const project = path.join(dir, "Пример");
fs.mkdirSync(project);
fs.writeFileSync(path.join(project, "index.ts"), "const x = 1");
async function launch() {
  const app = await _electron.launch({
    executablePath: path.resolve(
      fs.readFileSync("release/latest.txt", "utf8").trim(),
    ),
    args: ["--user-data-dir=" + path.join(dir, "profile")],
  });
  app.process().stderr.on("data", (d) => console.log(String(d).slice(0, 500)));
  const page = await app.firstWindow();
  page.on("pageerror", console.error);
  page.setDefaultTimeout(9000);
  return { app, page };
}
console.log(dir);
let { app, page } = await launch();
try {
  await page.getByText("Добавить проект", { exact: true }).waitFor();
  assert.equal(await page.title(), "Rewind");
  assert.equal(await page.locator("aside .brand").innerText(), "Rewind");
  await page.screenshot({ path: dir + "/home.png" });
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, project);
  const add = page
    .getByRole("button", { name: "Добавить проект", exact: true })
    .first();
  for (
    let i = 0;
    i < 30 && !(await add.evaluate((el) => el === document.activeElement));
    i++
  )
    await page.keyboard.press("Tab");
  assert.ok(await add.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Enter");
  await page.locator("pre").getByText("const x = 1").waitFor();
  fs.writeFileSync(path.join(project, "index.ts"), "const x = 2");
  await page.keyboard.press("Control+Shift+s");
  await page.getByPlaceholder("Название точки").pressSequentially("Версия 2");
  await page.keyboard.press("Enter");
  await page.locator(".added").getByText("const x = 2").waitFor();
  await page.screenshot({ path: dir + "/history.png" });
  await page.locator(".backHome").click();
  await page.locator("aside button").first().click();
  await page.getByTitle("Список", { exact: true }).click();
  await page.locator(".rows").waitFor();
  await page.locator(".search input").fill("missing");
  assert.equal(await page.locator(".card").count(), 0);
  await page.locator(".search input").fill("Пример");
  await page.locator(".star").click();
  await page.locator("aside button").last().click();
  await page.locator('select:has(option[value="300"])').selectOption("2");
  await page.locator("select").nth(1).selectOption("light");
  await page.locator("select").first().selectOption("en");
  await page.getByText("Language", { exact: false }).first().waitFor();
  const density = page.getByRole("group", { name: "Density", exact: true });
  const normal = density.getByRole("radio", { name: "Normal" });
  const roomy = density.getByRole("radio", { name: "Roomy" });
  await page.locator('.settingsPage select:has(option[value="75"])').focus();
  await page.keyboard.press("Tab");
  assert.ok(await normal.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("ArrowRight");
  assert.ok(await roomy.isChecked());
  assert.equal(
    await page.locator("html").getAttribute("data-density"),
    "roomy",
  );
  await page.keyboard.press("Tab");
  assert.ok(
    await page
      .locator(".settingsPage select")
      .filter({ has: page.getByRole("option", { name: "12", exact: true }) })
      .evaluate((el) => el === document.activeElement),
  );
  await page.keyboard.press("Shift+Tab");
  assert.ok(await roomy.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("ArrowLeft");
  assert.ok(await normal.isChecked());
  await page.screenshot({ path: dir + "/density-en-light.png" });
  await page.getByRole("button", { name: "About", exact: true }).press("Enter");
  await page
    .getByText("Rewind 1.0.0 · Radmir Akhtyamov", { exact: true })
    .waitFor();
  await page.screenshot({ path: dir + "/about-rewind.png" });
  await app.close();
  ({ app, page } = await launch());
  await page.locator("article").waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await page.getByText("Favorites", { exact: false }).click();
  await page.locator(".card").click();
  await page.locator(".track").getByText("Версия 2").waitFor();
  fs.writeFileSync(path.join(project, "index.ts"), "const x = 3");
  await page.locator(".added").getByText("const x = 3").waitFor();
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, dir);
  await page.locator(".restoreMenu").click();
  await page.getByText("Version to new folder").click();
  await page.getByText("Copy saved", { exact: false }).waitFor();
  assert.equal(
    fs.readFileSync(
      path.join(
        dir,
        fs.readdirSync(dir).find((n) => n.startsWith("Rewind-")),
        "index.ts",
      ),
      "utf8",
    ),
    "const x = 3",
  );
  await page.getByTitle("Bookmark", { exact: true }).click();
  await page.locator(".track .selected svg").waitFor();
  await page.locator(".track button").first().click();
  await page.locator("pre").getByText("const x = 1").waitFor();
  await page.getByRole("button", { name: "Play", exact: true }).press("Space");
  await page.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await page.locator(".added").getByText("const x = 3").waitFor();
  await page.getByTitle("Pause tracking", { exact: true }).click();
  await page.getByText("Resume tracking", { exact: true }).waitFor();
  if (!(await page.locator(".notes").evaluate((el) => el.open)))
    await page.locator(".notes summary").click();
  await page.getByText("Note", { exact: true }).click();
  await page.locator("dialog textarea").fill("Стабильная версия");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByTitle("Стабильная версия").first().waitFor();
  await page.getByText("File history", { exact: true }).click();
  const events = page.locator(".events button");
  await events.nth(2).waitFor();
  assert.equal(await events.count(), 3);
  await page.screenshot({ path: dir + "/events.png" });
  await events.first().click();
  await page.locator(".backHome").click();
  await page.getByText("Storage", { exact: true }).click();
  await page.getByText("Verify integrity").click();
  await page.getByText(/Integrity verified/).waitFor();
  await page.locator(".maintenance select").last().selectOption("0");
  await page.getByText("Preview cleanup").click();
  await page.locator("dialog .ids").waitFor();
  assert.match(await page.locator("dialog .ids").innerText(), /^#1 · /);
  await page.screenshot({ path: dir + "/cleanup.png" });
  await page.getByText("Cancel", { exact: true }).click();
  await page.getByText("Preview cleanup").click();
  await page.getByText("Delete snapshots", { exact: true }).click();
  await page.getByText(/Snapshots deleted/).waitFor();
  await page.locator("aside button").first().click();
  await page.locator(".card").click();
  await page.locator(".track .selected").waitFor();
  assert.equal(await page.locator(".track button").count(), 2);
  if (!(await page.locator(".notes").evaluate((el) => el.open)))
    await page.locator(".notes summary").click();
  await page.getByText("Note", { exact: true }).click();
  assert.equal(
    await page.locator("dialog textarea").inputValue(),
    "Стабильная версия",
  );
  await page.keyboard.press("Escape");
  const rail = page.getByRole("slider", { name: "Timeline", exact: true });
  await rail.press("Home");
  assert.match(await rail.getAttribute("aria-valuetext"), /^Snapshot #2 ·/);
  await page.locator(".restoreMenu").press("Enter");
  const source = page.getByLabel("Restore source");
  assert.equal(await source.inputValue(), "2");
  await page.locator(".restoreAction").press("Enter");
  await page
    .getByRole("button", { name: "Restore file", exact: true })
    .press("Space");
  await page.locator("dialog").waitFor({ state: "detached" });
  assert.equal(
    fs.readFileSync(path.join(project, "index.ts"), "utf8"),
    "const x = 2",
  );
  await page.getByText("Undo restore", { exact: true }).waitFor();
  await page.keyboard.press("Control+z");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Undo restore", exact: true })
    .press("Enter");
  await page.locator("dialog").waitFor({ state: "detached" });
  assert.equal(
    fs.readFileSync(path.join(project, "index.ts"), "utf8"),
    "const x = 3",
  );
  console.log("UI PASS");
} finally {
  await page.screenshot({ path: dir + "/last.png" }).catch(() => {});
  await app.close();
}
