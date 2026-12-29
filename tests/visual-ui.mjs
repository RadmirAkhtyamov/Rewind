import { _electron } from "playwright";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import assert from "node:assert/strict";

const fixture = fs
  .readFileSync(".test-last-visual.log", "utf8")
  .replace(/^\uFEFF/, "")
  .split(/\r?\n/)[0]
  .trim();
assert.equal(path.dirname(fixture), process.cwd());
assert.match(path.basename(fixture), /^\.test-visual-\w+$/);
const dir = fs.mkdtempSync(path.resolve(".test-gallery-"));
console.log(dir);
const vault = path.join(dir, "profile", "vault");
fs.mkdirSync(vault, { recursive: true });
for (const file of ["history.sqlite", "visual.sqlite"]) {
  const source = new DatabaseSync(
    path.join(fixture, "profile", "vault", file),
    { readOnly: true },
  );
  await backup(source, path.join(vault, file));
  source.close();
}
const db = new DatabaseSync(path.join(vault, "history.sqlite"));
db.prepare("ATTACH DATABASE ? AS media").run(path.join(vault, "visual.sqlite"));
db.exec("UPDATE projects SET active=0");
const total = db.prepare("SELECT count(*) n FROM media.frames").get().n;
assert.ok(total >= 80);
const sample = db
  .prepare(
    "SELECT * FROM media.frames WHERE route='/' AND device='Laptop' ORDER BY id LIMIT 20",
  )
  .all();
if (process.env.LARGE) {
  db.exec("BEGIN");
  const insert = db.prepare(
    "INSERT INTO shots(project,time,label,changes,automatic) VALUES(1,?,'',0,1)",
  );
  const frame = db.prepare(
    "INSERT INTO media.frames(project,shot,route,device,hash,time,width,height,fav,full,scale,viewport) SELECT project,?,route,device,hash,?,width,height,0,full,scale,viewport FROM media.frames WHERE id=?",
  );
  for (let i = 0; i < 1000 - total; i++) {
    const now = Date.now() - i * 5000;
    const id = insert.run(now).lastInsertRowid;
    frame.run(id, now, sample[i % 20].id);
  }
  db.exec("COMMIT");
}
db.close();
const app = await _electron.launch({
  executablePath: process.env.DEV_CAPTURE
    ? path.resolve("node_modules/electron/dist/electron.exe")
    : path.resolve(
        process.env.AUDIT_BASELINE ||
          fs.readFileSync("release/latest.txt", "utf8").trim(),
      ),
  args: [
    ...(process.env.DEV_CAPTURE ? ["."] : []),
    "--user-data-dir=" + path.join(dir, "profile"),
  ],
});
const page = await app.firstWindow();
const errors = [];
page.on("pageerror", (err) => {
  errors.push(String(err));
  console.log(err);
});
page.on("console", (msg) => {
  if (msg.type() === "error") console.log(msg.text().slice(0, 200));
});
page.setDefaultTimeout(7500);
const click = (s) => page.getByText(s, { exact: true }).click();
const snap = async (name) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: dir + "/" + name + ".png" });
};
const resize = async (w, h) => {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [w, h],
  );
  await page.waitForTimeout(250);
};
const saveTo = async (file) =>
  app.evaluate(
    ({ dialog }, p) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
    },
    path.join(dir, file),
  );
