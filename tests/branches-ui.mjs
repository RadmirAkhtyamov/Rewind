import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { fixture } from "./gitFixture.ts";
import { design } from "./design.mjs";
import { Engine } from "../src/main/engine.ts";
import { defaults } from "../src/visual.ts";

const f = fixture();
const { dir, root } = f;
console.log(dir);
const hashes = f.seed();
const profile = path.join(dir, "profile");
const e = new Engine(path.join(profile, "vault"));
const id = e.run({ op: "add", path: root });
const file = (dir) => path.join(dir, "layout.ts");
const html = (dir) => path.join(dir, "index.html");
f.write("index.html", design(3));
e.capture(id, "Первый экран");
f.write("layout.ts", f.line(5));
f.write("index.html", design(8));
e.capture(id, "Настройка сетки");
f.write("layout.ts", f.line(7));
f.write("palette.ts", "export const hue = 204");
f.run("add", "palette.ts");
e.capture(id, "Цветовая схема");
const v = e.run({
  op: "createVariant",
  source: { id, kind: "disk" },
  meta: {
    name: "Север",
    color: "#46a3fb",
    description: "Компактная сетка для ноутбуков",
  },
  parent: dir,
  worktree: false,
});
const copy = e.run({ op: "family", id }).items.find((s) => s.id === v).path;
const initial = f.line(7);
const changed = initial
  .replace("night", "arctic")
  .replace("columns * 24", "columns * 36");
