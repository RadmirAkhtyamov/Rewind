import { _electron } from "playwright";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const dir = fs.mkdtempSync(path.resolve(".test-upgrade-"));
const project = path.join(dir, "Проект");
fs.mkdirSync(project);
fs.writeFileSync(path.join(project, "main.ts"), "const version = 1");
async function check(exe, version, test) {
  const app = await _electron.launch({
    executablePath: path.resolve(exe),
    args: ["--user-data-dir=" + path.join(dir, "profile")],
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    assert.equal(await app.evaluate(({ app }) => app.getVersion()), version);
    await test(app, page);
  } finally {
    await app.close();
  }
}
await check(
  "release/win-unpacked/ARK-Rewind.exe",
  "0.1.0",
  async (app, page) => {
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [dir],
      });
    }, project);
    await page.getByText("Добавить проект", { exact: true }).click();
    await page.locator("pre").getByText("const version = 1").waitFor();
    await page.getByTitle("Закладка").click();
    await page.locator(".track .selected svg").waitFor();
  },
);
fs.writeFileSync(path.join(project, "main.ts"), "const version = 2");
await check(
  fs.readFileSync("release/latest.txt", "utf8").trim(),
  "1.0.0",
  async (app, page) => {
    await page.locator(".card").click();
    await page.locator(".added").getByText("const version = 2").waitFor();
    await page.locator(".track button").first().locator("svg").waitFor();
    assert.equal(await page.locator(".track button").count(), 2);
    await page.getByText("История файла").click();
    await page.locator(".events button").last().click();
    await page.locator("pre").getByText("const version = 1").waitFor();
    await page.screenshot({ path: dir + "/upgraded.png" });
  },
);
console.log("UPGRADE PASS", dir);
