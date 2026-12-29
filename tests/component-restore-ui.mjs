import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { _electron, chromium } from "playwright";
import { orbit } from "./pickerFixture.mjs";
import { sidebar } from "./aiFixture.ts";
import { defaults } from "../src/visual.ts";
import { fit, project, spatial } from "../src/picker/geometry.ts";
import { matcher } from "../src/picker/match.ts";

const css = "src/navigation/Sidebar.module.css";
const hash = (data) => createHash("sha256").update(data).digest("hex");
const safeApply = process.argv.includes("--safe-apply");
const { root, profile, id, version, render, origin, close } = await orbit();
console.log(root);
console.log("profile", profile);
const work = path.join(root, "Orbit");
const executablePath = path.resolve(
  process.env.ARK_TEST_EXE ??
    (await fs.readFile("release/latest.txt", "utf8")).trim(),
);
console.log("executable", executablePath);
const key = randomUUID();
const requests = [];
let mode = "ok";
function synthetic(taskId) {
  return {
    version: 1,
    taskId,
    summary:
      "Вернуть оформление и ширину Sidebar, сохранив изменения версии 3.",
    changes: [
      {
        path: css,
        description: "Вернуть фон, цвет, отступы и ширину 288 px.",
        edits: [
          {
            before:
              ".rail {width:232px;display:flex;flex-direction:column;border-radius:22px;padding:16px;background:#fff;color:#252540}",
            after:
              ".rail {width:288px;display:flex;flex-direction:column;border-radius:22px;padding:24px;background:#20213f;color:#f8f7ff}",
          },
          {
            before: ".rail button{font-size:17px}",
            after: ".rail button{font-size:20px}",
          },
        ],
      },
    ],
    questions: [
      "Проверить, помещается ли панель шириной 288 px в компактном окне.",
    ],
  };
}
const server = createServer(async (req, res) => {
  try {
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/v1/chat/completions");
    assert.equal(req.headers.authorization, "Bearer " + key);
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    const body = Buffer.concat(parts).toString();
    requests.push(body);
    const prompt = JSON.parse(body).messages.at(-1).content;
    const taskId = /"taskId"\s*:\s*"([a-f0-9]{64})"/.exec(prompt)?.[1];
    assert.ok(taskId);
    const content =
      mode === "broken" ? '{"version": 1,' : JSON.stringify(synthetic(taskId));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(
      "data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n",
    );
    if (mode === "cancel") {
      const hold = setTimeout(() => res.end("data: [DONE]\n\n"), 8000);
      res.on("close", () => clearTimeout(hold));
    } else if (mode === "interrupted") res.end();
    else res.end("data: [DONE]\n\n");
  } catch (e) {
    console.error(e);
    res.writeHead(400).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const launch = () =>
  _electron.launch({
    executablePath,
    args: ["--user-data-dir=" + profile],
  });
let app = await launch();
let page = await app.firstWindow();
page.setDefaultTimeout(15000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const $ = (selector) => page.locator(selector);
const button = (name, container = page) =>
  container.getByRole("button", { name, exact: true });
const wait = (ms) => page.waitForTimeout(ms);
const snap = (name) =>
  page.screenshot({ path: path.join(root, name + ".png") });
const run = (request) =>
  page.evaluate((request) => window.ark.run(request), request);
const ai = (request) =>
  page.evaluate((request) => window.ark.ai(request), request);
const provider = (request) =>
  page.evaluate((request) => window.ark.provider(request), request);
const snapshots = [];
const workspace = $("dialog")
  .filter({ has: $(".pvWorkspace") })
  .first();
const consent = $(".pvConsent");
const choosePoint = (n) =>
  $(".film button")
    .filter({ hasText: "#" + n })
    .first()
    .click();
const state = async () => (await provider({ op: "state" })).state;

async function hashTree() {
  const names = (
    await fs.readdir(work, { recursive: true, withFileTypes: true })
  )
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(work, path.join(entry.parentPath, entry.name))
        .replaceAll("\\", "/"),
    )
    .sort();
  return Object.fromEntries(
    await Promise.all(
      names.map(async (name) => [
        name,
        hash(await fs.readFile(path.join(work, name))),
      ]),
    ),
  );
}
async function saveAs(name, click) {
  const file = path.join(root, name);
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ filePath: file, canceled: false });
  }, file);
  await click();
  for (let i = 0; i < 80; i++) {
    try {
      return await fs.readFile(file, "utf8");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    await wait(100);
  }
  throw Error("Export missing " + file);
}
async function picker(n) {
  await choosePoint(n);
  await wait(350);
  if (!(await $(".pickLayer").count()))
    await page.keyboard.press("Control+Shift+C");
  await $(".pickLayer").waitFor();
  await wait(350);
}
async function coordinate(n, x, y) {
  const frame = snapshots[n - 1];
  return project(
    { x, y, width: 1, height: 1 },
    frame,
    fit(frame, await $(".pickLayer").boundingBox()),
  );
}
async function selectAt(n, x, y) {
  const point = await coordinate(n, x, y);
  await page.mouse.move(point.x, point.y, { steps: 8 });
  await $(".pickTip").waitFor();
  await page.mouse.click(point.x, point.y);
}
async function closeWorkspace() {
  await workspace.locator(".dialogTitle > button").first().click();
  await workspace.waitFor({ state: "hidden" });
}
async function style(lang, theme, w, h) {
  const { settings } = await run({ op: "list" });
  await run({ op: "settings", value: { ...settings, lang, theme } });
  await page.waitForFunction(
    (theme) => document.documentElement.dataset.ark === theme,
    theme,
  );
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [w, h],
  );
}
async function exerciseApply(good, before, manual) {
  const previewDialog = () =>
    page.getByRole("dialog", { name: "Предпросмотр записи предложения" });
  const open = async () => {
    await button("Предпросмотр записи").click();
    return previewDialog();
  };
  const confirm = (dialog) => button("Подтвердить запись", dialog);
  const refuse = async (dialog) => {
    await dialog
      .locator(".actions")
      .getByRole("button", { name: "Закрыть" })
      .click();
    await dialog.waitFor({ state: "hidden" });
  };
  const approvedCss = await run({ op: "source", id, shot: 1, path: css }).then(
    (source) => source.text,
  );
  const targetCss = await fs.readFile(path.join(work, css), "utf8");
  const approvedHashes = { ...before, [css]: hash(approvedCss) };
  assert.notEqual(approvedCss, targetCss);
  const negative = [
    [
      "missing",
      [{ before: "232rem", after: "288px" }],
      "Фрагмент before отсутствует.",
    ],
    [
      "ambiguous",
      [{ before: ".rail", after: ".panel" }],
      "У фрагмента before несколько совпадений.",
    ],
    [
      "overlap",
      [
        { before: "width:232px", after: "width:288px" },
        { before: "232px", after: "288px" },
      ],
      "Замены пересекаются.",
    ],
    [
      "syntax",
      [{ before: "232px", after: "/*" }],
      "Обнаружена синтаксическая ошибка.",
    ],
  ];
  for (const [label, edits, reason] of negative) {
    await manual(
      JSON.stringify({ ...good, changes: [{ ...good.changes[0], edits }] }),
    );
    const dialog = await open();
    await dialog.getByText(reason, { exact: false }).waitFor();
    assert.equal(await confirm(dialog).count(), 0);
    assert.deepEqual(await hashTree(), before);
    if (label === "overlap") await snap("11-blocked-overlap");
    await refuse(dialog);
    console.log("blocked", label);
  }
  await manual(JSON.stringify(good));
  let dialog = await open();
  await confirm(dialog).waitFor();
  assert.deepEqual(await hashTree(), before);
  await fs.appendFile(path.join(work, css), "\n/* saved during preview */");
  const later = await hashTree();
  await confirm(dialog).click();
  await dialog
    .getByRole("alert")
    .filter({ hasText: /Файл изменился/ })
    .waitFor();
  assert.deepEqual(await hashTree(), later);
  await refuse(dialog);
  await fs.writeFile(path.join(work, css), targetCss);
  console.log("blocked stale file after preview");

  dialog = await open();
  await confirm(dialog).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await hashTree(), before);
  assert.equal(
    (await run({ op: "list" })).projects.find((item) => item.id === id).restore,
    undefined,
  );
  console.log("no writes before confirmation or on Escape");

  await style("en", "dark", 900, 600);
  await button("Preview write").click();
  const compact = page.getByRole("dialog", {
    name: "Preview proposal changes",
  });
  await button("Confirm write", compact).waitFor();
  await snap("12-preview-dark");
  await page.keyboard.press("Escape");
  await compact.waitFor({ state: "hidden" });
  await style("ru", "light", 1366, 768);
  dialog = await open();
  await confirm(dialog).waitFor();
  const edits = good.changes[0].edits;
  assert.deepEqual(
    await dialog.locator(".proposalPatch pre.minus").allTextContents(),
    edits.map(({ before }) => "− " + before),
  );
  assert.deepEqual(
    await dialog.locator(".proposalPatch pre.ok").allTextContents(),
    edits.map(({ after }) => "+ " + after),
  );
  const reviewedHash = await dialog
    .locator(".proposalFile details code")
    .last()
    .textContent();
  assert.equal(reviewedHash, approvedHashes[css]);
  await snap("13-preview-light");
  await confirm(dialog).click();
  await page.getByText("Предложение записано.", { exact: false }).waitFor();
  const applied = await hashTree();
  assert.deepEqual(applied, approvedHashes);
  assert.equal(applied[css], reviewedHash);
  assert.equal(await fs.readFile(path.join(work, css), "utf8"), approvedCss);
  await fs.writeFile(
    path.join(root, "applied.json"),
    JSON.stringify(applied, null, 2) + "\n",
  );

  // Only rebuild the trusted fixture after comparing every byte by hash.
  await render();
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const orbitPage = await browser.newPage({
      viewport: { width: 1366, height: 768 },
    });
    await orbitPage.goto(origin);
    const rail = orbitPage.locator("aside");
    const visual = await rail.evaluate((el) => ({
      width: el.getBoundingClientRect().width,
      background: getComputedStyle(el).backgroundColor,
      color: getComputedStyle(el).color,
      padding: getComputedStyle(el).padding,
      menuFontSize: getComputedStyle(el.querySelector("nav button")).fontSize,
    }));
    assert.deepEqual(visual, {
      width: 288,
      background: "rgb(32, 33, 63)",
      color: "rgb(248, 247, 255)",
      padding: "24px",
      menuFontSize: "20px",
    });
    const nav = rail.getByRole("navigation");
    const items = await nav.getByRole("button").allTextContents();
    assert.deepEqual(items, [
      "Обзор",
      "Проекты",
      "Задачи",
      "Команда",
      "Входящие",
      "Настройки",
    ]);
    for (const item of items) {
      const link = button(item, nav);
      await link.click();
      await orbitPage
        .getByRole("heading", { name: item, exact: true })
        .waitFor();
      assert.equal(await link.getAttribute("aria-current"), "true");
    }
    await button("Анна · 4", rail).click();
    await button("Анна · 0", rail).waitFor();
    await orbitPage.screenshot({
      path: path.join(root, "14-orbit-applied.png"),
    });
    console.log(
      "Orbit",
      JSON.stringify({ ...visual, items, account: "4 → 0" }),
    );
  } finally {
    await browser.close();
  }

  await app.close();
  app = await launch();
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(String(e)));
  await $(".card").first().click();
  await page.getByTitle("Сравнение", { exact: true }).click();
  await button("Отменить возврат").click();
  const undo = $("dialog.restore");
  await undo.getByText("Отмена записи предложения", { exact: false }).waitFor();
  await undo.locator(".restoreBody .pane").first().waitFor();
  assert.deepEqual(await hashTree(), applied);
  await snap("15-undo-preview");
  await button("Отменить запись предложения", undo).click();
  await undo.waitFor({ state: "detached" });
  const undone = await hashTree();
  assert.deepEqual(undone, before);
  await fs.writeFile(
    path.join(root, "after-undo.json"),
    JSON.stringify(undone, null, 2) + "\n",
  );
  assert.equal(
    (await run({ op: "list" })).projects.find((item) => item.id === id).restore,
    undefined,
  );
  const history = await run({ op: "history", id });
  assert.ok(
    history.some(
      (shot) =>
        shot.automatic === 0 &&
        shot.label === "Перед применением предложения AI",
    ),
  );
  assert.ok(
    history.some(
      (shot) =>
        shot.automatic === 0 &&
        shot.label.startsWith("Применено предложение AI"),
    ),
  );
  assert.ok(
    history.some(
      (shot) => shot.automatic === 0 && shot.label === "Перед отменой",
    ),
  );
  assert.deepEqual(errors, []);
  await snap("16-undo-done");
  console.log("reviewed and written CSS SHA-256", reviewedHash);
  console.log(
    "After restart, undo restored all",
    Object.keys(before).length,
    "file hashes",
  );
}

