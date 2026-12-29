import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const ffmpegHelp = execFileSync("ffmpeg", ["-hide_banner", "-h", "long"], {
  encoding: "utf8",
});
const frameSync = /^-fps_mode\b/m.test(ffmpegHelp)
  ? ["-fps_mode", "passthrough"]
  : ["-vsync", "0"];

const root = fs.mkdtempSync(path.resolve(".test-studio-")),
  profile = path.join(root, "profile"),
  vault = path.join(profile, "vault"),
  src = fs.readFileSync(".test-studio-source.log", "utf8").trim();
console.log(root);
assert.ok(path.basename(src).startsWith(".test-visual-"));
fs.mkdirSync(vault, { recursive: true });
for (const db of ["visual.sqlite", "history.sqlite"])
  fs.copyFileSync(path.join(src, "profile/vault", db), path.join(vault, db));
const target = path.join(
  root,
  "Демонстрация",
  "вариант-интерфейса".repeat(7),
  "исходники".repeat(10),
);
fs.mkdirSync(target, { recursive: true });
const dev = !!process.env.DEV_CAPTURE;
let app,
  page,
  peak = 0,
  cpu = 0;
const errors = [];
async function launch(missing = false) {
  const env = { ...process.env };
  if (missing)
    for (const k in env)
      if (k.toLowerCase() === "path") env[k] = "C:\\Windows\\System32";
  app = await _electron.launch({
    executablePath: path.resolve(
      dev
        ? "node_modules/electron/dist/electron.exe"
        : fs.readFileSync("release/latest.txt", "utf8").trim(),
    ),
    args: [...(dev ? ["."] : []), "--user-data-dir=" + profile],
    env,
  });
  page = await app.firstWindow();
  page.on("pageerror", (e) => {
    errors.push(String(e));
    console.log(e);
  });
  page.setDefaultTimeout(10000);
  await app.evaluate(({ dialog, BrowserWindow }, dir) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900);
    dialog.showOpenDialog = async () => ({ filePaths: [dir], canceled: false });
    dialog.showSaveDialog = async () => ({
      filePath: dir + "/frame.png",
      canceled: false,
    });
  }, target);
  await page.locator(".card").first().click();
  await page.keyboard.press("Alt+4");
  await page.locator("#assemble:enabled").waitFor();
}
const loc = (q) => page.locator(q),
  click = (q) => loc(q).click(),
  text = (x) => page.getByText(x, { exact: true }).first().click();
