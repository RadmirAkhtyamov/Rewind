import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { Engine } from "../src/main/engine.ts";
import { setTimeout as wait } from "node:timers/promises";
const root = fs.mkdtempSync(path.resolve(".test-perf-")),
  exe = path.resolve(fs.readFileSync("release/latest.txt", "utf8").trim());
console.log(root, exe);
const now = () => performance.now();
const ms = (t) => Math.round((now() - t) * 10) / 10;
async function start(dir) {
  const t = now();
  const app = await _electron.launch({
    executablePath: exe,
    args: ["--user-data-dir=" + dir],
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(90000);
  await page.locator("aside").waitFor();
  console.log("start", ms(t));
  return { app, page };
}
async function metrics(app, mode) {
  const sample = () =>
    app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .reduce(
          (a, p) => [
            a[0] + p.memory.workingSetSize / 1024,
            a[1] + Math.max(0, p.cpu.percentCPUUsage),
          ],
          [0, 0],
        ),
    );
  await wait(1500);
  await sample();
  const samples = [];
  for (let n = 0; n < 4; n++) {
    await wait(1000);
    samples.push(await sample());
  }
  console.log(
    mode,
    [0, 1].map(
      (i) =>
        +(samples.reduce((a, b) => a + b[i], 0) / samples.length).toFixed(2),
    ),
  );
}
const profile = path.join(root, "profile");
let { app, page } = await start(profile);
try {
  await page.screenshot({ path: path.join(root, "first.png") });
  await metrics(app, "idle");
} finally {
  await app.close();
}
({ app, page } = await start(profile));
try {
  const dir = path.join(
    root,
    "Студия разработки визуальных интерфейсов — очень длинное имя проекта для проверки переноса заголовка",
  );
  fs.mkdirSync(dir);
  for (let i = 0; i < 1000; i++)
    fs.writeFileSync(path.join(dir, i + ".ts"), "export const version=" + i);
  await app.evaluate(
    ({ dialog }, dir) =>
      (dialog.showOpenDialog = async () => ({ filePaths: [dir] })),
    dir,
  );
  await page.getByText("Добавить проект", { exact: true }).click();
  await page.locator("pre").first().waitFor();
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(900, 600),
  );
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(root, "long.png") });
  const beforeTree = now();
  await page.locator(".modes button").first().click();
  await page.locator(".treeView [role=treeitem]").nth(5).waitFor();
  const treeTime = ms(beforeTree);
  console.log(
    "Explorer 1000",
    treeTime,
    "nodes",
    await page.locator(".treeView button").count(),
  );
  await page.keyboard.press("Alt+1");
  const timer = setInterval(
    () => fs.writeFileSync(path.join(dir, "0.ts"), String(Date.now())),
    350,
  );
  try {
    await metrics(app, "watch1000");
  } finally {
    clearInterval(timer);
  }
} finally {
  await app.close();
}
if (process.env.STARTUP_ONLY) process.exit(0);
const v = path.join(root, "scale"),
  engine = new Engine(v);
const median = (fn) => {
  const a = [];
  for (let i = 0; i < 7; i++) {
    const t = now();
    fn();
    a.push(ms(t));
  }
  return a.sort((a, b) => a - b)[3];
};
const used = () => engine.run({ op: "list" }).used;
for (const n of [100, 1000, 10000, 50000]) {
  const dir = path.join(root, "repo" + n);
  fs.mkdirSync(dir);
  for (let i = 0; i < n; i++) {
    const part = path.join(dir, "src" + Math.floor(i / 250));
    if (!(i % 250)) fs.mkdirSync(part);
    fs.writeFileSync(
      path.join(part, i + ".ts"),
      "export const n = " + i + ";\n",
    );
  }
  const id = engine.run({ op: "add", path: dir }),
    before = used();
  let t = now();
  engine.capture(id, "first");
  const initial = ms(t),
    size = used() - before;
  let x = 0;
  const delta = median(() => {
    fs.writeFileSync(path.join(dir, "src0", "0.ts"), "let x=" + x++);
    engine.capture(id, "", true, new Set(["src0/0.ts"]));
  });
  console.log(
    "tree worker ms",
    n,
    median(() => engine.run({ op: "tree", id, shot: 0, dir: "src0" })),
    median(() => engine.run({ op: "tree", id, shot: 0, dir: "", deep: true })),
  );
  console.log(
    "files",
    n,
    initial,
    delta,
    size,
    used() - size - before,
    median(() => engine.run({ op: "list" })),
  );
}
engine.db.close();
for (const n of [100, 1000, 5000]) {
  const dir = path.join(root, "history" + n),
    user = path.join(root, "user" + n);
  fs.mkdirSync(dir);
  const e = new Engine(path.join(user, "vault"));
  const id = e.run({ op: "add", path: dir });
  e.run({ op: "active", id });
  const t = now();
  for (let i = 1; i <= n; i++) {
    fs.writeFileSync(path.join(dir, "app.ts"), "export const count = " + i);
    e.capture(id, "Revision " + i);
  }
  console.log("history", n, ms(t), e.run({ op: "list" }).used);
  e.db.close();
  ({ app, page } = await start(user));
  try {
    const card = page.locator(".card").first();
    await card.waitFor();
    let a = now();
    await card.click();
    await page
      .locator(".added")
      .getByText("export const count = " + n, { exact: true })
      .first()
      .waitFor();
    const open = ms(a);
    await page.waitForTimeout(500);
    a = now();
    await page
      .getByLabel(/Compare with|Сравнить с/)
      .first()
      .selectOption("1");
    await page
      .locator(".removed")
      .getByText("export const count = 1", { exact: true })
      .first()
      .waitFor();
    console.log(
      "Timeline",
      n,
      open,
      ms(a),
      await page.locator(".track button").count(),
    );
    if (n === 5000) {
      const reel = page.locator(".track");
      for (const [pos, label] of [
        [0, "Revision 1"],
        [0.5, "Revision 2500"],
        [1, "Revision 5000"],
      ]) {
        await reel.evaluate(
          (el, p) => (el.scrollLeft = p * (el.scrollWidth - el.clientWidth)),
          pos,
        );
        const begin = now();
        await reel.getByText(label, { exact: true }).click({ timeout: 5000 });
        await reel
          .locator(".selected")
          .getByText(label, { exact: true })
          .waitFor({ timeout: 5000 });
        console.log("Select", label, ms(begin));
      }
      console.log("Virtual navigation PASS");
    }
  } catch (err) {
    process.exitCode = 1;
    console.log(String(err).slice(0, 200));
    await page.screenshot({ path: path.join(root, n + ".png") });
  } finally {
    await app.close();
  }
}
