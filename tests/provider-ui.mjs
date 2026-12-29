import { orbit } from "./pickerFixture.mjs";
import { defaults } from "../src/visual.ts";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { fit, project } from "../src/picker/geometry.ts";
import { DatabaseSync } from "node:sqlite";

import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const { root, profile, id, version, origin, close } = await orbit();
console.log(root);
const executablePath = process.env.DEV
  ? path.resolve("node_modules/electron/dist/electron.exe")
  : path.resolve(fs.readFileSync("release/latest.txt", "utf8").trim());
const appLogs = [];
async function launch() {
  const instance = await _electron.launch({
    executablePath,
    args: [
      ...(process.env.DEV ? [process.cwd()] : []),
      "--user-data-dir=" + path.join(root, "profile"),
    ],
  });
  for (const stream of [instance.process().stdout, instance.process().stderr]) {
    const chunks = [];
    appLogs.push(chunks);
    stream.on("data", (chunk) => chunks.push(chunk));
  }
  return instance;
}
const begin = Date.now();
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

const secret = randomUUID(),
  post = [],
  calls = [],
  provider = (a) => page.evaluate((a) => window.ark.provider(a), a);
let bad = false,
  first = 0;
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString();
  calls.push(req.method);
  if (req.url === "/api/tags") {
    assert.equal(body, "");
    assert.ok(!req.headers.authorization);
    res.end(
      JSON.stringify({
        models: [
          {
            name: "orbit-fixture:local",
            details: {
              family: "Orbit • mock",
              parameter_size: "test",
              quantization_level: "test",
            },
          },
        ],
      }),
    );
    return;
  }
  assert.ok(req.headers.authorization === "Bearer " + secret);
  if (bad) {
    res.writeHead(401);
    res.end(secret);
    return;
  }
  if (req.method === "GET") {
    assert.equal(body, "");
    res.end(
      JSON.stringify({ data: [{ id: "orbit-test" }, { id: "orbit-layout" }] }),
    );
    return;
  }
  post.push(body);
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const send = (data) => res.write("data: " + JSON.stringify(data) + "\n\n");
  for (const part of [
    "## Тестовый ответ · Orbit\n\n",
    "Локальный тестовый сервер. Ответ подготовлен для проверки интерфейса.\n\n",
    "- Сохраните Account и Navigation из версии 3.\n",
    "- Верните ширину и фон панели из версии 1.\n\n",
    "\x60\x60\x60css\n.rail { width: 288px; background: #20213f; color: #f8f7ff; }\n\x60\x60\x60\n",
    "\n| Свойство | Было | Стало |\n| --- | --- | --- |\n| Ширина | 232px | 288px |\n",
    "\nПроверьте компактный режим и навигацию.\n",
    "\nПроверка изоляции · <img src='https://invalid.invalid'> <script>throw 1</script>",
  ]) {
    send({
      choices: [
        { delta: { content: part, reasoning_content: "hidden sentinel" } },
      ],
    });
    await new Promise((r) => setTimeout(r, 330));
  }
  send({
    choices: [],
    usage: {
      prompt_tokens: 1200,
      completion_tokens: 150,
      prompt_tokens_details: { cached_tokens: 100 },
    },
  });
  res.end("data: [DONE]\n\n");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const tab = (n) => click("[data-pv='" + n + "']");