try {
  await resize(1366, 768);
  await page.locator(".card").click();
  await page.locator(".track .selected").waitFor();
  const start = performance.now();
  await page.locator(".visualOpen").click();
  await page.locator(".film .track .thumb img").first().waitFor();
  console.log(
    "First timeline thumbnail ms",
    Math.round(performance.now() - start),
  );
  const open = performance.now();
  await page.getByTitle("Галерея", { exact: true }).click();
  await page.locator(".photo img").first().waitFor();
  const shown = await page.locator(".photo img").count();
  const count = await page.locator(".photo").count();
  console.log(
    "Gallery",
    count,
    "first thumbnail ms",
    Math.round(performance.now() - open),
    "loaded",
    shown,
  );
  assert.ok(shown < count);
  await snap("gallery");
  await page.locator(".photo").first().focus();
  await page.keyboard.press("ArrowRight");
  assert.ok(
    await page
      .locator(".photo")
      .nth(1)
      .evaluate((el) => el === document.activeElement),
  );
  if (process.env.LARGE) {
    assert.equal(count, 1000);
    const now = performance.now();
    await page.locator(".photo").last().scrollIntoViewIfNeeded();
    await page.locator(".photo img").last().waitFor();
    await page.locator(".photo").last().locator("img").waitFor();
    console.log(
      "Last thumbnail ms",
      Math.round(performance.now() - now),
      "loaded",
      await page.locator(".photo img").count(),
    );
    await snap("large");
  } else {
    await page.getByTitle("Настройки захвата").click();
    await snap("settings");
    await page.keyboard.press("Escape");
    await page.locator(".heart").first().click();
    await page.getByTitle("Избранные кадры").click();
    await page.waitForFunction(
      () => document.querySelectorAll(".photo").length === 1,
    );
    await page.getByTitle("Избранные кадры").click();
    await page.getByLabel(/^(Маршрут|Route)$/).selectOption("/");
    await page
      .getByLabel(/^(Разрешение|Resolution)$/)
      .selectOption({ label: "Laptop · 1366×768 @1×" });
    assert.equal(await page.locator(".photo").count(), 20);
    await snap("filtered");
    await saveTo("original.png");
    await page.locator(".photo").first().click({ button: "right" });
    await click("Экспорт оригинала");
    await page.waitForTimeout(250);
    assert.equal(
      createHash("sha256")
        .update(fs.readFileSync(path.join(dir, "original.png")))
        .digest("hex"),
      sample[19].hash,
    );
    await page.locator(".choose").nth(7).click();
    await page.locator(".choose").first().click();
    await page.locator(".galTools .primary").click();
    await page.waitForFunction(() =>
      document.querySelector(".meter strong")?.textContent.endsWith("%"),
    );
    console.log("Pixel delta", await page.locator(".meter strong").innerText());
    assert.ok(parseFloat(await page.locator(".meter strong").innerText()) > 0);
    for (const mode of ["slider", "split", "overlay", "blink", "pixels"]) {
      await page.locator('[data-mode="' + mode + '"]').click();
      if (mode === "slider") {
        const scope = page.getByRole("group", { name: "Просмотр кадра" });
        const zoom = page.getByRole("button", {
          name: "Увеличить",
          exact: true,
        });
        const divider = page.locator(".meter input").first();
        const tolerance = page.getByRole("slider", {
          name: "Допуск",
          exact: true,
        });
        const transform = () =>
          scope
            .locator("img")
            .first()
            .evaluate((el) => {
              const matrix = new DOMMatrix(getComputedStyle(el).transform);
              return [matrix.e, matrix.f, matrix.a];
            });
        await zoom.press("Enter");
        assert.deepEqual(await transform(), [0, 0, 1.25]);
        assert.match(
          await scope
            .getByRole("img", { name: /Кадр точки #\d+ · A/ })
            .getAttribute("alt"),
          / · A$/,
        );
        assert.equal(
          await scope.getByRole("img", { name: /Кадр точки #\d+ · B/ }).count(),
          1,
        );
        await scope.press("ArrowRight");
        await scope.press("Shift+ArrowUp");
        assert.deepEqual(await transform(), [24, -96, 1.25]);
        assert.ok(
          await scope.evaluate((el) => {
            const ring = getComputedStyle(el, "::after");
            return (
              el.matches(":focus-visible") &&
              ring.borderTopStyle === "solid" &&
              parseFloat(ring.borderTopWidth) >= 1.5
            );
          }),
        );
        await snap("keyboard-pan");
        await page
          .getByRole("button", { name: "Сдвинуть кадр влево" })
          .press("Space");
        const ratio = Number(await divider.inputValue());
        await divider.press("ArrowRight");
        assert.equal(Number(await divider.inputValue()), ratio + 1);
        await divider.press("ArrowLeft");
        const threshold = Number(await tolerance.inputValue());
        await tolerance.press("ArrowRight");
        assert.equal(Number(await tolerance.inputValue()), threshold + 1);
        await tolerance.press("ArrowLeft");
        assert.deepEqual(await transform(), [0, -96, 1.25]);
        await page.getByTitle("По размеру окна").press("Enter");
        const box = await page.locator(".divider").boundingBox();
        await page.mouse.move(box.x + 10, box.y + 40);
        await page.mouse.down();
        await page.mouse.move(box.x - 110, box.y + 40, { steps: 5 });
        await page.mouse.up();
        assert.ok(
          Number(await page.locator(".meter input").first().inputValue()) < 50,
        );
      }
      if (mode === "split") {
        await page.getByTitle("Увеличить", { exact: true }).click();
        const viewport = await page.locator(".viewport").boundingBox();
        await page.mouse.move(viewport.x + 50, viewport.y + 50);
        await page.mouse.down();
        await page.mouse.move(viewport.x + 85, viewport.y + 70, { steps: 4 });
        await page.mouse.up();
        const transforms = await page
          .locator(".half img")
          .evaluateAll((images) => images.map((img) => img.style.transform));
        assert.equal(transforms.length, 2);
        assert.equal(transforms[0], transforms[1]);
        assert.ok(
          transforms[0].includes("1.25") && transforms[0].includes("35px"),
        );
        await page.getByTitle("По размеру окна").click();
      }
      if (mode === "overlay") {
        await page.locator(".meter input").first().fill("68");
      }
      if (mode === "blink") {
        const alpha = await page
          .locator(".above")
          .evaluate((el) => el.style.opacity);
        await page.waitForFunction(
          (a) => document.querySelector(".above").style.opacity !== a,
          alpha,
        );
        await page.emulateMedia({ reducedMotion: "reduce" });
        const start = page.getByRole("button", {
          name: "Запустить чередование",
        });
        const pause = page.getByRole("button", {
          name: "Приостановить чередование",
        });
        const opacity = () =>
          page.locator(".above").evaluate((el) => el.style.opacity);
        await start.waitFor();
        assert.equal(await opacity(), "0");
        await page.getByRole("button", { name: "Показать B" }).press("Enter");
        await page.waitForTimeout(720);
        assert.equal(await opacity(), "1");
        await page.getByRole("button", { name: "Показать A" }).press("Space");
        assert.equal(await opacity(), "0");
        await start.press("Space");
        await page.waitForFunction(
          () => document.querySelector(".above").style.opacity === "1",
        );
        await pause.press("Enter");
        const paused = await opacity();
        await page.waitForTimeout(720);
        assert.equal(await opacity(), paused);
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await pause.waitFor();
        await page.evaluate(
          () => (document.documentElement.dataset.motion = "off"),
        );
        await start.waitFor();
        assert.equal(await opacity(), "0");
        await page.evaluate(
          () => (document.documentElement.dataset.motion = "on"),
        );
      }
      await snap(mode);
    }
    await saveTo("diff.png");
    await page.getByTitle("Экспорт PNG").click();
    await page.waitForTimeout(500);
    assert.ok(fs.statSync(path.join(dir, "diff.png")).size > 1000);
    await page.getByLabel(/^(Допуск|Tolerance)$/).fill("255");
    await page.waitForFunction(
      () => document.querySelector(".meter strong")?.textContent === "0.000%",
    );
    await page.locator(".visualOpen").click();
    await page.getByTitle("Изменённые файлы").click();
    await snap("timeline");
    const slider = page.getByLabel("Шкала времени", { exact: true });
    await slider.press("ArrowLeft");
    await page
      .locator(".profileBar code")
      .filter({ hasText: "#" + sample[18].shot + " " })
      .waitFor({ state: "attached" });
    await page.locator(".film .track .selected").hover();
    await page.locator(".tip img").waitFor();
    await snap("hover");
    await page.mouse.move(20, 25);
    await slider.press("ArrowRight");
    await page
      .locator(".profileBar code")
      .filter({ hasText: "#" + sample[19].shot + " " })
      .waitFor({ state: "attached" });
    await page.getByTitle("Диапазон", { exact: true }).click();
    await page
      .locator(".rangeBar select")
      .first()
      .selectOption(String(sample[1].shot));
    await page
      .locator(".rangeBar select")
      .last()
      .selectOption(String(sample[6].shot));
    await click("Повтор");
    await page.getByLabel("Скорость").selectOption("4");
    await page
      .getByRole("button", { name: "Воспроизвести", exact: true })
      .press("Enter");
    await page.waitForTimeout(950);
    await snap("play");
    const shot = await page.locator(".profileBar code").innerText();
    assert.ok(Number(shot.split(" ")[0].slice(1)) <= sample[6].shot);
    await page
      .getByRole("button", { name: "Пауза", exact: true })
      .press("Space");
    await page.getByTitle("На весь экран · F").click();
    await page.waitForFunction(() => !!document.fullscreenElement);
    await snap("fullscreen");
    await page.evaluate(() => document.exitFullscreen());
    await page.getByTitle("Галерея", { exact: true }).click();
    await page.locator(".choose").first().click();
    await page.locator(".choose").nth(2).click();
    await page.locator(".galTools .primary").click();
    await page.locator(".meter .minus").waitFor();
    assert.equal(await page.locator(".meter strong").count(), 0);
    await snap("mismatch");
    await page.getByTitle("Галерея", { exact: true }).click();
    await page.getByLabel(/^(Маршрут|Route)$/).selectOption("/");
    await page
      .getByLabel(/^(Разрешение|Resolution)$/)
      .selectOption({ label: "Laptop · 1366×768 @1×" });
    assert.ok(sample[15].shot - sample[14].shot > 1);
    await page.locator(".photo").nth(4).click();
    await page.locator(".modes button").last().click();
    await page
      .locator(".meter code")
      .filter({ hasText: "A #" + sample[14].shot + " " })
      .waitFor();
    await snap("gap");
    await page.getByTitle("Сравнить код", { exact: true }).click();
    assert.ok(
      (await page.locator(".track .selected code").innerText()).startsWith(
        "#" + sample[15].shot + " ",
      ),
    );
    console.log("Gap comparison", sample[14].shot, sample[15].shot);
    assert.equal(
      await page.getByLabel("Сравнить с", { exact: true }).inputValue(),
      String(sample[14].shot),
    );
    await page.locator(".backHome").click();
    await page.locator("aside button").last().click();
    await page.locator("select").nth(1).selectOption("light");
    await page.locator("select").first().selectOption("en");
    await page.getByText("Language", { exact: false }).first().waitFor();
    await page.locator("aside button").first().click();
    await page.locator(".card").click();
    await page.locator(".visualOpen").click();
    await resize(1000, 700);
    await page.getByTitle("Gallery", { exact: true }).click();
    await page.locator(".photo").first().click();
    await page.locator(".viewport img").first().waitFor();
    await snap("light");
    await resize(900, 600);
    const profileFits = await page
      .getByLabel(/^(Профиль|Profile)$/, { exact: true })
      .evaluate((el) => {
        const style = getComputedStyle(el);
        const canvas = document.createElement("canvas").getContext("2d");
        canvas.font = style.font;
        return (
          el.clientWidth >=
          canvas.measureText(el.value).width +
            parseFloat(style.paddingLeft) +
            parseFloat(style.paddingRight) +
            17
        );
      });
    await snap("narrow");
    console.log(
      "Profile dimensions",
      await page
        .locator(".profileBar select")
        .nth(1)
        .evaluate((el) => {
          const style = getComputedStyle(el),
            canvas = document.createElement("canvas").getContext("2d");
          canvas.font = style.font;
          return [
            el.clientWidth,
            canvas.measureText(el.value).width,
            style.paddingLeft,
            style.paddingRight,
          ];
        }),
    );
    assert.ok(profileFits, "profile should fit with scale and select arrow");
    await resize(1000, 700);
    await page.getByTitle("Capture settings").click();
    await snap("lightSettings");
    await page.keyboard.press("Escape");
    await page.getByTitle("Compare code", { exact: true }).click();
    await page.locator(".backHome").click();
    const empty = path.join(dir, "Empty");
    fs.mkdirSync(empty);
    fs.writeFileSync(path.join(empty, "index.html"), "<title>Page</title>");
    await page.evaluate(
      (folder) => window.ark.run({ op: "add", path: folder }),
      empty,
    );
    await page.locator("aside button").first().click();
    await page.locator(".card").filter({ hasText: "Empty" }).click();
    await page.locator(".visualOpen").click();
    await page.locator(".visualEmpty").waitFor();
    await snap("empty");
    await click("Configure capture");
    await page.getByLabel("URL").fill("http://127.0.0.1:1");
    await page.locator("dialog .primary").click();
    await page.locator(".vnav button[title=Capture]").click();
    await page.getByText("Server unavailable", { exact: true }).waitFor();
  }
  assert.deepEqual(errors, []);
  console.log("VISUAL UI PASS");
} finally {
  await snap("last").catch(() => {});
  await app.close();
}
