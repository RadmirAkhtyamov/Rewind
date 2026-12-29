import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fixture, instructions } from "./aiFixture.ts";
const { root, e } = fixture();
console.log(root);
e.run({ op: "settings", value: { ...e.settings(), theme: "light" } });
e.db.close();
const executablePath = process.env.DEV
  ? path.resolve("node_modules/electron/dist/electron.exe")
  : path.resolve(fs.readFileSync("release/latest.txt", "utf8").trim());
const launch = () =>
  _electron.launch({
    executablePath,
    args: [
      ...(process.env.DEV ? [process.cwd()] : []),
      "--user-data-dir=" + path.join(root, "profile"),
    ],
  });
let app = await launch(),
  page = await app.firstWindow();
const $ = (s) => page.locator(s),
  click = (s) => $(s).first().click(),
  press = (k) => page.keyboard.press(k);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.setDefaultTimeout(13000);
async function resize(w, h) {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [w, h],
  );
  await page.waitForTimeout(300);
}
async function snap(name) {
  await page.mouse.move(2, 2);
  await page.waitForTimeout(420);
  await page.screenshot({ path: path.join(root, name + ".png") });
  console.log(
    name,
    await page.evaluate(() => [
      innerWidth,
      innerHeight,
      ...Array.from(
        document.querySelectorAll(
          ".aiBody,.aiTop,.aiForm,.aiModes,.commands,header,.builderDock,.aiMain",
        ),
      )
        .filter((x) => x.scrollWidth > x.clientWidth + 3)
        .map((x) => x.className),
    ]),
  );
}
async function select() {
  await click(".card");
  await press("Alt+6");
  await $('.aiTree button[title$="Sidebar.tsx"]').first().click();
  await $(".aiRibbon button").nth(2).waitFor();
  await click('.aiModes [data-tab="3"]');
}
async function theme(lang, theme) {
  await page.evaluate(
    async ({ lang, theme }) => {
      const s = (await window.ark.run({ op: "list" })).settings;
      await window.ark.run({ op: "settings", value: { ...s, lang, theme } });
    },
    { lang, theme },
  );
  await page.waitForFunction(
    (theme) => document.documentElement.dataset.ark === theme,
    theme,
  );
}
try {
  await resize(1366, 768);
  await select();
  await $('select[aria-label="B"]').selectOption("3");
  await $(".aiRibbon button").nth(2).waitFor();
  await snap("01");
  await theme("en", "dark");
  await snap("02");
  await press("Control+k");
  await $(".commands input").waitFor();
  await press("ArrowDown");
  await press("ArrowUp");
  await snap("palette-dark");
  assert.equal(
    await $(".commands").evaluate((x) => x.scrollWidth <= x.clientWidth),
    true,
  );
  await press("Escape");
  await theme("ru", "light");
  await click('[data-tab="0"]');
  await snap("03");
  await page.getByText("Файлы", { exact: true }).first().click();
  await $(".aiTree [aria-expanded]").first().click();
  await page.getByText("Компоненты", { exact: true }).first().click();
  await click(".aiModes [data-tab='3']");
  await click(".aiModes button:last-child");
  await page.waitForFunction(() => !!document.fullscreenElement);
  await press("Escape");
  await page.waitForFunction(() => !document.fullscreenElement);

  await click('[data-tab="1"]');
  await snap("04");
  await resize(1920, 1080);
  await click('[data-tab="3"]');
  await snap("05");
  await click('[data-tab="4"]');
  await snap("06");
  await click('[data-tab="2"]');
  await $(".builderDock textarea").fill(instructions);
  await snap("07");
  await click(".aiLibrary");
  await snap("08");
  await press("Escape");
  await click(".makePrompt");
  await $(".aiPreview").waitFor();
  await click('[data-tab="6"]');
  await snap("09");
  await click('[data-tab="5"]');
  await snap("10");
  await click(".aiPrivacy");
  await snap("11");
  await press("Escape");
  for (const ext of ["md", "txt", "json"]) {
    await $(".aiPreview select").selectOption(ext);
    const file = path.join(root, "sidebar-context." + ext);
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ filePath: file, canceled: false });
    }, file);
    await click(".aiExport");
    await page.waitForFunction(
      () =>
        document.querySelector(".aiPreview [role=status]")?.textContent ===
        "Готово",
    );
    const out = fs.readFileSync(file, "utf8");
    assert.ok(
      out.includes(instructions) &&
        out.includes("readAll") &&
        out.includes("Sidebar.module.scss") &&
        out.includes("Navigation.tsx") &&
        !out.includes("Billing.tsx") &&
        !out.includes("privateExample"),
    );
    if (ext === "json") assert.equal(JSON.parse(out).sections.length, 13);
  }
  await snap("12");
  await resize(900, 600);
  await click('[data-tab="3"]');
  await snap("compact");
  await resize(1366, 768);
  await click(".aiTop button:last-child");
  await click("dialog .primary");
  await press("Escape");
  await click(".aiPrivacy");
  await $("dialog textarea").fill("private/**");
  await click("dialog .primary");
  await $(".aiRibbon button").first().waitFor();
  const cancel = await page.evaluate(async () => {
    const task = window.ark
      .ai({ op: "index", ref: { id: 1, shot: 0 }, force: true, priority: "" })
      .then(
        () => "ok",
        (e) => String(e),
      );
    await window.ark.cancelAI();
    return task;
  });
  assert.match(cancel, /CANCEL/);
  console.log("CANCEL PASS");
  assert.deepEqual(errors, []);
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await resize(1366, 768);
  await select();
  await click(".aiPrivacy");
  assert.equal(await $("dialog textarea").inputValue(), "private/**");
  await press("Escape");
  await click(".aiTop button:last-child");
  await click("dialog .aiRow button");
  await page.waitForFunction(
    (v) => document.querySelector(".builderDock textarea")?.value === v,
    instructions,
  );
  console.log("AI UI PASS");
} catch (e) {
  console.log(errors);
  await snap("last").catch(() => {});
  console.log((await $("body").innerText()).slice(-900));
  throw e;
} finally {
  await app.close();
}