const state = async () => (await provider({ op: "state" })).state;
try {
  await $(".card").waitFor();
  console.log("startup ms", Date.now() - begin);
  await resize(1366, 768);
  await click("aside button[title=Настройки]");
  await click(".settingsPage nav button:last-child");
  await $(".pvPolicy").selectOption("local");
  await wait(250);
  await click(".pvAdd");
  await snap("04");
  await $(".pvKind").selectOption("custom");
  await $(".pvName").fill("Orbit · тестовый сервер");
  await $(".pvBase").fill("http://127.0.0.1:" + server.address().port + "/v1");
  await $(".pvModel").fill("orbit-test");
  await snap("07");
  await $("dialog input[type=password]").fill(secret);
  await click(".pvSave");
  await $(".pvTest").waitFor();
  const active = (await state()).connections[0];
  console.log("credential", active.key);
  assert.equal(active.key, "os");
  assert.ok(!(await page.content()).includes(secret));
  assert.ok(!JSON.stringify(await state()).includes(secret));
  assert.equal(calls.length, 0);
  await click(".pvTest");
  await page.getByText("Подключён", { exact: true }).first().waitFor();
  await snap("03");
  await tab(2);
  await click(".pvSettings .pvRow .primary");
  await wait(350);
  await snap("05");

  await tab(0);
  await snap("01");
  await theme("ru", "dark");
  await snap("02");
  await theme("ru", "light");
  await tab(1);
  await click(".pvAdd");
  await $(".pvKind").selectOption("ollama");
  await $(".pvName").fill("Ollama · тестовый сервер");
  await $(".pvBase").fill("http://127.0.0.1:" + server.address().port);
  await $(".pvModel").fill("orbit-fixture:local");
  await click(".pvSave");
  await $(".pvTest").nth(1).click();
  await page.getByText("Подключён", { exact: true }).nth(1).waitFor();
  await tab(2);
  await resize(1920, 1080);
  await snap("06");
  await resize(1366, 768);
  await tab(6);
  await snap("13");
  await tab(4);
  await $(".pvSettings input[type=checkbox]").last().check();
  await wait(300);
  await resize(900, 600);
  await tab(0);
  await snap("16");
  await resize(1920, 1080);
  await theme("en", "dark");
  await tab(3);
  await snap("generation");
  await resize(2560, 1440);
  await snap("large");
  await theme("ru", "light");
  await resize(1366, 768);
  await click("aside button:first-of-type");
  await $(".card").first().waitFor();
  const shots = [];
  for (const n of [1, 2, 3]) {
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
  }
  close();
  await click(".card");
  await click(".modes button:nth-child(2)");
  const point = (n) =>
    $(".film button")
      .filter({ hasText: "#" + n })
      .first()
      .click();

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

  await sidebar();
  await click(".pickTrace");
  await $(".pickHistory button").nth(2).waitFor();
  await $(".pickTools select").first().selectOption("3");
  await click(".pickCompare");
  await $(".cropSpace").first().waitFor();
  await snap("sidebar");
  await press("Escape");
  await click(".pickAI");
  await $(".builderDock textarea").waitFor();
  await click(".makePrompt");
  await $(".aiPreview").waitFor();
  await snap("09");
  await click(".openProvider");
  await $(".pvTarget").waitFor();
  await $(".pvWorkspace textarea").fill(
    "Сохрани навигацию и блок профиля из версии 3.",
  );
  await snap("08");
  await $(".pvWorkspace textarea").fill(
    "Сохрани навигацию из версии 3.\ntoken=privateValue\nD:\\SecretDir\\private.txt",
  );
  const start = Date.now();
  await click(".pvReview");
  await $(".pvConsent").waitFor();
  console.log("review ms", Date.now() - start);

  const body = await $(".pvConsent pre").textContent();
  assert.match(body, /Sidebar.module.css/);
  assert.match(body, /288/);
  assert.match(body, /232/);
  assert.ok(!body.includes("privateValue") && !body.includes("SecretDir"));
  assert.deepEqual(calls, ["GET", "GET"]);
  await click(".pvConsent button:first-of-type");
  await $(".pvWorkspace textarea").fill(
    "Сохрани навигацию и блок профиля из версии 3.",
  );
  await click(".pvReview");
  const finalBody = await $(".pvConsent pre").textContent();
  await snap("10");
  const now = Date.now();
  await click(".pvSend");
  await $(".pvMarkdown h4").waitFor();
  first = Date.now() - now;
  await $(".pvSnippet").waitFor();
  await snap("11");
  await $(".pvExport").waitFor();
  assert.equal(post[0], finalBody);
  assert.equal(await $(".pvMarkdown img,.pvMarkdown script").count(), 0);
  assert.ok(
    !(await $(".pvMarkdown").textContent()).includes("hidden sentinel"),
  );
  await app.evaluate(({ clipboard }) => {
    clipboard.writeText = (text) => {
      globalThis.testCopied = text;
    };
  });
  await click(".pvSnippet");
  await wait(150);
  const clipboard = await app.evaluate(() => globalThis.testCopied);
  assert.match(clipboard, /width: 288px/);
  const file = path.join(root, "response.md");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ filePath: file, canceled: false });
  }, file);
  await click(".pvExport");
  await wait(400);
  const exported = fs.readFileSync(file, "utf8");
  assert.ok(exported.includes(clipboard));
  assert.ok(!exported.includes(secret));
  console.log(
    "first ms",
    first,
    "request B",
    Buffer.byteLength(finalBody),
    "export B",
    fs.statSync(file).size,
  );
  await click(".pvOpenSettings");
  await tab(5);
  await snap("12");
  await tab(7);
  await snap("14");
  const u = (await state()).usage[0];
  assert.equal(u.input, 1200);
  assert.equal(u.output, 150);
  assert.ok(u.hasText && !u.hasBody);
  console.log("elapsed ms", u.ms);
  await press("Escape");
  await wait(350);
  bad = true;
  await click(".pvReview");
  await click(".pvSend");
  await $(".pvWorkspace .pvError").first().waitFor();
  await snap("15");
  assert.ok(!(await page.content()).includes(secret));
  bad = false;
  await click(".pvReview");
  await click(".pvSend");
  await $(".pvMarkdown h4").waitFor();
  await click(".pvCancel");
  await wait(600);
  assert.equal((await state()).usage[0].status, "cancel");
  assert.equal(
    (await provider({ op: "send", token: randomUUID() })).error,
    "changed",
  );
  assert.deepEqual(errors, []);
  const mem = await app.evaluate(({ app }) =>
    app.getAppMetrics().map((m) => [m.type, m.memory.workingSetSize]),
  );
  console.log("working set KiB", mem);
  await app.close();
  app = await launch();
  page = await app.firstWindow();
  await $(".card")
    .first()
    .waitFor({ state: "attached", timeout: 4000 })
    .catch(() => {});
  const restored = await state();
  assert.ok(restored.usage.length === 3 && restored.prefs.active === active.id);
  assert.equal(
    (await provider({ op: "discover", id: active.id })).error,
    undefined,
  );
  const db = new DatabaseSync(path.join(profile, "providers.sqlite"), {
    readOnly: true,
  });
  assert.ok(db.prepare("SELECT length(cipher) n FROM connections").get().n > 0);
  assert.ok(
    !fs.readFileSync(path.join(profile, "providers.sqlite")).includes(secret),
  );
  await provider({
    op: "configure",
    config: restored.connections[0],
    forget: true,
  });
  assert.equal(db.prepare("SELECT cipher FROM connections").get().cipher, null);
  const before = calls.length;
  await provider({ op: "prefs", prefs: { ...restored.prefs, policy: "off" } });
  assert.equal(
    (await provider({ op: "discover", id: active.id })).error,
    "policy",
  );
  assert.equal(calls.length, before);
  await provider({ op: "star", id: u.id });
  assert.ok((await state()).usage.find((x) => x.id === u.id).favorite);
  assert.ok(
    (await provider({ op: "detail", id: u.id })).text.includes("Orbit"),
  );
  await provider({ op: "delete", id: u.id });
  assert.equal((await state()).usage.length, 2);
  await provider({ op: "clear" });
  assert.equal((await state()).usage.length, 0);
  await provider({ op: "remove", id: active.id });
  assert.equal((await state()).connections.length, 1);
  db.close();
} catch (e) {
  console.log(errors);
  await snap("failure").catch(() => {});
  throw e;
} finally {
  server.closeAllConnections();
  server.close();
  close();
  await app.close();
}
for (const chunks of appLogs) {
  assert.ok(!Buffer.concat(chunks).includes(secret), "API key in Electron log");
}
assert.ok(
  !errors.some((error) => error.includes(secret)),
  "API key in page error",
);
console.log("PROVIDER PASS");
