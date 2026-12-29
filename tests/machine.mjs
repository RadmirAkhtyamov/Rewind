import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { Engine } from "../src/main/engine.ts";
const dir = fs.mkdtempSync(path.resolve(".test-machine-"));
console.log(dir);
const root = path.join(dir, "Пример");
const profile = path.join(dir, "profile");
fs.mkdirSync(path.join(root, "src"), { recursive: true });
const e = new Engine(path.join(profile, "vault"));
const id = e.run({ op: "add", path: root });
const file = path.join(root, "src", "counter.ts");
const other = path.join(root, "src", "state.ts");
function code(n, m) {
  return [
    "export const version = " + n + ";",
    'const theme = "graphite";',
    "export function counter() {",
    "  return " + m + ";",
    "}",
    ...Array.from({ length: 80 }, (_, i) => "// line " + i),
  ].join("\n");
}
for (let n = 1; n <= 12; n++) {
  if (n === 1)
    fs.writeFileSync(
      path.join(root, "z-removed.ts"),
      "export const removed = true",
    );
  if (n === 12) {
    fs.unlinkSync(path.join(root, "z-removed.ts"));
    fs.writeFileSync(
      path.join(root, "z-added.ts"),
      "export const added = true",
    );
  }
  fs.writeFileSync(file, code(n, n));
  fs.writeFileSync(other, "export const n = " + n);
  e.capture(id, "Состояние " + n);
}
e.run({ op: "active", id });
e.db.close();
const app = await _electron.launch({
  executablePath: path.resolve(
    fs.readFileSync("release/latest.txt", "utf8").trim(),
  ),
  args: ["--user-data-dir=" + profile],
});
const page = await app.firstWindow();
const errors = [];
page.on("pageerror", (err) => errors.push(String(err)));
page.setDefaultTimeout(6500);
const click = (s) => page.getByText(s, { exact: true }).click();
const resize = async (w, h) => {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [w, h],
  );
  await page.waitForTimeout(300);
};
const snap = (name) => page.screenshot({ path: dir + "/" + name + ".png" });
async function checkContrast(row, marker, sign) {
  await row.click();
  assert.equal(await marker.innerText(), sign);
  const contrast = await marker.evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const color = (value) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (channels) =>
      [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const c = channels[i] / 255;
        return (
          sum +
          weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
        );
      }, 0);
    const foreground = color(getComputedStyle(el).color);
    let node = el;
    let background;
    while (node) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== "none")
        throw Error("Status background is a gradient");
      const candidate = color(style.backgroundColor);
      if (candidate[3] === 255) {
        background = candidate;
        break;
      }
      if (candidate[3]) throw Error("Status background is translucent");
      node = node.parentElement;
    }
    if (!background || foreground[3] !== 255)
      throw Error("Status colors must be opaque");
    const [a, b] = [luminance(foreground), luminance(background)];
    return {
      ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      foreground,
      background,
    };
  });
  console.log("File status contrast", sign, contrast);
  assert.ok(contrast.ratio >= 4.5, JSON.stringify(contrast));
}
try {
  await page.locator(".card").click();
  await page.locator(".added").first().waitFor();
  await resize(1366, 768);
  await snap("timeline");
  assert.equal(await page.locator(".pane").count(), 2);
  const rail = page.getByRole("slider", { name: "Шкала времени" });
  const play = page.locator(".arkPlay");
  await rail.press("Home");
  assert.equal(await rail.getAttribute("aria-valuenow"), "0");
  assert.match(
    await rail.getAttribute("aria-valuetext"),
    /^Точка #1 · Состояние 1 · .+\d\d:\d\d:\d\d/,
  );
  await rail.press("ArrowUp");
  assert.equal(await rail.getAttribute("aria-valuenow"), "1");
  await rail.press("ArrowDown");
  assert.equal(await rail.getAttribute("aria-valuenow"), "0");
  const bookmark = page.getByRole("button", { name: "Закладка" });
  for (const key of ["Space", "Enter"]) {
    for (const marked of ["true", "false"]) {
      await bookmark.press(key);
      await page.waitForFunction(
        (value) =>
          document
            .querySelector('button[title="Закладка"]')
            .getAttribute("aria-pressed") === value,
        marked,
      );
      assert.equal(
        await page
          .getByRole("button", { name: "Воспроизвести", exact: true })
          .count(),
        1,
      );
      assert.equal(await rail.getAttribute("aria-valuenow"), "0");
    }
  }
  await rail.press("Space");
  assert.equal(
    await page.getByRole("button", { name: "Пауза", exact: true }).count(),
    1,
  );
  await play.press("Enter");
  assert.equal(
    await page
      .getByRole("button", { name: "Воспроизвести", exact: true })
      .count(),
    1,
  );
  await rail.press("End");
  assert.equal(
    await rail.getAttribute("aria-valuenow"),
    await rail.getAttribute("aria-valuemax"),
  );
  assert.match(
    await rail.getAttribute("aria-valuetext"),
    /#12 · Состояние 12 · /,
  );
  await snap("keyboard-timeline");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.ark = theme;
      document.documentElement.dataset.motion = "off";
    }, theme);
    console.log("Theme", theme);
    for (const [file, sign] of [
      ["src/counter.ts", "~"],
      ["z-added.ts", "+"],
      ["z-removed.ts", "-"],
    ]) {
      const row = page.locator(`.leftDock .leaf button[title="${file}"]`);
      await checkContrast(row, row.locator("b"), sign);
    }
    await page.locator('.treeHead button[title="Проект"]').click();
    for (const [file, sign] of [
      ["z-added.ts", "+"],
      ["src/counter.ts", "~"],
    ]) {
      const row = page.locator(`.treeView button[title="${file}"]`);
      await checkContrast(row, row.locator("em"), sign);
      assert.equal(await row.getAttribute("aria-selected"), "true");
    }
    await snap("file-status-" + theme);
    await page.keyboard.press("Alt+1");
    await page
      .locator('.leftDock .leaf button[title="src/counter.ts"]')
      .click();
  }
  await page.evaluate(() => (document.documentElement.dataset.motion = "on"));
  await page.keyboard.press("F7");
  await page.locator(".focusRow").first().waitFor();
  const panes = page.locator(".pane pre");
  await panes.first().evaluate((el) => (el.scrollTop = 500));
  await page.waitForFunction(
    () => document.querySelectorAll(".pane pre")[1].scrollTop === 500,
  );
  await page.getByTitle("Unified", { exact: true }).click();
  assert.equal(await panes.count(), 1);
  await page.getByTitle("Side-by-side", { exact: true }).click();
  await page.keyboard.press("Control+f");
  await page.keyboard.type("#11");
  assert.equal(await page.locator(".track button").count(), 1);
  await page.locator(".transport input").fill("");
  await page.locator(".track").evaluate((el) => (el.scrollLeft = 0));
  const first = page.locator(".track button").first();
  await first.hover();
  await page.locator(".tip code").first().waitFor();
  const width = (await first.boundingBox()).width;
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(
    (w) => document.querySelector(".track button").offsetWidth > w,
    width,
  );
  const box = await page.locator(".track").boundingBox();
  await page.mouse.move(box.x + 400, box.y + 85);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 85, { steps: 10 });
  await page.mouse.up();
  assert.ok(await page.locator(".track").evaluate((el) => el.scrollLeft > 0));
  await first.click({ button: "right" });
  await click("Сравнить с этой точкой");
  await page.locator(".paneTitle").getByText("#1", { exact: true }).waitFor();
  await page.locator(".restoreMenu").click();
  await page.getByLabel("Источник восстановления").selectOption("1");
  await page.locator(".restoreAction").click();
  await page.getByLabel("Фрагмент 1", { exact: true }).check();
  await page.getByLabel("Фрагмент 1", { exact: true }).uncheck();
  assert.ok(await page.locator("dialog .primary").isDisabled());
  await page.getByLabel("Фрагмент 1", { exact: true }).check();
  await click("Проверить результат");
  assert.equal(await page.locator("dialog .added").count(), 1);
  await click("Изменить выбор");
  await snap("preview");
  await page
    .getByRole("button", { name: "Восстановить фрагменты" })
    .press("Enter");
  await page.getByText("Операция завершена", { exact: false }).waitFor();
  assert.equal(fs.readFileSync(file, "utf8"), code(1, 12));
  await page.keyboard.press("Control+z");
  await page
    .getByRole("button", { name: "Отменить восстановление" })
    .press("Space");
  await page.locator("dialog").waitFor({ state: "detached" });
  assert.equal(fs.readFileSync(file, "utf8"), code(12, 12));
  await resize(900, 600);
  await snap("compact");
  await page.keyboard.press("Control+Alt+b");
  await page.getByLabel("Сравнить с").selectOption("1");
  await page.locator(".restoreMenu").click();
  await page.getByLabel("Источник восстановления").selectOption("1");
  await page.getByLabel("src/counter.ts").check();
  await page.getByLabel("src/state.ts").check();
  await page.locator(".restoreMenu").click();
  await page.locator(".restoreAction").click();
  await page.locator(".restoreBody").waitFor();
  assert.equal(await page.locator(".restoreBody nav button").count(), 2);
  const restore = page.getByRole("button", { name: "Восстановить файлы" });
  assert.match(
    await restore.evaluate(
      (el) =>
        document.getElementById(el.getAttribute("aria-describedby"))
          ?.textContent,
    ),
    /Куда · Пример · Файлов · 2/,
  );
  await restore.press("Enter");
  await page.locator("dialog").waitFor({ state: "detached" });
  assert.equal(fs.readFileSync(file, "utf8"), code(1, 1));
  assert.equal(fs.readFileSync(other, "utf8"), "export const n = 1");
  await resize(1920, 1080);
  await snap("full");
  assert.deepEqual(errors, []);
  console.log("TIME MACHINE PASS");
} finally {
  await snap("last").catch(() => {});
  await app.close();
}
