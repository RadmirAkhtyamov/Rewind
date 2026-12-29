import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const root = path.resolve(process.argv[2]);
assert.ok(path.basename(root).startsWith(".test-studio-"));
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const html = path.join(root, `player-${Date.now()}.html`);
  fs.writeFileSync(html, '<video muted width="640"></video><img>', {
    flag: "wx",
  });
  await page.goto(pathToFileURL(html).href);
  for (const name of [
    "landscape.mp4",
    "vertical.mp4",
    "before-after.mp4",
    "web.webm",
    "readme.gif",
  ]) {
    const result = await page.evaluate(
      async ({ name, data }) => {
        const gif = name.endsWith(".gif"),
          el = document.querySelector(gif ? "img" : "video");
        el.src =
          "data:" +
          (gif ? "image/gif" : "video/" + name.split(".").pop()) +
          ";base64," +
          data;
        if (gif) await el.decode();
        else await el.play();
        const c = document
          .createElement("canvas")
          .getContext("2d", { willReadFrequently: true });
        function draw() {
          c.drawImage(el, 0, 0, 300, 150);
          return c.canvas.toDataURL();
        }
        const first = draw();
        await new Promise((ok) => setTimeout(ok, 1300));
        const changed = first !== draw();
        if (!gif) el.pause();
        return { changed, time: el.currentTime };
      },
      { name, data: fs.readFileSync(path.join(root, name), "base64") },
    );
    if (name.endsWith("gif")) {
      const img = page.locator("img"),
        a = await img.screenshot();
      await page.waitForTimeout(500);
      result.changed = !a.equals(await img.screenshot());
    }
    console.log(name, result);
    assert.ok(result.changed);
  }
} finally {
  await browser.close();
}