async function scenario() {
  await $(".card").first().waitFor();
  await style("ru", "light", 1366, 768);
  for (const n of [1, 2, 3]) {
    await version(n);
    await run({
      op: "configure",
      id,
      config: { ...defaults, auto: true, origin, elements: n !== 2, delay: 0 },
    });
    await run({
      op: "snapshot",
      id,
      label: [
        "",
        "Исходный дизайн",
        "Кадр без структуры",
        "Профиль и уведомления",
      ][n],
    });
    let data;
    for (let i = 0; i < 140; i++) {
      data = await run({ op: "visual", id });
      if (data.status !== "queued") break;
      await wait(100);
    }
    assert.equal(data.status, "ready");
    const frame = data.frames.find((f) => f.shot === n);
    assert.ok(frame);
    snapshots.push(frame);
    console.log("captured", n, frame.id);
  }
  await run({
    op: "configure",
    id,
    config: { ...defaults, auto: false, origin, delay: 0 },
  });
  if (!safeApply) close();
  const before = await hashTree();
  await fs.writeFile(
    path.join(root, "before.json"),
    JSON.stringify(before, null, 2) + "\n",
  );
  const configured = await provider({
    op: "configure",
    secret: key,
    temporary: true,
    config: {
      id: "",
      kind: "custom",
      name: "Orbit loopback",
      base: "http://127.0.0.1:" + server.address().port + "/v1",
      protocol: "chat",
      enabled: true,
      model: "orbit-restore",
      context: 0,
      max: 0,
      options: ["stream"],
      gen: {
        profile: 1,
        budget: 16000,
        limit: 2048,
        timeout: 20,
        stream: true,
      },
    },
  });
  assert.ifError(configured.error);
  const prefs = {
    ...(await state()).prefs,
    policy: "local",
    active: configured.id,
  };
  assert.ifError((await provider({ op: "prefs", prefs })).error);
  await $(".card").first().click();
  await $(".modes button:nth-child(2)").click();
  await picker(1);
  await selectAt(1, 55, 510);
  await $(".pickRestore").waitFor();
  assert.match(await $(".pickIntro").innerText(), /Sidebar/);
  await $(".pickTools select").first().selectOption("3");
  await snap("01-sidebar");
  await $(".pickRestore").click();
  await page.getByLabel("Целевая точка").waitFor();
  assert.equal(await page.getByLabel("Целевая точка").inputValue(), "3");
  await page
    .getByLabel("Что вернуть", { exact: true })
    .fill(
      "Вернуть оформление и ширину 288 px.\ntoken=fixturePrivateValue\nD:\\SecretDir\\private.txt",
    );
  await page
    .getByLabel("Что сохранить в целевой версии")
    .fill("Сохранить новые пункты меню, навигацию и Account из версии 3.");
  assert.equal(
    await page.getByRole("checkbox", { name: /Navigation.tsx/ }).isChecked(),
    false,
  );
  assert.equal(
    await page.getByRole("checkbox", { name: /Account.tsx/ }).isChecked(),
    false,
  );
  await page.getByRole("checkbox", { name: /Sidebar.module.css/ }).check();
  await button("Сформировать задание").click();
  await $(".restorePaper").waitFor();
  const taskText = await saveAs("restore-task.md", () =>
    button("Экспорт задания").click(),
  );
  const taskId = /"taskId"\s*:\s*"([a-f0-9]{64})"/.exec(taskText)?.[1];
  assert.ok(taskId);
  assert.match(taskText, /width:288px/);
  assert.match(taskText, /width:232px/);
  assert.match(taskText, /Входящие/);
  assert.match(taskText, /<Account\/>/);
  assert.ok(
    !taskText.includes("fixturePrivateValue") &&
      !taskText.includes("SecretDir"),
  );
  assert.ok(!taskText.includes('"path": "src/Account.tsx"'));
  assert.ok(!taskText.includes('"path": "src/navigation/Navigation.tsx"'));
  await snap("02-task-light");
  await button("AI Workspace").click();
  await $(".pvTarget").waitFor();
  assert.equal(await $(".pvTarget").inputValue(), "");
  assert.equal(requests.length, 0);
  await button("Ответ модели", workspace).click();
  const manual = async (text) => {
    await page.getByLabel("Вставьте ответ JSON").fill(text);
    await button("Проверить предложение").click();
  };
  const good = synthetic(taskId),
    raw = JSON.stringify(good);
  await manual(raw.slice(0, -1));
  await page
    .getByRole("alert")
    .filter({ hasText: "не соответствует формату" })
    .waitFor();
  assert.equal(
    await $(".restoreResponse details pre").textContent(),
    raw.slice(0, -1),
  );
  const outside = JSON.stringify({
    ...good,
    changes: [{ ...good.changes[0], path: "src/Account.tsx" }],
  });
  await manual(outside);
  await page
    .getByRole("alert")
    .filter({ hasText: "несогласованный путь" })
    .waitFor();
  assert.equal(await $(".restoreResponse details pre").textContent(), outside);
  assert.equal(await button("Экспорт предложения").count(), 0);
  await snap("03-rejected-scope");
  await manual(raw);
  await button("Экспорт предложения").waitFor();
  assert.equal(requests.length, 0);
  const manualArtifact = await saveAs("manual-proposal.json", () =>
    button("Экспорт предложения").click(),
  );
  assert.deepEqual(JSON.parse(manualArtifact).proposal, good);
  const inside = path.join(work, "blocked-proposal.json");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ filePath: file, canceled: false });
  }, inside);
  await button("Экспорт предложения").click();
  await page.getByText("Экспорт не выполнен.", { exact: false }).waitFor();
  await assert.rejects(fs.stat(inside), { code: "ENOENT" });

  await $(".pvTarget").selectOption(configured.id);
  await $(".pvReview").click();
  await consent.waitFor();
  const body = await consent.locator("pre").textContent();
  assert.equal(requests.length, 0);
  await consent.getByRole("button", { name: "Отмена", exact: true }).click();
  assert.equal(requests.length, 0);
  await $(".pvReview").click();
  await consent.waitFor();
  await ai({ op: "options", id, set: { off: false, exclude: css } });
  await $(".pvSend").click();
  await $(".pvError")
    .filter({ hasText: /изменил/i })
    .waitFor();
  assert.equal(requests.length, 0);
  await ai({ op: "options", id, set: { off: false, exclude: "" } });
  await $(".pvReview").click();
  await consent.waitFor();
  await snap("04-consent");
  await $(".pvSend").click();
  await button("Экспорт предложения").waitFor();
  assert.deepEqual(requests, [body]);
  await fs.writeFile(path.join(root, "confirmed-request.json"), body);
  const exported = await saveAs("orbit-restore-proposal.json", () =>
    button("Экспорт предложения").click(),
  );
  const artifact = JSON.parse(exported);
  assert.deepEqual(artifact.proposal, good);
  assert.equal(artifact.task.from.shot, 1);
  assert.equal(artifact.task.to.shot, 3);
  assert.equal(artifact.task.frame, snapshots[0].id);
  assert.deepEqual(
    artifact.task.files.map((file) => file.path),
    [sidebar, css],
  );
  assert.equal(artifact.task.files[1].targetHash, before[css]);
  assert.equal(
    artifact.task.files[1].historical.hash,
    hash(
      await run({ op: "source", id, shot: 1, path: css }).then(
        (source) => source.text,
      ),
    ),
  );
  assert.equal(artifact.proposal.changes.length, 1);
  await snap("05-proposal-light");
  await style("en", "dark", 900, 600);
  await page.getByRole("heading", { name: "Proposed edits" }).waitFor();
  await page.getByText("Proposal saved", { exact: true }).waitFor();
  await snap("06-proposal-dark");
  await style("ru", "light", 1366, 768);
  assert.ok(
    (await state()).usage.every((item) => !item.hasText && !item.hasBody),
  );

  for (const kind of ["broken", "interrupted", "cancel"]) {
    mode = kind;
    await $(".pvReview").click();
    await $(".pvSend").click();
    if (kind === "cancel") {
      await $(".restoreResponse details pre").waitFor();
      await $(".pvCancel").click();
    }
    await $(".pvReview").waitFor();
    const failure =
      kind === "broken" ? "не соответствует формату" : "Ответ не завершён";
    await page.getByText(failure, { exact: false }).first().waitFor();
    assert.equal(await button("Экспорт предложения").count(), 0);
    assert.ok(
      (await $(".restoreResponse details pre").textContent()).startsWith(
        '{"version"',
      ),
    );
    if (kind === "cancel")
      assert.equal((await state()).usage[0].status, "cancel");
  }
  await $(".pvTarget").selectOption("");
  await manual(raw);
  await button("Экспорт предложения").waitFor();
  if (safeApply) return exerciseApply(good, before, manual);
  await closeWorkspace();
  await page.getByLabel("Целевая точка").selectOption("2");
  await page.getByText("Предложение устарело.", { exact: false }).waitFor();
  assert.equal(await button("Экспорт задания").count(), 0);
  assert.equal(await button("AI Workspace").count(), 0);
  await snap("07-stale");
  await page.getByRole("checkbox", { name: /Sidebar.module.css/ }).check();
  await button("Пересобрать задание").click();
  await button("AI Workspace").click();
  await button("Ответ модели", workspace).click();
  await manual(raw);
  await page
    .getByRole("alert")
    .filter({ hasText: "другому заданию" })
    .waitFor();
  await closeWorkspace();

  await button("К кадру").click();
  await picker(1);
  const structure = await run({ op: "elements", frame: snapshots[0].id });
  const index = await ai({
    op: "index",
    ref: { id, shot: 1 },
    priority: "",
    force: false,
  });
  const hits = spatial(structure.layout);
  const match = matcher(index, structure);
  const ambiguous = structure.layout.nodes.find((node) => {
    const list = match(node);
    return (
      node.box.width >= 14 &&
      node.box.height >= 14 &&
      hits(
        node.box.x + node.box.width / 2,
        node.box.y + node.box.height / 2,
      )[0] === node &&
      list.length > 1 &&
      ["LOW", "MEDIUM"].includes(list[0].confidence)
    );
  });
  assert.ok(ambiguous, "Orbit has a selectable ambiguous element");
  await selectAt(
    1,
    ambiguous.box.x + ambiguous.box.width / 2,
    ambiguous.box.y + ambiguous.box.height / 2,
  );
  await button("Подтвердить кандидата").waitFor();
  assert.equal(await $(".pickRestore").count(), 0);
  await snap("08-ambiguous");
  await button("Подтвердить кандидата").click();
  await button("Подтвердить привязку").click();
  await $(".pickRestore").waitFor();

  await picker(2);
  await page.getByText("Ручной выбор", { exact: true }).waitFor();
  assert.equal(
    (await run({ op: "elements", frame: snapshots[1].id })).layout,
    undefined,
  );
  const start = await coordinate(2, 30, 30),
    end = await coordinate(2, 220, 520);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await page
    .getByText("Чтобы подготовить восстановление", { exact: false })
    .waitFor();
  assert.equal(await $(".pickRestore").count(), 0);
  await snap("09-legacy-link");
  await button("Указать вручную").click();
  await page
    .getByRole("searchbox")
    .or(page.getByPlaceholder("Компонент или путь к файлу"))
    .fill("Sidebar");
  await $(".manualPicker button")
    .filter({ hasText: /^Sidebar/ })
    .first()
    .click();
  await button("Подтвердить привязку").click();
  await $(".pickRestore").click();
  await $(".restoreVersion")
    .getByText(/MANUAL/)
    .waitFor();
  assert.equal(
    (await run({ op: "elements", frame: snapshots[1].id })).bindings.length,
    1,
  );
  await snap("10-legacy-bound");

  const after = await hashTree();
  await fs.writeFile(
    path.join(root, "after.json"),
    JSON.stringify(after, null, 2) + "\n",
  );
  assert.deepEqual(after, before);
  assert.deepEqual(errors, []);
  console.log(
    "shots",
    snapshots.map((f) => [f.shot, f.id, f.hash]),
  );
  console.log(
    "proposal sha256",
    hash(exported),
    "request bytes",
    Buffer.byteLength(body),
  );
  console.log(
    "files unchanged",
    Object.keys(before).length,
    "POST",
    requests.length,
  );
  console.log(
    "Manual, exact consent, stale task, invalid scope, broken or incomplete JSON, cancellation, ambiguity and legacy binding passed",
  );
}
try {
  await scenario();
} catch (e) {
  await snap("failure").catch(() => {});
  console.log("page errors", errors);
  throw e;
} finally {
  await app.close();
  close();
  server.closeAllConnections();
  server.close();
}
