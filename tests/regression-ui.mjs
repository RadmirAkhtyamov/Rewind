import { _electron } from "playwright";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { Engine } from "../src/main/engine.ts";
import { defaults } from "../src/visual.ts";

const dir = fs.mkdtempSync(path.resolve(".test-regression-"));
const root = path.join(dir, "regression-fixture");
const profile = path.join(dir, "profile");
const missingProfile = path.join(dir, "profile-missing-baseline");
const dev = process.env.DEV_REGRESSION === "1";
const executablePath = path.resolve(
  dev
    ? "node_modules/electron/dist/electron.exe"
    : (process.argv[2] ?? fs.readFileSync("release/latest.txt", "utf8").trim()),
);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const keyboardValue = "ark-typed-private-71842";
const formValue = "ark-fixture-form-private-12083";
const personalCookie = "personal-profile-private";
const recordingCookie = "recording-session-private";
const scenarioName = "Панель · раскрытие сводки";
const timing = {};
console.log(dir);
console.log("EXE", executablePath);
console.log("Profile", profile);
fs.mkdirSync(root);
const source = path.join(root, "fixture.ts");
fs.writeFileSync(source, 'export const fixture = "Regression";\n');
const initialDigest = hash(fs.readFileSync(source));

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
}
let outside = 0;
const foreign = http.createServer((_request, response) => {
  outside++;
  response.end("outside");
});
await listen(foreign);
const external = "http://127.0.0.1:" + foreign.address().port;
let mode = "record";
const requests = [];
const html = (route) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Release console</title>
<style>
*{box-sizing:border-box} body{margin:0;background:#e8edf5;font:16px system-ui;color:#162338}
header{background:#152543;color:white;padding:22px 40px;font-weight:650}
main{width:min(620px,90%);margin:38px auto;background:#fff;padding:24px;border-radius:12px}
h1{margin-top:0} a,button{display:inline-block;background:#295abb;color:white;border:0;border-radius:6px;padding:12px 18px;font:inherit;cursor:pointer}
input{display:block;width:220px;margin:10px 0 20px} aside{margin:20px 0 0;padding:24px;border-radius:8px;
background:${mode === "visual" ? "#ffcc94" : "#b9e8d0"}}
</style>
<header>Release console</header><main>${
  route === "/start"
    ? '<h1>Overview</h1><a id="open-panel" href="/panel">Open panel</a>'
    : `<h1>Checks</h1>
    <input id="private-field" aria-label="Private field" value="${mode === "record" ? formValue : "other-fixture-value"}">
    ${mode === "missing" ? "" : '<button data-testid="toggle">Show summary</button>'}
    ${mode === "ambiguous" ? '<button data-testid="toggle" hidden>Duplicate</button>' : ""}
    <aside data-testid="summary" hidden><strong>Summary ready</strong><p>Four checks were evaluated.</p></aside>
    <script>
      document.querySelector("button")?.addEventListener("click", () => {
        fetch("/click?case=${mode}");
        history.pushState({}, "", "/panel/summary");
        ${mode === "broken" ? "" : 'document.querySelector("aside").hidden = false;'}
      });
      fetch("${external}/script").catch(() => {});
    </script><img src="${external}/request" hidden>`
}</main></html>`;
const server = http.createServer((request, response) => {
  requests.push({
    mode,
    route: request.url,
    cookie: request.headers.cookie ?? "",
  });
  if (request.url === "/start" && mode === "timeout") return;
  if (request.url === "/start" && mode === "http-error") {
    response.writeHead(503).end();
    return;
  }
  if (request.url === "/panel" && mode === "origin") {
    response.writeHead(302, { Location: external + "/redirect" }).end();
    return;
  }
  if (request.url === "/start" && mode === "record")
    response.setHeader(
      "Set-Cookie",
      "ark_regression=" + recordingCookie + "; Path=/",
    );
  if (request.url.startsWith("/click") || request.url === "/favicon.ico") {
    response.writeHead(204).end();
    return;
  }
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(html(request.url));
});
await listen(server);
const origin = "http://127.0.0.1:" + server.address().port;
const fixture = new Engine(path.join(profile, "vault"));
const project = fixture.run({ op: "add", path: root });
fixture.run({
  op: "configure",
  id: project,
  config: {
    ...defaults,
    origin,
    routes: ["/start", "/panel"],
    devices: ["Custom"],
    width: 800,
    height: 600,
  },
});
fixture.run({ op: "active", id: project });
fixture.db.close();

let app, page;
async function launch(data = profile) {
  app = await _electron.launch({
    executablePath,
    args: [...(dev ? ["."] : []), "--user-data-dir=" + data],
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => console.error("Page error", error));
  await page.locator(".card").filter({ hasText: "regression-fixture" }).click();
  await openRegression();
}
async function openRegression() {
  const more = page.getByRole("button", { name: /^(Дополнительно|More)$/ });
  await more.click();
  await page.getByRole("button", { name: /^(Регрессия|Regression)$/ }).click();
  await page.locator(".regression h1").waitFor();
}
const button = (name) => page.getByRole("button", { name, exact: true });
const rows = () => page.locator(".regReport .regSteps li");
const state = () =>
  page.evaluate(
    (project) => window.ark.regression({ op: "state", project }),
    project,
  );
async function until(get, test, timeout = 10000) {
  const end = Date.now() + timeout;
  let value;
  while (Date.now() < end) {
    value = await get();
    if (test(value)) return value;
    await wait(50);
  }
  throw Error("Unexpected state: " + JSON.stringify(value));
}
async function replay(next, outcome, step, reason) {
  mode = next;
  const previous = (await state()).report;
  const start = performance.now();
  await button("Повторить сценарий").click();
  const now = await until(
    state,
    (value) =>
      value.mode === "idle" && value.report && value.report !== previous,
  );
  await page
    .locator(".regReport h2")
    .filter({ hasText: "#" + now.report })
    .waitFor();
  if (next === "unchanged") timing.replayMs = performance.now() - start;
  assert.equal(
    await page.locator(".regReport > .regOutcome").getAttribute("data-outcome"),
    outcome,
  );
  if (step !== undefined) {
    const candidates = Array.isArray(step) ? step : [step];
    const reasons = await Promise.all(
      candidates.map((index) => rows().nth(index).getAttribute("data-reason")),
    );
    assert.ok(reasons.includes(reason), JSON.stringify({ reasons, reason }));
  }
  const report = await page.evaluate(
    ({ project, report }) =>
      window.ark.regression({ op: "report", project, report }),
    { project, report: now.report },
  );
  assert.equal(
    await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
    1,
  );
  console.log(
    next,
    report.outcome,
    report.duration + "ms",
    report.checks.map((check) => check.reason ?? check.outcome).join(", "),
  );
  return report;
}
async function exportReport(name) {
  const file = path.join(dir, name);
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, file);
  const start = performance.now();
  await button("Экспорт отчёта").click();
  await page.getByText("Отчёт сохранён", { exact: true }).waitFor();
  if (name === "regression-visual-report.json") {
    timing.exportMs = performance.now() - start;
    timing.exportBytes = fs.statSync(file).size;
  }
  const contents = fs.readFileSync(file, "utf8");
  for (const secret of [
    keyboardValue,
    formValue,
    personalCookie,
    recordingCookie,
    "Four checks were evaluated.",
  ])
    assert.ok(!contents.includes(secret), "Report contained prohibited text");
  console.log("UI export", file, hash(contents));
  return JSON.parse(contents);
}

try {
  await launch();
  await app.evaluate(
    ({ session }, { origin, personalCookie }) =>
      session.defaultSession.cookies.set({
        url: origin,
        name: "personal",
        value: personalCookie,
      }),
    { origin, personalCookie },
  );
  const child = app.waitForEvent("window");
  const recordStart = performance.now();
  await button("Начать запись").click();
  const recording = await Promise.race([
    child,
    until(state, (s) => s.mode === "idle" && !!s.reason, 10000).then((s) => {
      throw Error(JSON.stringify(s));
    }),
  ]);
  recording.setDefaultTimeout(6500);
  const started = await until(
    state,
    (s) =>
      (s.steps?.[0]?.kind === "open" && !s.pending) ||
      (s.mode === "idle" && !!s.reason),
  );
  assert.equal(started.mode, "recording", JSON.stringify(started));
  recording.on("pageerror", (error) =>
    console.error("Recording page error", error),
  );
  console.log("Recording window opened");
  await recording.getByRole("link", { name: "Open panel" }).click();
  await until(state, (s) => s.steps?.at(-1)?.kind === "arrive");
  const field = recording.getByRole("textbox", { name: "Private field" });
  await field.pressSequentially(keyboardValue);
  assert.equal(await field.inputValue(), formValue);
  await recording.getByRole("button", { name: "Show summary" }).click();
  await recording.getByTestId("summary").waitFor();
  await button("Добавить проверку видимости").click();
  await recording.getByTestId("summary").click();
  await until(state, (s) => s.steps?.at(-1)?.kind === "visible");
  await button("Добавить контрольный снимок").click();
  await until(state, (s) => s.steps?.at(-1)?.kind === "capture");
  const sessions = await app.evaluate(({ BrowserWindow, session }) =>
    BrowserWindow.getAllWindows().map((w) => ({
      personal: w.webContents.session === session.defaultSession,
      persistent: w.webContents.session.isPersistent(),
    })),
  );
  assert.deepEqual(
    sessions.sort((a, b) => Number(a.personal) - Number(b.personal)),
    [
      { personal: false, persistent: false },
      { personal: true, persistent: true },
    ],
  );
  await button("Остановить запись").click();
  const draft = await until(state, (s) => s.mode === "review");
  assert.deepEqual(
    draft.steps.map((step) => step.kind),
    ["open", "click", "arrive", "click", "arrive", "visible", "capture"],
  );
  assert.equal(draft.steps[3].route, "/panel");
  assert.equal(draft.steps[4].route, "/panel/summary");
  await page.getByLabel("Название сценария").fill(scenarioName);
  const evidenceStart = performance.now();
  await page.screenshot({
    path: path.join(dir, "01-recording-review-dark.png"),
  });
  const evidenceMs = performance.now() - evidenceStart;
  await button("Сохранить сценарий").click();
  await button("Повторить сценарий").waitFor();
  timing.recordMs = performance.now() - recordStart - evidenceMs;
  timing.steps = draft.steps.length;
  await app.close();

  await launch();
  assert.match(
    await page
      .getByLabel("Сценарий", { exact: true })
      .locator("option")
      .innerText(),
    /раскрытие сводки/,
  );
  const same = await replay("unchanged", "passed");
  assert.equal(same.checks.at(-1).comparison.percent, 0);
  assert.equal(
    requests.filter((r) => r.mode === "unchanged" && r.route === "/panel")
      .length,
    1,
  );
  await button("Показать кадры").click();
  await page.locator(".regFrames img").last().waitFor();
  await page.screenshot({ path: path.join(dir, "02-passed-dark.png") });
  const changed = await replay("visual", "visual");
  assert.ok(
    changed.checks.at(-1).comparison.percent >
      changed.checks.at(-1).comparison.threshold,
  );
  await button("Показать кадры").click();
  await page.locator(".regFrames img").last().waitFor();
  await page.locator(".regFrames").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(dir, "03-visual-dark.png") });
  const exported = await exportReport("regression-visual-report.json");
  console.log("Regression timings", JSON.stringify(timing));
  assert.equal(exported.outcome, "visual");
  for (const [digest, base64] of Object.entries(exported.images)) {
    const bytes = Buffer.from(base64, "base64");
    assert.equal(hash(bytes), digest);
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  }
  await button("Обновить эталон").click();
  await page.getByRole("dialog", { name: "Обновление эталона" }).waitFor();
  await page.keyboard.press("Escape");
  await button("Обновить эталон").click();
  await button("Подтвердить обновление").click();
  await page.getByText("Эталон обновлён", { exact: true }).waitFor();
  const updated = await replay("visual", "passed");
  assert.equal(
    updated.checks.at(-1).comparison.baseline,
    changed.checks.at(-1).comparison.current,
  );
  const broken = await replay("broken", "functional", 5, "hidden");
  assert.equal(broken.checks.at(-1).outcome, "skipped");
  await page.screenshot({ path: path.join(dir, "04-functional-dark.png") });
  await exportReport("regression-functional-report.json");
  await replay("ambiguous", "functional", 3, "ambiguous");
  await replay("missing", "functional", 3, "missing");
  assert.equal(
    requests.filter((r) => r.route === "/click?case=ambiguous").length,
    0,
  );
  await replay("origin", "unavailable", [1, 2], "origin");
  await replay("http-error", "unavailable", 0, "offline");
  await replay("timeout", "unavailable", 0, "timeout");
  await button("Повторить сценарий").click();
  await button("Остановить прогон").click();
  await page.locator('.regReport > [data-outcome="stopped"]').waitFor();
  assert.equal(
    await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
    1,
  );
  console.log("Explicit stop released session");

  await page.evaluate(async (id) => {
    const { config } = await window.ark.run({ op: "visual", id });
    await window.ark.run({
      op: "configure",
      id,
      config: { ...config, scale: 0.5 },
    });
  }, project);
  await replay("unchanged", "unavailable", 6, "profile");
  await page.evaluate(async (id) => {
    const { config } = await window.ark.run({ op: "visual", id });
    await window.ark.run({
      op: "configure",
      id,
      config: { ...config, scale: 1 },
    });
  }, project);
  await app.close();

  fs.cpSync(profile, missingProfile, { recursive: true, errorOnExist: true });
  console.log("Missing-baseline profile", missingProfile);
  const db = new DatabaseSync(path.join(missingProfile, "regression.sqlite"));
  db.prepare("DELETE FROM images WHERE hash=?").run(
    changed.checks.at(-1).comparison.current,
  );
  db.close();
  await launch(missingProfile);
  await replay("unchanged", "unavailable", 6, "baseline");
  await button("Показать кадры").click();
  await page.getByText("Кадр недоступен", { exact: true }).waitFor();
  await page.locator(".regFrames").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: path.join(dir, "05-baseline-unavailable.png"),
  });
  await exportReport("regression-unavailable-report.json");

  server.closeAllConnections();
  await new Promise((ok) => server.close(ok));
  await replay("offline", "unavailable", 0, "offline");
  await app.close();
  await launch();
  await page.evaluate(async () => {
    const { settings } = await window.ark.run({ op: "list" });
    await window.ark.run({
      op: "settings",
      value: { ...settings, lang: "en", theme: "light" },
    });
  });
  await page
    .getByRole("heading", { name: "Regression", exact: true })
    .waitFor();
  assert.equal(await page.locator("html").getAttribute("data-ark"), "light");
  await page
    .getByRole("combobox", { name: "Run report", exact: true })
    .selectOption(String(changed.id));
  await page.locator('.regReport > [data-outcome="visual"]').waitFor();
  await button("Show frames").focus();
  await page.keyboard.press("Enter");
  await page.locator(".regFrames img").last().waitFor();
  assert.equal(await page.locator(".regFrames img").count(), 2);
  await page.locator(".regFrames").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(dir, "06-report-light-en.png") });
  const cdp = await page.context().newCDPSession(page);
  for (const [width, height, dpr] of [
    [900, 600, 1],
    [450, 300, 2],
  ]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: dpr,
      mobile: false,
    });
    const geometry = await page.locator(".regression").evaluate((root) => ({
      actual: root.scrollWidth,
      available: root.clientWidth,
    }));
    assert.ok(
      geometry.actual <= geometry.available + 2,
      JSON.stringify(geometry),
    );
  }
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await cdp.detach();

  assert.equal(outside, 0);
  assert.ok(
    requests.some(
      (r) => r.mode === "record" && r.cookie.includes(recordingCookie),
    ),
  );
  assert.ok(requests.every((r) => !r.cookie.includes(personalCookie)));
  assert.ok(
    requests
      .filter((r) => r.mode !== "record")
      .every((r) => !r.cookie.includes(recordingCookie)),
  );
  assert.deepEqual(fs.readdirSync(root), ["fixture.ts"]);
  assert.equal(hash(fs.readFileSync(source)), initialDigest);
  await app.close();
  app = undefined;
  const persisted = new DatabaseSync(path.join(profile, "regression.sqlite"), {
    readOnly: true,
  });
  const metadata = JSON.stringify([
    persisted.prepare("SELECT json FROM scenarios").all(),
    persisted.prepare("SELECT json FROM reports").all(),
  ]);
  for (const value of [
    keyboardValue,
    formValue,
    recordingCookie,
    personalCookie,
    "Four checks were evaluated.",
  ])
    assert.ok(
      !metadata.includes(value),
      "Prohibited value reached the database",
    );
  persisted.close();
  console.log("Forbidden-origin requests", outside);
  console.log("Fixture tree SHA-256", initialDigest);
  console.log("REGRESSION PASS");
} finally {
  if (app) await app.close().catch(() => {});
  server.closeAllConnections();
  server.close();
  foreign.closeAllConnections();
  foreign.close();
}