async function snap(key) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(root, key + ".png") });
  const error = await loc(".studio .error").allTextContents();
  if (error.length) throw Error(error.join());
}
async function source(device) {
  await text("Кадры");
  await loc("#device6").selectOption({ label: device });
  await click("#assemble");
  assert.equal(await loc(".strip6 button").count(), 30);
}
async function length(n) {
  await loc("#length6").fill(String(n));
  await loc("#length6").press("Tab");
}
async function template(n) {
  await text("Шаблоны");
  await loc(".preset6").nth(n).click();
}
async function check() {
  const frames = await page.evaluate(async () => {
    const v = await window.ark.run({ op: "visual", id: 1 });
    for (const f of v.frames)
      await window.ark.run({ op: "frame", hash: f.hash, thumb: false });
    return v.frames.map((f) => f.hash);
  });
  assert.equal(new Set(frames).size, 60);
  return frames;
}
async function exportFile(name, format, seconds, fps, w, h) {
  const start = Date.now();
  console.log("start", name);
  await click("#export6");
  await loc("#cancel6").waitFor();
  console.log("running");
  await loc("#cancel6").waitFor({ state: "detached", timeout: 120000 });
  const elapsed = (Date.now() - start) / 1000;
  await snap(name);
  const out = await loc("#ready6").getAttribute("title");
  const dest = path.join(root, name + "." + format);
  fs.copyFileSync(out, dest);
  const probe = JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      dest,
    ]),
  ).streams[0];
  const metadata = JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_format",
      "-of",
      "json",
      dest,
    ]),
  ).format;
  if (!metadata.duration) {
    const packets = JSON.parse(
      execFileSync("ffprobe", [
        "-v",
        "error",
        "-show_packets",
        "-of",
        "json",
        dest,
      ]),
    ).packets;
    metadata.duration = Number(packets.at(-1).pts_time) + 1 / fps;
  }
  console.log(
    name,
    elapsed,
    "s",
    probe.width,
    probe.height,
    probe.r_frame_rate,
    metadata.duration,
    metadata.size,
    "peak MB",
    peak,
    "cpu",
    cpu,
  );
  assert.equal(probe.width, w);
  assert.equal(probe.height, h);
  if (format !== "gif") assert.equal(probe.r_frame_rate, fps + "/1");
  assert.ok(Math.abs(+metadata.duration - seconds) < 0.1);
  const frames = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-xerror",
      "-i",
      dest,
      "-vf",
      "scale=64:36",
      ...frameSync,
      "-f",
      "framemd5",
      "-",
    ],
    { timeout: 120000 },
  )
    .toString()
    .split("\n")
    .filter((x) => x.startsWith("0,"));
  assert.ok(new Set(frames.map((x) => x.split(",").at(-1))).size > 1);
  if (format !== "gif") assert.equal(frames.length, seconds * fps);
}
let timer;
try {
  await launch();
  timer = setInterval(async () => {
    try {
      const m = await app.evaluate(({ app }) =>
        app
          .getAppMetrics()
          .reduce(
            (s, p) => [
              s[0] + p.memory.workingSetSize,
              s[1] + p.cpu.percentCPUUsage,
            ],
            [0, 0],
          ),
      );
      peak = Math.max(peak, Math.round(m[0] / 1024));
      cpu = Math.max(cpu, Math.round(m[1]));
    } catch {}
  }, 900);
  const before = await check();
  if (process.env.EXTRA) {
    await source("Laptop 1366×768");
    await loc(".edits6 input[type=number]").last().fill("95");
    await text("Без дублей");
    await page.waitForFunction(
      () => document.querySelectorAll(".strip6 button").length < 30,
    );
    await source("Laptop 1366×768");
    await loc(".strip6 button").nth(1).click();
    await click('[title="Оставить до курсора"]');
    await length(1);
    await text("Стиль");
    const sel = loc(".inspect6 select");
    await sel.nth(2).selectOption("3");
    await sel.last().selectOption("3");
    await snap("blur");
    await sel.nth(2).selectOption("2");
    await loc(".inspect6 input[type=file]").setInputFiles(
      path.join(root, "blur.png"),
    );
    await text("Слои");
    await sel.first().selectOption("9");
    await loc(".inspect6 input[type=checkbox]").check();
    await loc(".inspect6 input[type=file]").setInputFiles(
      path.join(root, "blur.png"),
    );
    await snap("logo");

    await template(1);
    await text("Вывод");
    for (const n of [1080, 1440, 2160]) {
      await text(String(n));
      if (n === 1080) await loc(".inspect6 input[type=checkbox]").check();
      else await loc(".inspect6 input[type=checkbox]").uncheck();
      await exportFile("size" + n, "mp4", 1, 24, (n * 16) / 9, n);
    }
  } else if (process.env.AUDIT) {
    await audit();
  } else {
    await source("Laptop 1366×768");
    await snap("editor");
    await click("#play6");
    await page.waitForTimeout(1100);
    await click("#play6");
    assert.ok(+(await loc(".seek6").inputValue()) > 0.5);
    await text("Вывод");
    await snap("output");
    await length(2);
    await exportFile("smoke", "mp4", 2, 24, 1280, 720);
    if (!process.env.SMOKE) {
      await length(18);
      await template(6);
      await snap("templates");
      await exportFile("landscape", "mp4", 18, 24, 1280, 720);
      await source("Mobile 390×844");
      await template(3);
      await exportFile("vertical", "mp4", 18, 24, 720, 1280);
      await source("Laptop 1366×768");
      await template(4);
      await length(6);
      await exportFile("readme", "gif", 6, 24, 768, 432);
      await template(5);
      await exportFile("before-after", "mp4", 6, 24, 1280, 720);
      await template(1);
      await length(2);
      await text("Вывод");
      await loc("#format6").selectOption("webm");
      await loc("#fps6").selectOption("30");
      await exportFile("web", "webm", 2, 30, 1280, 720);
    }
  }
  assert.deepEqual(before, await check());
  assert.deepEqual(errors, []);
  console.log("STUDIO PASS");
} finally {
  clearInterval(timer);
  await page?.screenshot({ path: path.join(root, "last.png") }).catch(() => {});
  await app?.close();
}

