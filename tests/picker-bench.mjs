import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import assert from "node:assert/strict";
import { collect } from "../src/main/collect.ts";
import { spatial } from "../src/picker/geometry.ts";
import { matcher } from "../src/picker/match.ts";
import { parse } from "../src/ai/parser.ts";
const profile = fs.mkdtempSync(path.resolve(".test-geometry-"));
const app = await _electron.launch({
  executablePath: path.resolve(
    fs.readFileSync("release/latest.txt", "utf8").trim(),
  ),
  args: ["--user-data-dir=" + profile],
});
try {
  await app.firstWindow();
  // Isolated fixture. No access to application IPC or the network.
  const run = (html, w = 1200, h = 1000, dpr = 1) =>
    app.evaluate(
      async ({ BrowserWindow }, { html, code, w, h, dpr }) => {
        const win = new BrowserWindow({
          show: false,
          width: w,
          height: h,
          useContentSize: true,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            offscreen: true,
          },
        });
        const web = win.webContents;
        try {
          await win.loadURL("about:blank");
          web.debugger.attach();
          const send = (cmd, params) => web.debugger.sendCommand(cmd, params);
          await send("Emulation.setDeviceMetricsOverride", {
            width: w,
            height: h,
            deviceScaleFactor: dpr,
            mobile: false,
          });
          await send("Emulation.setScrollbarsHidden", { hidden: true });
          await web.executeJavaScriptInIsolatedWorld(997, [
            {
              code:
                "document.body.innerHTML=" +
                JSON.stringify(html) +
                ";document.body.style.margin='0';document.querySelector('.scroll')?.scrollTo(0,40);document.querySelector('dialog')?.showModal();true",
            },
          ]);
          const read = () =>
            web.executeJavaScriptInIsolatedWorld(997, [{ code }]);
          await read();
          const t = performance.now(),
            data = await read(),
            a = performance.now();
          const image = await send("Page.captureScreenshot", {
            format: "png",
            fromSurface: true,
            captureBeyondViewport: true,
            clip: { x: 0, y: 0, width: w, height: h, scale: 1 },
          });
          const b = performance.now(),
            after = await read(),
            end = performance.now();
          if (data !== after) throw Error("unstable");
          return {
            data,
            ms: a - t + end - b,
            png: Buffer.from(image.data, "base64").length,
            screen: b - a,
          };
        } finally {
          win.destroy();
        }
      },
      {
        html,
        code: "(" + collect.toString() + ")(" + w + "," + h + ",0,0)",
        w,
        h,
        dpr,
      },
    );
  const edge = await run(
    `<style>div{height:30px;width:50px}</style>
 <div id="base" style="position:absolute;left:25px;top:10px"></div>
 <div id="top" style="position:fixed;left:5px;top:10px;transform:translateX(20px);z-index:20"></div>
 <div class="scroll" style="overflow:auto;height:80px;margin-top:100px"><div style="height:120px"><div id="sticky" style="position:sticky;top:0"></div><div id="scrolled"></div></div></div>
 <div hidden id="invisible"></div><div style="opacity:0" id="gone"></div>
 <svg width="48" height="48"><circle r="14" cx="20" cy="20"/></svg>
 <input type="password" value="NEVER_SAVE"><label>NEVER_SAVE</label><dialog data-secret="NEVER_SAVE">NEVER_SAVE</dialog>`,
    1200,
    1000,
    2,
  );
  assert.ok(!edge.data.includes("NEVER_SAVE"));
  const layout = JSON.parse(edge.data),
    ids = layout.nodes.map((n) => n.ident);
  assert.equal(layout.dpr, 2);
  assert.ok(!ids.includes("invisible") && !ids.includes("gone"));
  assert.equal(spatial(layout)(34, 13)[0].ident, "top");
  assert.equal(layout.nodes.find((n) => n.ident === "sticky").box.y, 100);
  for (const tag of ["svg", "circle", "dialog", "input"])
    assert.ok(layout.nodes.some((n) => n.tag === tag));
  console.log("edge cases OK");
  const src = parse(
    "tsx",
    'export function Cell(){return <i className="cell"/>}',
  );
  const index = {
    units: [{ ...src, path: "Cell.tsx", parents: [], edges: [] }],
  };
  for (const n of [100, 1000, 5000, 10000]) {
    const html =
      "<style>i{display:inline-block;width:12px;height:10px}body{font-size:0}</style>" +
      '<i class="cell"></i>'.repeat(n);
    const data = await run(html);
    const compressed = deflateSync(data.data, { level: 4 });
    global.gc?.();
    const before = process.memoryUsage().heapUsed,
      t = performance.now();
    const layout = JSON.parse(inflateSync(compressed).toString()),
      hit = spatial(layout);
    const load = performance.now() - t;
    assert.equal(layout.nodes.length, n + 2);
    const heap = process.memoryUsage().heapUsed - before;
    const start = performance.now();
    for (let j = 0; j < 10000; j++)
      hit((j % 100) * 12 + 3, Math.floor((j % n) / 100) * 10 + 4);
    const per = (performance.now() - start) / 10;
    const match = matcher(index, { layout, bindings: [] }),
      measure = performance.now();
    for (const node of layout.nodes.slice(2))
      assert.equal(match(node)[0].name, "Cell");
    console.log(
      JSON.stringify({
        n,
        ms: data.ms,
        pngMs: data.screen,
        png: data.png,
        bytes: compressed.length,
        heap,
        load,
        hitUs: per,
        sourceUs: ((performance.now() - measure) * 1000) / n,
      }),
    );
  }
} finally {
  await app.close();
}
