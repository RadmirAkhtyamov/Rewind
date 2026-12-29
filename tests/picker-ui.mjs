import { orbit } from "./pickerFixture.mjs";
import { defaults } from "../src/visual.ts";
import { matcher } from "../src/picker/match.ts";
import { fit, project } from "../src/picker/geometry.ts";
import { DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";
import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const { root, profile, id, version, origin, close } = await orbit();
console.log(root);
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
const run = (r) => page.evaluate((q) => window.ark.run(q), r);
const wait = (ms) => page.waitForTimeout(ms);
async function snap(name, move = true) {
  if (move) await page.mouse.move(2, 2);
  await wait(350);
  await page.screenshot({ path: path.join(root, name + ".png") });
  console.log(name);
}
const frames = [];
async function record() {
  if (!process.env.RECORD) return;
  const client = await page.context().newCDPSession(page);
  client.on("Page.screencastFrame", ({ sessionId, data }) => {
    void client.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    if (frames.length > 750) return;
    const file = "frame" + frames.length + ".jpg";
    fs.writeFileSync(path.join(root, file), Buffer.from(data, "base64"));
    frames.push([file, Date.now()]);
  });
  await client.send("Page.startScreencast", {
    format: "jpeg",
    quality: 86,
    everyNthFrame: 2,
    maxWidth: 1600,
    maxHeight: 1000,
  });
  return async () => {
    await client.send("Page.stopScreencast");
    fs.writeFileSync(
      path.join(root, "video.txt"),
      frames
        .map(
          ([file, time], i) =>
            "file " +
            file +
            "\nduration " +
            ((frames[i + 1]?.[1] || time + 1300) - time) / 1000,
        )
        .join("\n") +
        "\nfile " +
        frames.at(-1)[0],
    );
    const ff = spawnSync(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-i",
        "video.txt",
        "-vf",
        "scale=1366:768:force_original_aspect_ratio=decrease,pad=1366:768:(ow-iw)/2:(oh-ih)/2,fps=24,format=yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "19",
        "demo.mp4",
      ],
      { cwd: root },
    );
    assert.equal(ff.status, 0, String(ff.stderr));
  };
}
try {
  await $(".card").waitFor();
  const shots = [];
  for (const n of [1, 2, 3, 4]) {
    await version(n);
    await run({
      op: "configure",
      id,
      config: { ...defaults, auto: true, origin, elements: n !== 4, delay: 0 },
    });
    await run({
      op: "snapshot",
      id,
      label: [
        "",
        "Исходный дизайн",
        "Компактная панель",
        "Профиль и уведомления",
        "Без структуры",
      ][n],
    });
    let data;
    for (let retry = 0; retry < 140; retry++) {
      await wait(100);
      data = await run({ op: "visual", id });
      if (data.status !== "queued") break;
    }
    console.log(n, data.status, data.frames.length);
    assert.equal(data.status, "ready");
    const f = data.frames[0],
      s = await run({ op: "elements", frame: f.id });
    shots.push(f);
    if (n === 4) {
      assert.equal(s.layout, undefined);
      break;
    }
    assert.ok(s.layout);
    assert.equal(s.layout.nodes.filter((n) => n.tag === "article").length, 3);
    const idx = await page.evaluate(
      (ref) => window.ark.ai({ op: "index", ref, priority: "", force: false }),
      { id, shot: f.shot },
    );
    const match = matcher(idx, s);
    for (const [tag, name] of [
      ["aside", "Sidebar"],
      ["nav", "Navigation"],
      ["main", "App"],
      ["article", "Card"],
      ["section", "Workspace"],
    ]) {
      const node = s.layout.nodes.find((n) => n.tag === tag);
      assert.ok(node, JSON.stringify(s.layout).slice(0, 500));
      const c = match(node)[0];
      console.log(tag, c?.name, c?.confidence);
      assert.equal(c?.name, name);
    }
  }
  close();
  const db = new DatabaseSync(path.join(profile, "vault", "visual.sqlite"), {
    readOnly: true,
  });
  console.log(
    db
      .prepare(
        "select id,length(png) png,length(data) bytes from frames join images using(hash) left join geometry on frame=id left join layouts using(digest)",
      )
      .all(),
  );
  db.close();
  await resize(1366, 768);
  await click(".card");
  await click(".modes button:nth-child(2)");
  const point = (n) =>
    $(".film button")
      .filter({ hasText: "#" + n })
      .first()
      .click();
  const stop = await record();
  await point(1);
  await wait(600);
  await press("Control+Shift+C");
  await $(".pickLayer").waitFor();
  const box = async () => fit(shots[0], await $(".pickLayer").boundingBox());
  async function aim(x, y) {
    const r = project({ x, y, width: 1, height: 1 }, shots[0], await box());
    await page.mouse.move(r.x, r.y, { steps: 10 });
    return r;
  }
  const sidebar = async () => {
    const p = await aim(55, 510);
    await page.mouse.click(p.x, p.y);
    await $(".pickPanel .pickTrace").waitFor();
  };
  await aim(55, 510);
  await page.locator(".pickTip").waitFor();
  await snap("01", false);
  await aim(436, 241);
  await snap("03", false);
  await sidebar();
  await snap("04");
  const selected = await $(".locked").first().boundingBox();
  const expected = project(
    { x: 22, y: 22, width: 288, height: 724 },
    shots[0],
    await box(),
  );
  for (const k in expected) assert.ok(Math.abs(selected[k] - expected[k]) < 1);
  await press("ArrowDown");
  await press("ArrowUp");
  await page.keyboard.down("Control");
  const extra = await aim(720, 240);
  await page.mouse.click(extra.x, extra.y);
  await page.keyboard.up("Control");
  assert.ok((await $(".locked").count()) >= 2);
  await sidebar();
  await click(".pickOpen");
  await wait(900);
  await snap("source");
  await click(".modes button:nth-child(2)");
  await click(".pickToggle");
  await sidebar();
  await click(".pickTrace");
  await $(".pickHistory button").nth(2).waitFor();
  await $(".pickHistory").evaluate((x) =>
    x.scrollIntoView({ block: "center" }),
  );
  await snap("07");
  await $(".pickTools select").first().selectOption("3");
  await click(".pickCompare");
  await snap("08");
  assert.ok(await $(".cropSpace").count());
  for (const mode of ["split", "overlay", "slider"])
    await click("dialog [data-mode=" + mode + "]");
  await press("Escape");
  await click(".pickAI");
  await $(".builderDock textarea").waitFor();
  const note = await $(".builderDock textarea").inputValue();
  const task =
    "Верни дизайн боковой панели из первой версии, сохрани новые пункты меню, текущую навигацию и функциональность третьей версии.";
  await $(".builderDock textarea").fill(task + "\n" + note);
  await snap("12");
  await click(".makePrompt");
  await $(".aiPreview").waitFor();
  const file = path.join(root, "picker-context.md");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ filePath: file, canceled: false });
  }, file);
  await click(".aiExport");
  await page.waitForFunction(
    () =>
      document.querySelector(".aiPreview [role=status]")?.textContent ===
      "Готово",
  );
  const text = fs.readFileSync(file, "utf8");
  for (const part of [
    task,
    "HIGH",
    "Account.tsx",
    "Navigation.tsx",
    "Sidebar.module.css",
    "288",
    "232",
  ])
    assert.ok(text.includes(part), part);
  await snap("export");
  if (stop) await stop();
  await click(".modes button:nth-child(2)");
  await point(1);
  await wait(250);
  if (!(await $(".pickLayer").count())) await click(".pickToggle");
  await sidebar();
  await theme("en", "dark");
  await snap("02");
  await theme("ru", "light");
  await resize(1920, 1080);
  await $(".pickTools").evaluate((el) =>
    el.scrollIntoView({ block: "nearest" }),
  );
  await snap("05");
  await $(".pickPanel details").nth(1).locator("summary").click();
  await $(".pickPanel pre").evaluate((x) =>
    x.scrollIntoView({ block: "center" }),
  );
  await snap("09");
  const p = await aim(140, 184);
  await page.mouse.click(p.x, p.y);
  await snap("06");
  const other = await aim(1240, 56);
  await page.mouse.click(other.x, other.y);
  await snap("10");
  await click(".manualLink");
  await $(".manualPicker input").fill("Workspace");
  await $(".manualPicker>div button")
    .filter({ hasText: "Workspace" })
    .last()
    .click();
  await snap("11");
  await click(".manualPicker .primary");
  await page.getByText("MANUAL", { exact: true }).waitFor();
  await click(".pickActions button:last-child");
  await sidebar();
  await resize(900, 600);
  await snap("14");
  assert.ok(await $(".pickDock").isVisible());
  await resize(2560, 1440);
  await snap("large");
  await resize(1366, 768);
  await click(".pickToggle");
  await press("Control+k");
  await $(".commands input").fill("Выбрать элемент");
  await press("Enter");
  await $(".pickLayer").waitFor();
  await sidebar();
  await press("f");
  await page.waitForFunction(() => !!document.fullscreenElement);
  await wait(350);
  assert.ok(await $(".pickPanel").isVisible());
  await press("f");
  await page.waitForFunction(() => !document.fullscreenElement);
  await wait(300);
  for (const zoom of [0.5, 0.75, 1, 1.25, 1.5, 2]) {
    await click(".pickToggle");
    await page.evaluate(
      (zoom) =>
        localStorage.setItem(
          "ark.stage.1",
          JSON.stringify({ x: 20, y: -10, zoom }),
        ),
      zoom,
    );
    await click(".pickToggle");
    await $(".pickLayer").waitFor();
    await wait(240);
    const r = await $(".viewport img").first().boundingBox();
    const frame = fit(shots[0], r);
    const vp = await $(".viewport").first().boundingBox();
    const x = vp.x + vp.width / 2,
      y = vp.y + vp.height / 2;
    await page.mouse.click(x, y);
    await $(".locked").first().waitFor();
    const box = await $(".locked").first().boundingBox();
    assert.ok(
      x >= box.x - 1 &&
        x <= box.x + box.width + 1 &&
        y >= box.y - 1 &&
        y <= box.y + box.height + 1,
    );
    const metadata = await run({ op: "elements", frame: shots[0].id });
    const { spatial, pointer } = await import("../src/picker/geometry.ts");
    const point = pointer(x, y, frame, metadata.layout);
    const expected = project(
      spatial(metadata.layout)(point.x, point.y)[0].rects[0],
      metadata.layout,
      frame,
    );
    for (const k in expected)
      assert.ok(
        Math.abs(box[k] - expected[k]) < 1,
        "overlay mismatch " + zoom + " " + k,
      );
    assert.ok(Math.abs(r.width / vp.width - zoom) < 0.01);
    console.log("zoom", zoom);
  }
  await point(4);
  await wait(450);
  await snap("13");
  const v = await box();
  await page.mouse.move(v.x + 30, v.y + 20);
  await page.mouse.down();
  await page.mouse.move(v.x + 100, v.y + 160, { steps: 10 });
  await page.mouse.up();
  await click(".manualLink");
  await $(".manualPicker input").fill("Sidebar");
  await $(".manualPicker>div button").last().click();
  await click(".manualPicker .primary");
  await page.getByText("MANUAL", { exact: true }).waitFor();
  await point(1);
  await $(".pickGuide").waitFor();
  await point(4);
  await click(".pickRegion");
  await page.getByText("MANUAL", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PICKER PASS");
} catch (e) {
  console.log(errors);
  await snap("failure");
  throw e;
} finally {
  close();
  await app.close();
}
