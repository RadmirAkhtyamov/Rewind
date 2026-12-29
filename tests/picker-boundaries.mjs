import path from "node:path";
import fs from "node:fs";
import { DatabaseSync, backup } from "node:sqlite";
import assert from "node:assert/strict";
import { _electron } from "playwright";
import { fit, project } from "../src/picker/geometry.ts";

const sample = path.resolve(process.argv[2] || "");
assert.equal(path.dirname(sample), process.cwd());
assert.match(path.basename(sample), /^\.test-picker-\w+$/);
const executablePath = path.resolve(
  fs.readFileSync("release/latest.txt", "utf8").trim(),
);
async function launch(dir, prefix) {
  const temp = fs.mkdtempSync(path.resolve(".test-boundary-"));
  console.log(temp);
  assert.equal(path.dirname(dir), process.cwd());
  assert.match(path.basename(dir), prefix);
  const target = path.join(temp, "vault");
  fs.mkdirSync(target);
  for (const name of ["history.sqlite", "visual.sqlite"]) {
    const db = new DatabaseSync(path.join(dir, "profile", "vault", name), {
      readOnly: true,
    });
    await backup(db, path.join(target, name));
    db.close();
  }
  const db = new DatabaseSync(path.join(target, "history.sqlite"));
  db.exec("UPDATE projects SET active=0");
  db.close();
  const app = await _electron.launch({
    executablePath,
    args: ["--user-data-dir=" + temp],
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(11000);
  await page.locator(".card").first().click();
  const $ = (s) => page.locator(s);
  const click = (s) => $(s).first().click();
  return { page, app, $, click, temp };
}
if (!process.env.LEGACY_COMPARE_ONLY) {
  const { page, app, $, click, temp } = await launch(
    sample,
    /^\.test-picker-\w+$/,
  );
  try {
    const point = (n) =>
      $(".film button")
        .filter({ hasText: "#" + n })
        .first()
        .click();
    const enter = async () => {
      await click(".modes button:nth-child(2)");
      await point(1);
      if (!(await $(".pickLayer").count())) await click(".pickToggle");
      await $(".pickLayer").waitFor();
      const image = fit(
        { width: 1366, height: 768 },
        await $(".viewport img").first().boundingBox(),
      );
      const p = project(
        { x: 52, y: 505, width: 1, height: 1 },
        { width: 1366, height: 768 },
        image,
      );
      await page.mouse.click(p.x, p.y);
    };
    await click(".modes button:nth-child(2)");
    await point(4);
    await click(".pickToggle");
    await click(".pickRegion");
    await page.getByText("MANUAL", { exact: true }).waitFor();
    console.log("Persisted region OK");
    await enter();
    await click(".pickTrace");
    await $(".pickHistory button").filter({ hasText: "#3" }).first().click();
    await page.getByText("Sidebar", { exact: true }).first().waitFor();
    await $(".pickIntro").filter({ hasText: "232 × 724" }).waitFor();
    console.log("Tracked Sidebar 1 -> 3");
    await $(".pickTools select").first().selectOption("1");
    await click(".pickCompare");
    await page
      .locator("dialog button")
      .filter({ hasText: "Sidebar.module.css" })
      .click();
    await $(".aiCode").filter({ hasText: "288px" }).waitFor();
    assert.ok((await $(".aiCode").innerText()).includes("232px"));
    console.log("CSS diff OK");
    await enter();
    await page.getByText("Сравнить с текущим кодом", { exact: true }).click();
    await $(".aiCode").filter({ hasText: "Account" }).waitFor();
    assert.equal(await $('select[aria-label="B"]').inputValue(), "0");
    console.log("Disk diff OK");
    await page.evaluate(() =>
      window.ark.ai({ op: "options", id: 1, set: { off: true, exclude: "" } }),
    );
    await enter();
    await page.getByText("UNRESOLVED", { exact: true }).waitFor();
    assert.equal(await $(".pickAI").count(), 0);
    console.log("No analysis OK");
  } catch (e) {
    await page.screenshot({ path: path.join(temp, "failure.png") });
    throw e;
  } finally {
    await app.close();
  }
}
{
  const base = fs
    .readFileSync(process.argv[3] || ".test-capture-final70.log", "utf8")
    .split(/\r?\n/)
    .find((v) => v.startsWith(process.cwd()));
  const { app, page, $, click, temp } = await launch(
    base,
    /^\.test-visual-\w+$/,
  );
  try {
    await click(".visualOpen");
    if (!process.env.LEGACY_COMPARE_ONLY) {
      await click(".film .track .thumb img");
      const before = await $(".profileBar code").innerText();
      await click(".arkPlay");
      await page.waitForFunction(
        (v) => document.querySelector(".profileBar code").innerText !== v,
        before,
      );
      await click(".arkPlay");
      console.log("Old playback OK");
    }
    await page.getByTitle("Галерея", { exact: true }).first().click();
    await page.getByLabel(/^(Маршрут|Route)$/).selectOption("/");
    await page
      .getByLabel(/^(Разрешение|Resolution)$/)
      .selectOption({ label: "Laptop · 1366×768 @1×" });
    await $(".choose").nth(7).click();
    await $(".choose").first().click();
    await click(".galTools .primary");
    await page.waitForFunction(() =>
      document.querySelector(".meter strong")?.textContent.endsWith("%"),
    );
    console.log("Old pixel diff", await $(".meter strong").innerText());
  } catch (e) {
    await page.screenshot({ path: path.join(temp, "failure.png") });
    throw e;
  } finally {
    await app.close();
  }
}
