import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { defaults } from "../src/visual.ts";
import { Engine } from "../src/main/engine.ts";

const dir = fs.mkdtempSync(path.resolve(".test-visual-"));
console.log(dir);
const root = path.join(dir, "Орбита"),
  profile = path.join(dir, "profile");
fs.mkdirSync(root);
const index = path.join(root, "index.html");
const font = fs.readFileSync(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
);
import { design } from "./design.mjs";
fs.writeFileSync(index, design(0));
let crossOrigin = false;
let documentsWithPriorCookie = 0;
const server = http.createServer((req, res) => {
  if (["/", "/work"].includes(req.url)) {
    if (req.headers.cookie?.includes("ark_capture_fixture="))
      documentsWithPriorCookie++;
    res.setHeader("Set-Cookie", "ark_capture_fixture=one; Path=/");
  }
  if (req.url === "/blocked") {
    crossOrigin = true;
    res.end();
    return;
  }
  if (req.url === "/foreign") {
    res.setHeader("Content-Type", "text/html");
    return res.end(
      '<img src="http://localhost:' + server.address().port + '/blocked">',
    );
  }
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
  if (req.url === "/work")
    return res.end(
      design(9)
        .replace("Build better.<br>Move faster.", "Selected<br>work.")
        .replace(
          "</style>",
          "body{height:1500px;background:#fff2df}main{background:#ffcf97}i{border-color:#dc7132}</style>",
        ),
    );
  if (req.url === "/timeout") return;
  if (req.url === "/slow") return setTimeout(() => res.end(design(9)), 700);
  res.end(fs.readFileSync(index));
});
for (const port of [0]) {
  try {
    await new Promise((ok, fail) => {
      server.once("error", fail);
      server.listen(port, "127.0.0.1", ok);
    });
    break;
  } catch {}
}
const origin = "http://127.0.0.1:" + server.address().port;
fs.writeFileSync(
  path.join(root, "package.json"),
  JSON.stringify({ scripts: { dev: "vite --port " + server.address().port } }),
);
const engine = new Engine(path.join(profile, "vault"));
const id = engine.run({ op: "add", path: root });
engine.capture(id, "Initial");
engine.run({ op: "settings", value: { ...engine.settings(), delay: 2 } });
engine.db.close();
let app, page;
async function launch() {
  app = await _electron.launch({
    executablePath: process.env.DEV_CAPTURE
      ? path.resolve("node_modules/electron/dist/electron.exe")
      : path.resolve(fs.readFileSync("release/latest.txt", "utf8").trim()),
    args: [
      ...(process.env.DEV_CAPTURE ? ["."] : []),
      "--user-data-dir=" + profile,
    ],
  });
  app.process().stderr.on("data", (chunk) => {
    if (String(chunk).includes("Capture error")) console.log(String(chunk));
  });
  page = await app.firstWindow();
  await page.locator(".card").waitFor({ timeout: 8000 });
}
const run = (r) => page.evaluate((q) => window.ark.run(q), r);
const visual = () => run({ op: "visual", id });
async function finish() {
  for (let n = 0; n < 250; n++) {
    const data = await visual();
    if (data.status && data.status !== "queued") return data;
    await wait(100);
  }
  throw Error("queue timed out");
}
let config = {
  ...defaults,
  auto: true,
  origin,
  routes: process.env.STUDIO ? ["/"] : ["/", "/work"],
  devices: ["Laptop", "Mobile"],
  delay: 120,
};
const configure = () => run({ op: "configure", id, config });
const times = [];
try {
  await launch();
  assert.ok((await run({ op: "detect", id })).includes(origin));
  console.log("Detected project server");
  await configure();
  for (let n = 1; n <= (process.env.STUDIO ? 30 : 20); n++) {
    if (n === 16) {
      await run({ op: "configure", id, config: { ...config, auto: false } });
      await run({ op: "snapshot", id, label: "Code only" });
      await configure();
    }
    fs.writeFileSync(index, design(n));
    const start = performance.now();
    if (n === 1) {
      for (let i = 0; i < 60 && !(await visual()).status; i++) await wait(100);
    } else await run({ op: "snapshot", id, label: "Orbit " + n });
    const data = await finish();
    console.log(
      n,
      data.status,
      data.frames.length,
      data.used,
      Math.round(performance.now() - start),
    );
    assert.equal(data.status, "ready");
    assert.equal(data.frames.length, config.routes.length * 2 * n);
    assert.ok(data.frames.some((f) => f.width === 390 && f.height === 844));
    assert.ok(data.frames.some((f) => f.width === 1366 && f.height === 768));
    if (n > 1) times.push(performance.now() - start);
  }
  const data = await visual();
  if (process.env.STUDIO) {
    assert.equal(new Set(data.frames.map((f) => f.hash)).size, 60);
    await run({ op: "active", id });
    fs.writeFileSync(".test-studio-source.log", dir);
    console.log("STUDIO SOURCE PASS");
  } else {
    assert.equal(
      new Set(data.frames.filter((f) => f.route === "/work").map((f) => f.hash))
        .size,
      2,
    );
    assert.equal(
      new Set(
        data.frames
          .filter((f) => f.route === "/" && f.device === "Laptop")
          .map((f) => f.hash),
      ).size,
      20,
    );
    config = {
      ...config,
      auto: false,
      devices: ["Desktop", "Tablet", "Custom"],
      routes: ["/work"],
      full: true,
      scale: 0.5,
    };
    await configure();
    await run({ op: "shoot", id });
    const full = await finish();
    console.log(
      "full",
      full.status,
      full.frames.slice(0, 3).map((f) => [f.width, f.height]),
    );
    assert.equal(full.frames.length, 83);
    assert.ok(full.frames.some((f) => f.width === 960 && f.height === 750));
    config = {
      ...config,
      routes: ["/slow"],
      devices: ["Laptop"],
      scale: 1,
      full: false,
    };
    await configure();
    await run({ op: "shoot", id });
    await wait(250);
    fs.writeFileSync(index, design(21));
    assert.equal((await finish()).status, "STALE");
    config = { ...config, routes: ["/foreign"] };
    await configure();
    await run({ op: "shoot", id });
    assert.equal((await finish()).status, "ASSETS");
    assert.equal(crossOrigin, false);
    config = { ...config, routes: ["/timeout"] };
    await configure();
    await run({ op: "shoot", id });
    assert.equal((await finish()).status, "TIMEOUT");
    console.log("Timeout and stale checks passed");
    server.close();
    server.closeAllConnections();
    config = { ...config, auto: true, routes: ["/"] };
    await configure();
    const before = (await run({ op: "history", id })).length;
    await run({ op: "snapshot", id, label: "Offline" });
    assert.equal((await finish()).status, "OFFLINE");
    assert.equal((await run({ op: "history", id })).length, before + 1);
    await app.close();
    await launch();
    const persisted = await visual();
    assert.equal(persisted.frames.length, 83);
    assert.equal(persisted.config.origin, origin);
    fs.writeFileSync(".test-last-visual.log", dir);
    console.log(
      "CAPTURE PASS",
      JSON.stringify({
        mean: times.reduce((n, x) => n + x, 0) / times.length,
        median: times.sort((a, b) => a - b)[9],
        unique: new Set(persisted.frames.map((f) => f.hash)).size,
        bytes: persisted.used,
        physical: persisted.physical,
      }),
    );
  }
  assert.equal(documentsWithPriorCookie, 0);
  console.log("Capture cookies cleared between documents");
} finally {
  server.close();
  server.closeAllConnections();
  await app?.close();
}