fs.writeFileSync(file(copy), changed);
fs.writeFileSync(html(copy), design(19));
e.capture(v, "Новая палитра");
for (const key of [id, v]) e.run({ op: "active", id: key });
e.db.close();
const font = fs.readFileSync(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
);
const server = http.createServer((req, res) => {
  if (req.url === "/inter.woff2") {
    res.setHeader("Content-Type", "font/woff2");
    return res.end(font);
  }
  if (req.url === "/mark.svg") {
    res.setHeader("Content-Type", "image/svg+xml");
    return res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="13" fill="#16292a"/></svg>',
    );
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(fs.readFileSync(html(req.url === "/north" ? copy : root)));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const app = await _electron.launch({
  executablePath: process.env.DEV_CAPTURE
    ? path.resolve("node_modules/electron/dist/electron.exe")
    : path.resolve(fs.readFileSync("release/latest.txt", "utf8").trim()),
  args: [
    ...(process.env.DEV_CAPTURE ? ["."] : []),
    "--user-data-dir=" + profile,
  ],
});
const page = await app.firstWindow();
const errors = [];
page.on("pageerror", (err) => {
  errors.push(String(err));
  console.log(err);
});
page.setDefaultTimeout(10000);
const click = (s) => page.getByText(s, { exact: true }).click();
const snap = async (n) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(dir, n + ".png") });
};
const run = (r) => page.evaluate((q) => window.ark.run(q), r);
const resize = async (w, h) => {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [w, h],
  );
  await page.waitForTimeout(200);
};
try {
  await resize(1366, 768);
  for (const key of [id, v]) {
    const config = {
      ...defaults,
      delay: 0,
      origin: "http://127.0.0.1:" + server.address().port,
      routes: [key === id ? "/" : "/north"],
    };
    await run({ op: "configure", id: key, config });
    await run({ op: "shoot", id: key });
    let data;
    for (let n = 0; n < 100; n++) {
      data = await run({ op: "visual", id: key });
      if (data.status !== "queued") break;
      await page.waitForTimeout(120);
    }
    console.log("Frame", key, data.status, data.frames.length);
    assert.equal(data.frames.length, 1);
  }
  f.write("layout.ts", initial.replace("night", "slate"));
  f.write("spacing.ts", "export const small = 4");
  await page.locator(".card").filter({ hasText: "Орбита" }).click();
  await page.keyboard.press("Alt+2");
  await page.locator(".eventStrip .commit").first().waitFor();
  await page.evaluate(() => {
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      if (this.parentElement?.matches(".eventStrip")) {
        window.gitScrollBehavior = options?.behavior;
      }
      return scroll.call(this, options);
    };
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator(".eventStrip .commit").first().press("Enter");
  await page.waitForFunction(() => window.gitScrollBehavior === "instant");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForFunction(() => window.gitScrollBehavior === "smooth");
  await page.evaluate(() => (document.documentElement.dataset.motion = "off"));
  await page.waitForFunction(() => window.gitScrollBehavior === "instant");
  await page.evaluate(() => (document.documentElement.dataset.motion = "on"));
  await page
    .locator(".branchSide")
    .getByText("design", { exact: true })
    .click();
  await page.locator(".pane .added").first().waitFor();
  await snap("git");
  // Observe the arguments at the system boundary without changing the
  // user's clipboard or opening external apps during the test.
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      globalThis.testUrl = url;
    };
    shell.openPath = async (dir) => {
      globalThis.testFolder = dir;
      return "";
    };
  });
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (value) => {
      window.testHash = value;
    };
  });
  await page.locator(".hashCopy").click();
  assert.equal(await page.evaluate(() => window.testHash), hashes[4]);
  await click("GitHub");
  await run({ op: "list" });
  assert.equal(
    await app.evaluate(() => globalThis.testUrl),
    "https://github.com/example/orbit",
  );
  await page.locator(".eventStrip .commit.current").click({ button: "right" });
  await page.locator(".branchMenu").getByText("Выбрать базой").click();
  await page.locator(".eventStrip .shot").last().click();
  await page.locator('.refDiff .leaf button[title="layout.ts"]').click();
  await page.locator(".pane .added").first().waitFor();
  await snap("combined");
  await page.locator(".eventInfo").getByText("Кадр").click();
  await page.locator(".viewport img").waitFor();
  await snap("capture");
  await click("С текущим");
  await page.locator(".refDiff .leaf").first().waitFor();
  await page.keyboard.press("Control+f");
  await page.keyboard.type("design");
  assert.equal(await page.locator(".eventStrip .commit").count(), 1);
  await page.locator(".eventTools input").fill("");
  await page
    .locator(".branchSide")
    .getByText("design", { exact: true })
    .click();
  await page.locator(".createVariant").click();
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, dir);
  await page
    .getByLabel(/^(Имя варианта|Name)$/, { exact: true })
    .fill("Контур");
  await page.locator(".variantDialog textarea").fill("Из ветки design");
  await page.locator(".variantDialog input[type=checkbox]").check();
  await page.locator(".chooseFolder").click();
  await snap("create");
  await page.locator(".variantDialog .primary").click();
  await page.waitForFunction(
    () => document.querySelectorAll(".variantCard").length === 3,
  );
  await page.locator(".cover img").last().waitFor();
  await snap("manager");
  await page
    .locator(".variantCard")
    .filter({ hasText: "Север" })
    .getByTitle("Открыть папку", { exact: true })
    .click();
  await run({ op: "list" });
  assert.equal(await app.evaluate(() => globalThis.testFolder), copy);
  await page.getByTitle("Дерево происхождения").click();
  await snap("tree");
  await page.getByTitle("Дерево происхождения").click();
  const card = (name) =>
    page
      .locator(".variantCard")
      .filter({ has: page.locator("strong").filter({ hasText: name }) });
  await card("Север").locator(".compareVariant").click();
  await page.locator('.refDiff .leaf button[title="layout.ts"]').click();
  await page.locator(".pane .added").first().waitFor();
  await snap("compare");
  await click("Интерфейс");
  await page.locator(".meter strong").filter({ hasText: "%" }).waitFor();
  await snap("visual");
  await click("Pixel Diff");
  await page.locator(".viewport img").waitFor();
  await snap("mask");
  await page.getByText("Код", { exact: true }).last().click();
  await page.locator('.refDiff .leaf button[title="layout.ts"]').click();
  await page.locator(".transferAction").click();
  await page.locator(".restore .warning input").waitFor();
  assert.ok(await page.locator(".restore .primary").isDisabled());
  await page.locator(".restore .line input").first().check();
  await click("Проверить результат");
  await snap("conflict");
  await page.locator(".restore .warning input").check();
  const transfer = page.getByRole("button", { name: "Перенести фрагменты" });
  assert.match(
    await transfer.evaluate(
      (el) =>
        document.getElementById(el.getAttribute("aria-describedby"))
          ?.textContent,
    ),
    /Куда · B · Орбита · Файлов · 1/,
  );
  await transfer.press("Enter");
  await page.locator(".undoTransfer").waitFor();
  assert.equal(
    fs.readFileSync(file(root), "utf8"),
    initial.replace("night", "arctic"),
  );
  await page.locator(".undoTransfer").click();
  await page
    .getByRole("button", { name: "Отменить восстановление" })
    .press("Space");
  await page.locator(".restore").waitFor({ state: "detached" });
  assert.equal(
    fs.readFileSync(file(root), "utf8"),
    initial.replace("night", "slate"),
  );
  await page.keyboard.press("Escape");
  await card("Контур").locator(".variantMenu").click();
  await click("Свойства");
  await page
    .getByLabel(/^(Имя варианта|Name)$/, { exact: true })
    .fill("Контур 2");
  await snap("edit");
  await page.locator(".variantDialog .primary").click();
  await card("Контур 2").locator(".variantMenu").click();
  await snap("menu");
  await click("В архив");
  await page.locator(".cardControls").getByText("Из архива").waitFor();
  await snap("archive");
  await card("Контур").locator(".variantMenu").click();
  await click("Удалить…");
  assert.ok(await page.locator(".variantDialog .primary").isDisabled());
  await page.locator(".variantDialog input").fill("Контур 2");
  await snap("remove");
  await page.locator(".variantDialog .primary").click();
  await page.locator(".cardControls").getByText("Вернуть в архив").waitFor();
  await snap("bin");
  assert.equal(f.run("rev-parse", "HEAD").toString().trim(), hashes[3]);
  await page.locator(".backHome").click();
  await page.locator("aside button").last().click();
  await page.locator("select").nth(1).selectOption("light");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  await page.locator("select").first().selectOption("en");
  await page.getByText("Language", { exact: false }).first().waitFor();
  await page.locator("aside button").first().click();
  await page.locator(".card").filter({ hasText: "Орбита" }).click();
  await resize(900, 600);
  await page.keyboard.press("Alt+3");
  await page.locator(".cover img").first().waitFor();
  await snap("light");
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "light",
  );
  await page.keyboard.press("Alt+2");
  await page
    .locator(".branchSide")
    .getByText("design", { exact: true })
    .click();
  await page.locator(".pane .added").first().waitFor();
  await snap("narrow");
  assert.deepEqual(errors, []);
} finally {
  await snap("last").catch(() => {});
  await app.close();
  server.close();
  server.closeAllConnections();
}
const reopened = await _electron.launch({
  executablePath: process.env.DEV_CAPTURE
    ? path.resolve("node_modules/electron/dist/electron.exe")
    : path.resolve(fs.readFileSync("release/latest.txt", "utf8").trim()),
  args: [
    ...(process.env.DEV_CAPTURE ? ["."] : []),
    "--user-data-dir=" + profile,
  ],
});
try {
  const second = await reopened.firstWindow();
  second.setDefaultTimeout(10000);
  await second.locator(".card").filter({ hasText: "Орбита" }).click();
  await second.keyboard.press("Alt+3");
  await second.getByText("Bin", { exact: true }).click();
  await second
    .locator(".variantCard")
    .filter({ hasText: "Контур 2" })
    .waitFor();
  const family = await second.evaluate(
    (id) => window.ark.run({ op: "family", id }),
    id,
  );
  assert.equal(family.items.find((x) => x.name === "Контур 2").removed, 1);
  assert.equal(family.items.find((x) => x.id === v).cover.route, "/north");
  assert.equal(
    fs.readFileSync(file(root), "utf8"),
    initial.replace("night", "slate"),
  );
  await second.keyboard.press("Alt+4");
  await second.locator("#assemble:enabled").click();
  await second.locator(".source6 select").first().selectOption(String(v));
  await second.locator(".sourceClip").first().click();
  await second.getByText("Templates", { exact: true }).click();
  await second.locator(".preset6").nth(5).click();
  assert.equal(await second.locator(".strip6 button").count(), 2);
  await second.locator(".seek6").fill("0.6");
  await second.waitForTimeout(650);
  assert.equal(await second.locator(".studio .error").count(), 0);
  await second.screenshot({ path: path.join(dir, "variant-studio.png") });
  console.log("BRANCHES UI PASS");
} finally {
  await reopened.close();
}
