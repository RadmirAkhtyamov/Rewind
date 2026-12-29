import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const root = fs.mkdtempSync(path.resolve(".test-redesign-"));
console.log(root);
const executablePath = process.env.DEV
  ? path.resolve("node_modules/electron/dist/electron.exe")
  : path.resolve(fs.readFileSync("release/latest.txt", "utf8").trim());
const profile = path.join(root, "profile");
const errors = [];
async function launch(demo = false) {
  const app = await _electron.launch({
    executablePath,
    args: [
      ...(process.env.DEV ? [process.cwd()] : []),
      "--user-data-dir=" + profile,
      ...(demo ? ["--rewind-demo"] : []),
    ],
  });
  app.process().stderr.on("data", (d) => {
    if (String(d).includes("Demo")) console.log(String(d).slice(0, 320));
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(14000);
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.locator("main header").waitFor();
  return { app, page };
}
let { app, page } = await launch(true);
const find = (selector) => page.locator(selector);
const click = (s) => page.getByText(s, { exact: true }).first().click();
async function snap(name) {
  await page.mouse.move(2, 2);
  await page.waitForTimeout(360);
  await page.screenshot({ path: path.join(root, name + ".png") });
}
async function resize(w, h) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [w, h],
  );
  await page.waitForTimeout(200);
}
const press = (k) => page.keyboard.press(k);
try {
  await find(".thumb img").first().waitFor();
  await resize(1660, 940);
  async function theme(value) {
    if (await find(".backHome").count()) await find(".backHome").click();
    await find("aside button").last().click();
    await find("select").nth(1).selectOption(value);
    await page.waitForFunction(
      (value) => document.documentElement.dataset.ark === value,
      value,
    );
    await find("aside button").first().click();
    await find(".card").first().click();
    await find(".film .track .selected img").waitFor();
    await page.waitForTimeout(1300);
  }
  await theme("dark");
  await snap("04");
  await theme("light");
  await snap("03");
  await resize(1366, 768);
  await find(".film .track .selected img").waitFor();
  await snap("06");
  const grip = find(".leftDock .grip");
  const initial = await find(".leftDock").evaluate((el) => el.clientWidth);
  const rect = await grip.boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + 50);
  await page.mouse.down();
  const resizeStart = Date.now();
  await page.mouse.move(rect.x + 55, rect.y + 50, { steps: 24 });
  await page.mouse.up();
  const adjusted = await find(".leftDock").evaluate((el) => el.clientWidth);
  console.log("Resize", initial, adjusted, Date.now() - resizeStart);
  assert.ok(adjusted > initial + 25);
  await grip.press("Home");
  await page.waitForFunction(
    (w) => document.querySelector(".leftDock").clientWidth === w,
    initial,
  );
  await page.getByTitle("По времени / по порядку").click();
  await find(".ruler").click({ position: { x: 12, y: 26 } });
  await page.waitForFunction(() =>
    document.querySelector(".needle b").textContent.endsWith("#1"),
  );
  await page.getByTitle("По времени / по порядку").click();
  await find(".track button").last().click();
  await page.waitForFunction(() =>
    document.querySelector(".needle b").textContent.endsWith("#6"),
  );
  await page.waitForTimeout(300);

  await press("Control+Shift+f");
  await snap("15");
  await press("Escape");
  await resize(900, 600);
  await snap("16");
  await resize(1366, 768);
  const el = find('.treeView button[title="index.html"]');
  await el.click();
  await find(".sourceView").waitFor();
  await el.click({ button: "right" });
  await snap("05");
  await click("История файла");
  await find(".events button").first().waitFor();
  await snap("07");
  await press("Escape");
  await press("Alt+1");
  await find(".added").first().waitFor();
  await press("F7");
  await snap("08");
  await find(".visualOpen").click();
  await find(".modes button").last().click();
  await find('[data-mode="slider"]').click();
  await snap("09");
  await press("Control+k");
  await find(".commands input").waitFor();
  await snap("13");
  await press("Escape");
  await find("dialog").waitFor({ state: "detached" });
  await press("Control+p");
  await find(".commands input").waitFor();
  await page.keyboard.type("maincss");
  await find(".commands button").first().waitFor();
  await press("Enter");
  await find(".sourceView").waitFor();
  assert.match(await find(".sourceMeta").innerText(), /main.css/);
  await find(".restoreMenu").click();
  assert.match(await find(".restoreAction").innerText(), /main.css/);
  await press("Escape");
  await press("Control+w");
  await press("Control+Shift+t");
  await find(".sourceView").waitFor();
  await press("Control+b");
  assert.equal(await find(".leftDock").count(), 0);
  await press("Control+b");
  await press("Control+Alt+b");
  assert.equal(await find(".rightDock").count(), 0);
  await press("Control+Alt+b");
  await press("Control+j");
  assert.equal(await find(".bottomDock").isVisible(), false);
  await press("Control+j");
  await press("Control+Shift+s");
  await find(".saveShot input").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.name), "name");
  await press("Escape");
  await find(".backHome").click();
  await find("aside button").last().click();
  await snap("14");
  await find(".settingsPage nav input").fill("масштаб");
  await find(".prefs select").nth(1).selectOption("110");
  await press("Control+0");
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem("ark.ui")).zoom === 100,
  );
  await find(".settingsPage nav input").fill("");

  await find("nav button").filter({ hasText: "Рабочая область" }).click();
  await find("[role=switch]").first().click();
  await page.waitForTimeout(250);
  await app.close();
  ({ app, page } = await launch(true));
  await find(".sourceView").waitFor();
  assert.deepEqual(errors, []);
  console.log("REDESIGN PASS");
} catch (e) {
  console.log(errors);
  await snap("last").catch(() => {});
  throw e;
} finally {
  await app.close();
}
