import path from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";
import { _electron } from "playwright";
import http from "node:http";

const root = fs.mkdtempSync(path.resolve(".test-actions-")),
  project = path.join(root, "Северный сад");
console.log(root);
fs.mkdirSync(project);
fs.writeFileSync(
  path.join(project, "index.html"),
  "<body style='background:teal'>Garden</body>",
);
const server = http.createServer((_, response) => {
  response.setHeader("Content-Type", "text/html");
  response.end(fs.readFileSync(path.join(project, "index.html")));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const app = await _electron.launch({
  executablePath: path.resolve(
    fs.readFileSync("release/latest.txt", "utf8").trim(),
  ),
  args: ["--user-data-dir=" + path.join(root, "profile")],
});
try {
  const page = await app.firstWindow();
  const messages = [];
  page.on("pageerror", (err) => messages.push(String(err)));
  page.setDefaultTimeout(9000);
  const loc = (selector) => page.locator(selector);
  const click = (label) =>
    page.getByText(label, { exact: true }).first().click();
  const snap = async (key) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(root, key + ".png") });
  };
  await loc(".welcome").waitFor();
  const cdp = await page.context().newCDPSession(page);
  for (const type of ["dragEnter", "dragOver", "drop"])
    await cdp.send("Input.dispatchDragEvent", {
      type,
      x: 600,
      y: 340,
      data: { items: [], files: [project], dragOperationsMask: 1 },
    });
  await loc(".track button").first().waitFor();
  console.log("DROP PASS");
  await loc(".files button[title='index.html']").click({ button: "right" });
  await loc("[role=menu]").waitFor();
  await snap("filemenu");
  await click("Выбрать файл");
  assert.equal(
    await loc(".files input[type=checkbox]").first().isChecked(),
    true,
  );
  await page.keyboard.press("Control+Shift+b");
  await loc(".track .selected svg").waitFor();
  await loc(".visualOpen").click();
  await click("Настроить захват");
  const url = "http://127.0.0.1:" + server.address().port;
  await page.getByLabel("URL").fill(url);
  await loc(".visualSettings textarea").fill("/\n/about");
  await click("Сохранить");
  await loc("dialog").waitFor({ state: "detached" });
  await page.getByTitle("Снять", { exact: true }).click();
  await loc(".film .track img").first().waitFor({ timeout: 18000 });
  await page.getByTitle("Галерея", { exact: true }).click();
  await loc(".photo").nth(1).waitFor();
  await loc(".photo").first().click({ button: "right" });
  await snap("gallerymenu");
  await page.keyboard.press("Escape");
  await loc(".heart").first().click();
  await page.waitForFunction(async () =>
    (await window.ark.run({ op: "visual", id: 1 })).frames.some((f) => f.fav),
  );
  const before = await page.evaluate(() =>
    window.ark.run({ op: "history", id: 1 }),
  );
  const route = await page.evaluate(
    async () =>
      (await window.ark.run({ op: "visual", id: 1 })).frames.find((f) => !f.fav)
        .route,
  );
  await page.keyboard.press("Alt+4");
  await loc("#assemble:enabled").waitFor();
  await loc(".source6 select").nth(1).selectOption(route);
  await loc("#assemble").click();
  await loc(".strip6 button").first().waitFor();
  await loc(".top6 input").first().fill("Промо");
  await loc("#save6").click();
  await page.waitForFunction(
    () => document.querySelector(".top6 select").options.length >= 2,
  );
  await loc("#save6").click();
  await loc("dialog .danger").waitFor();
  await snap("replace");
  await click("Отмена");
  await loc("#save6").click();
  await click("Заменить");
  await page.getByTitle("Сохранить стиль").click();
  await page.waitForFunction(
    () => document.querySelector(".top6 select").options.length >= 3,
  );
  await page.getByTitle("Сохранить стиль").click();
  await click("Заменить");
  await page.keyboard.press("Alt+1");
  await loc(".visualOpen").click();
  await page.getByTitle("Настройки захвата").click();
  await loc(".storageLine select").selectOption("0");
  await click("Просмотр очистки");
  await loc(".storageLine .minus").waitFor();
  await snap("clear");
  assert.ok(await loc(".storageLine .minus").isDisabled());
  await loc(".draftWarning").getByText("Промо").waitFor();
  await loc(".draftWarning input").check();
  await click("Удалить кадры навсегда");
  await clickStatus();
  async function clickStatus() {
    await loc("[role=status]")
      .filter({ hasText: "Очистка завершена" })
      .waitFor();
  }
  const after = await page.evaluate(() =>
    window.ark.run({ op: "history", id: 1 }),
  );
  assert.deepEqual(before, after);
  const remaining = await page.evaluate(
    async () => (await window.ark.run({ op: "visual", id: 1 })).frames,
  );
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].fav, 1);
  await page.keyboard.press("Escape");
  await page.evaluate(async () => {
    const api = window.ark;
    const { settings } = await api.run({ op: "list" });
    await api.run({ op: "settings", value: { ...settings, delay: 2 } });
    const { config } = await api.run({ op: "visual", id: 1 });
    await api.run({
      op: "configure",
      id: 1,
      config: { ...config, routes: ["/"], auto: true },
    });
  });
  fs.writeFileSync(
    path.join(project, "index.html"),
    "<body style='background:blue'>Summer garden</body>",
  );
  let captured = false;
  for (let i = 0; i < 100 && !captured; i++) {
    await page.waitForTimeout(250);
    captured = await page.evaluate(async () => {
      const [latest] = await window.ark.run({ op: "history", id: 1 });
      return (
        latest.automatic === 1 &&
        (await window.ark.run({ op: "visual", id: 1 })).frames.some(
          (f) => f.shot === latest.id,
        )
      );
    });
  }
  assert.ok(captured);
  await page.keyboard.press("Alt+4");
  await loc("#assemble:enabled").waitFor();
  await loc(".source6 select").nth(1).selectOption("/");
  await loc("#assemble:enabled").click();
  await loc(".top6 input").first().fill("Лето");
  await loc("#save6").click();
  await page.waitForFunction(
    () => document.querySelector(".top6 select").options.length >= 4,
  );
  await page.keyboard.press("Alt+1");
  await loc(".timeline").waitFor();
  await page.evaluate(async () =>
    window.ark.run({ op: "snapshot", id: 1, label: "Следующая" }),
  );
  await loc(".backHome").click();
  await loc("aside button").nth(3).click();
  await loc(".maintenance select").last().selectOption("0");
  await click("Посмотреть перед очисткой");
  await loc("dialog .draftWarning").getByText("Лето").waitFor();
  assert.ok(await loc("dialog .danger").isDisabled());
  await snap("protect");
  await page.keyboard.press("Escape");
  console.log("STUDIO DEPENDENCIES PASS");
  assert.equal(messages.length, 0);
  console.log("MANUAL CAPTURE AND MEDIA CLEANUP PASS");
} catch (e) {
  await (
    await app.firstWindow()
  ).screenshot({ path: path.join(root, "last.png") });
  throw e;
} finally {
  await app.close();
  server.close();
}
