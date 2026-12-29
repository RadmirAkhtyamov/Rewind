import path from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";
import { _electron } from "playwright";
import { fixture, sidebar } from "./aiFixture.ts";
const { root, e } = fixture();
e.db.close();
const app = await _electron.launch({
  executablePath: path.resolve(
    fs.readFileSync("release/latest.txt", "utf8").trim(),
  ),
  args: ["--user-data-dir=" + path.join(root, "profile")],
});
console.log(root);
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.context().setOffline(true);
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  const $ = (s) => page.locator(s);
  await $(".card").click();
  await $(".modes button").first().click();
  for (const path of ["src", "src/navigation", sidebar]) {
    const row = $('.treeView button[title="' + path + '"]');
    if (path === sidebar) await row.click({ button: "right" });
    else if ((await row.getAttribute("aria-expanded")) === "false")
      await row.click();
  }
  await page.getByText("Показать зависимости", { exact: true }).click();
  await $(".graphCanvas").waitFor();
  assert.equal(await $(".aiPath strong").innerText(), sidebar);
  const node = $(".graphNode.core");
  await page.getByTitle("Вписать", { exact: true }).click();
  await page.waitForFunction(() => {
    const node = document.querySelector(".graphNode.core");
    if (!node) return false;
    const { x, y, width, height } = node.getBoundingClientRect();
    return node.contains(
      document.elementFromPoint(x + width / 2, y + height / 2),
    );
  });
  const rect = await node.boundingBox();
  assert.ok(rect);
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 10, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(
    (x) =>
      Math.abs(
        document.querySelector(".graphNode.core").getBoundingClientRect().x - x,
      ) > 15,
    rect.x,
  );
  await $(".aiLibrary").click();
  await page.getByText("Новый шаблон", { exact: true }).click();
  await $("dialog input").fill("Orbit audit");
  await $("dialog textarea").fill("Check {component} in {project}.");
  await page.getByText("Сохранить", { exact: true }).click();
  await $("dialog").getByText("Orbit audit", { exact: true }).click();
  await $(".makePrompt").click();
  await $(".aiPreview").waitFor();
  assert.match(await $(".aiPreview").innerText(), /Check Sidebar in Orbit/);
  await $(".aiPrivacy").click();
  await $("dialog [role=switch]").click();
  await $("dialog .primary").click();
  await page.getByText("Анализ отключён", { exact: true }).waitFor();
  await $(".aiPrivacy").click();
  await $("dialog [role=switch]").click();
  await $("dialog .primary").click();
  await $(".aiRibbon button").first().waitFor();
  assert.deepEqual(errors, []);
  console.log("OFFLINE FLOW PASS");
} catch (err) {
  await (
    await app.firstWindow()
  ).screenshot({ path: path.join(root, "last.png") });
  throw err;
} finally {
  await app.close();
}
