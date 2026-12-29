import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const root = fs.mkdtempSync(path.resolve(".test-audit65-"));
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
  await page.locator("aside").waitFor();
  return { app, page };
}
let { app, page } = await launch();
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
const reports = {};
async function matrix(name) {
  if (process.env.QUICK) return;
  const cdp = await page.context().newCDPSession(page);
  const results = [];
  for (const [w, h] of [
    [900, 600],
    [1280, 720],
    [1366, 768],
    [1536, 864],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
  ]) {
    for (const d of [1, 1.25, 1.5, 1.75, 2]) {
      const width = Math.floor(w / d),
        height = Math.floor(h / d);
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: d,
        mobile: false,
      });
      const result = await page.evaluate(async () => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        const issue = [];
        const doc = document.documentElement;
        if (
          doc.scrollWidth > innerWidth + 2 ||
          doc.scrollHeight > innerHeight + 2
        )
          issue.push("document " + doc.scrollWidth + "x" + doc.scrollHeight);
        for (const el of document.querySelectorAll(
          "header, .transport,.projectModes,.tools,.vbar,.row6, .diffTools, .overview, .prefs, .shell, .studio, .timeline,.visual, button",
        )) {
          const r = el.getBoundingClientRect();
          if (
            !r.width ||
            !r.height ||
            el.closest(
              ".track,.strip6,.files,.pane,.inspector,.inspect6,.branchSide,.variantGrid,.photo,.eventStrip,.events,.branchList",
            )
          )
            continue;
          if (
            el.scrollWidth > el.clientWidth + 3 &&
            !["auto", "scroll"].includes(getComputedStyle(el).overflowX)
          )
            issue.push("clip " + (el.className || el.textContent.slice(0, 20)));
          if (r.right > innerWidth + 2 || r.left < -2)
            issue.push(
              "outside " + (el.className || el.textContent.slice(0, 20)),
            );
        }
        return {
          w: innerWidth,
          h: innerHeight,
          d: devicePixelRatio,
          issue: [...new Set(issue)],
        };
      });
      // Chromium rounds the viewport and DPR when emulating on scaled displays.
      assert.ok(
        Math.abs(result.w - width) <= 1 && Math.abs(result.h - height) <= 1,
        `Viewport ${result.w}×${result.h}, expected ${width}×${height}`,
      );
      assert.ok(
        Math.abs(result.d - d) < 1e-6,
        `DPR ${result.d}, expected ${d}`,
      );
      results.push({ ...result, requested: { w: width, h: height, d } });
      if (w === 1280 && d === 2) {
        const data = await cdp.send("Page.captureScreenshot", {
          captureBeyondViewport: false,
        });
        fs.writeFileSync(
          path.join(root, name + "-200.png"),
          Buffer.from(data.data, "base64"),
        );
      }
    }
  }
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await cdp.detach();
  reports[name] = results;
  fs.writeFileSync(
    path.join(root, "dpi.json"),
    JSON.stringify(reports, null, 2),
  );
  console.log(
    name,
    results.filter((v) => v.issue.length).length,
    Array.from(new Set(results.flatMap((v) => v.issue))).slice(0, 12),
  );
}
try {
  await resize(1280, 720);
  await snap("14-first");
  await click("Как это работает");
  await snap("tour");
  for (let i = 0; i < 3; i++) await click("Далее");
  await click("Готово");
  await find(".guide").click();
  await click("Пропустить");
  await matrix("first");
  for (const [action, test] of [
    ["minimize", "isMinimized"],
    ["restore", "isVisible"],
    ["maximize", "isMaximized"],
    ["unmaximize", "isVisible"],
  ]) {
    await app.evaluate(
      ({ BrowserWindow }, action) => BrowserWindow.getAllWindows()[0][action](),
      action,
    );
    await page.waitForTimeout(400);
    console.log(
      action,
      await app.evaluate(
        ({ BrowserWindow }, test) => BrowserWindow.getAllWindows()[0][test](),
        test,
      ),
    );
  }
  const bounds = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getNormalBounds(),
  );
  await app.close();
  const saved = JSON.parse(
    fs.readFileSync(path.join(profile, "window.json"), "utf8"),
  );
  assert.deepEqual(saved, { ...bounds, max: false });
  ({ app, page } = await launch());
  const restored = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getNormalBounds(),
  );
  console.log("window", bounds, restored);
  // Windows can round both window edges when converting between logical and physical pixels.
  for (const key of ["x", "y", "width", "height"]) {
    assert.ok(
      Math.abs(restored[key] - bounds[key]) <= 2,
      `Restored ${key} ${restored[key]}, expected ${bounds[key]}`,
    );
  }
  await app.close();
  ({ app, page } = await launch(true));
  console.log(
    "demo",
    await page.title(),
    await page.evaluate(() => window.ark.isDemo),
  );
  await find(".card .thumb img").waitFor();
  await resize(1366, 768);
  await find(".star").first().click();
  await snap("01-projects");
  await matrix("projects");
  await find(".card").first().click();
  await find(".track .selected").waitFor();
  assert.equal(await find(".track button").count(), 6);
  await page.keyboard.press("Alt+5");
  await find(".cover img").waitFor();
  await snap("02-overview");
  await matrix("overview");
  await find(".recentShots button").first().click();
  await find(".added").first().waitFor();
  await page.keyboard.press("F7");
  await snap("03-timeline");
  // Check payload without touching the workstation clipboard.
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.auditCode = text;
        },
      },
    }),
  );
  await find(".copySource").last().click();
  assert.match(
    await page.evaluate(() => window.auditCode),
    /Откройте север заново/,
  );
  await find(".copySource .ok").waitFor();
  await matrix("timeline");
  await find(".track button").nth(1).click({ button: "right" });
  await snap("menu");
  await click("Сравнить с этой точкой");
  await click("Вместе");
  await page.keyboard.press("F7");
  await snap("04-compare");
  await click("Рядом");
  await page.keyboard.press("F7");
  await resize(900, 600);
  await snap("15-compact");
  await resize(1366, 768);
  await find(".track button").nth(2).click();
  await find(".restoreMenu").click();
  await find(".restoreAction").click();
  await find("dialog").first().waitFor();
  await snap("restore");
  await page.keyboard.press("Escape");
  await find(".track button").last().click();
  await find(".visualOpen").click();
  await find(".film img").first().waitFor();
  await snap("05-visual");
  await matrix("visual");
  await page.locator(".modes button").last().click();
  await find('[data-mode="slider"]').click();
  await snap("06-before");
  await matrix("compare");
  await page.getByTitle("Галерея", { exact: true }).click();
  await find(".photo img").first().waitFor();
  await snap("07-gallery");
  await matrix("gallery");
  await page.keyboard.press("Alt+3");
  await find(".variantCard").first().waitFor();
  await matrix("variants");
  await page.keyboard.press("Alt+2");
  await find(".branches").waitFor();
  await snap("no-git");
  await matrix("no-git");
  await page.keyboard.press("Alt+4");
  await find("#assemble:enabled").click();
  await find(".strip6 button").last().click();
  await find(".screen6 canvas").waitFor();
  await snap("10-studio");
  await matrix("studio");
  await page.keyboard.press("Alt+5");
  await find(".cover").waitFor();
  await find(".backHome").click();
  await find("aside button").nth(3).click();
  await snap("storage");
  await matrix("storage");
  await find("aside button").last().click();
  await snap("11-settings");
  await matrix("settings");
  await find("select").nth(1).selectOption("light");
  await find("select").first().selectOption("en");
  await page.waitForTimeout(1750);
  await find("aside button").first().click();
  await find(".card").first().click();
  await find(".visualOpen").click();
  await find(".film img").first().waitFor();
  await snap("12-light");
  await matrix("light");
  await find(".backHome").click();
  await find("aside button").last().click();
  await find("select").nth(1).selectOption("dark");
  await page.waitForTimeout(1750);
  await find("aside button").first().click();
  await find(".card").first().click();
  await page.keyboard.press("Alt+5");
  await find(".cover img").waitFor();
  await snap("13-dark");
  await app.close();
  ({ app, page } = await launch(true));
  assert.equal(
    await page.evaluate(
      async () => (await window.ark.run({ op: "list" })).projects[0].count,
    ),
    6,
  );
  await app.close();
  ({ app, page } = await launch());
  assert.equal(await find(".card").count(), 0);
  assert.deepEqual(errors, []);
  console.log("AUDIT PASS");
} catch (e) {
  console.log(errors);
  await snap("last").catch(() => {});
  throw e;
} finally {
  await app.close();
}