async function audit() {
  await source("Laptop 1366×768");
  const clips = loc(".strip6 button");
  await loc(".sourceClip").first().click();
  assert.equal(await clips.count(), 31);
  await text("Без дублей");
  await page.waitForFunction(
    () => document.querySelectorAll(".strip6 button").length === 30,
  );
  await click('[title="Вправо"]');
  await click('[title="Исключить"]');
  assert.equal(await clips.count(), 29);
  await page.keyboard.press("Control+z");
  assert.equal(await clips.count(), 30);
  await page.keyboard.press("Control+y");
  assert.equal(await clips.count(), 29);
  await page.keyboard.press("Control+z");
  await clips.nth(11).click();
  await click('[title="Оставить до курсора"]');
  assert.equal(await clips.count(), 12);
  await click('[title="Ctrl+Z"]');
  await source("Laptop 1366×768");
  await loc('[aria-label="Draft"],[aria-label="Черновик"]').fill("Тест");
  await click("#save6");
  await click('[title="Сохранить стиль"]');
  await page.waitForFunction(
    () => document.querySelector(".top6 select").options.length >= 3,
  );
  await click("#export6");
  await page.waitForTimeout(1000);
  await snap("progress");
  await page.keyboard.press("Alt+1");
  await page.locator("header button").filter({ hasText: "Отмена" }).waitFor();
  await page.keyboard.press("Alt+4");
  await click("#cancel6");
  await loc("#export6").waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(fs.readdirSync(target), []);
  console.log("CANCEL PASS");
  await template(0);
  await snap("minimal");
  await page.keyboard.press("f");
  await page.waitForFunction(() => !!document.fullscreenElement);
  await snap("fullscreen");
  await page.keyboard.press("f");
  await page.waitForFunction(() => !document.fullscreenElement);
  await template(2);
  await text("Слои");
  await snap("layers");
  await text("Стиль");
  const select = loc(".inspect6 select");
  await loc(".seek6").fill("0.5");
  for (let i = 0; i < 5; i++) {
    await select.nth(1).selectOption(String(i));
    await snap("transition" + i);
  }
  await loc(".seek6").fill("9");
  for (let i = 1; i <= 4; i++) {
    await select.first().selectOption(String(i));
    await snap("mode" + i);
  }
  await select.first().selectOption("0");
  await text("Вывод");
  await text("1:1");
  await text("720");
  await loc("#fps6").selectOption("60");
  await length(1);
  await exportFile("square", "mp4", 1, 60, 720, 720);
  await text("4:3");
  await snap("ratio43");
  await loc(".inspect6 input[type=number]").first().fill("640");
  await loc(".inspect6 input[type=number]").last().fill("480");
  await loc("#format6").selectOption("png");
  await click("#export6");
  await page.waitForTimeout(1000);
  const png = fs.readFileSync(path.join(target, "frame.png"));
  assert.equal(png.readUInt32BE(16), 640);
  assert.equal(png.readUInt32BE(20), 480);
  await loc(".top6 select").selectOption("Тест");
  await page.waitForTimeout(500);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(900, 600),
  );
  await snap("narrow");
  await app.close();
  await launch(true);
  await loc(".top6")
    .getByText(/Нет FFmpeg/)
    .waitFor();
  assert.equal(await loc(".strip6 button").count(), 30);
  assert.equal(+(await loc("#length6").inputValue()), 18);
  await snap("no-ffmpeg");
  await loc(".top6")
    .getByText(/Нет FFmpeg/)
    .click();
  await loc("#export6").getByText(/PNG/).waitFor();
  console.log("DRAFT RESTART AND NO FFMPEG PASS");
  const begin = Date.now();
  await page.evaluate(async () => {
    const db = await new Promise((ok) => {
      const r = indexedDB.open("ark-studio");
      r.onsuccess = () => ok(r.result);
    });
    const tx = db.transaction("films", "readwrite"),
      store = tx.objectStore("films"),
      q = store.get("Тест");
    q.onsuccess = () =>
      store.put(
        { ...q.result, clips: Array(34).fill(q.result.clips).flat() },
        "auto:1",
      );
    await new Promise((ok) => (tx.oncomplete = ok));
    db.close();
  });
  await page.keyboard.press("Alt+1");
  await page.keyboard.press("Alt+4");
  await page.waitForFunction(
    () => document.querySelectorAll(".strip6 button").length === 1020,
  );
  console.log("1020 clips ms", Date.now() - begin);
  await loc(".strip6 button").last().click();
  await snap("large");
  await text("Без дублей");
  await page.waitForFunction(
    () => document.querySelectorAll(".strip6 button").length === 30,
  );
  console.log("LARGE PASS");
}
