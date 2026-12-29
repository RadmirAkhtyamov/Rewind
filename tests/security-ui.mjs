import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { _electron } from "playwright";

const root = fs.mkdtempSync(path.resolve(".test-security-ui-"));
const executablePath = path.resolve(
  process.argv[2] ?? fs.readFileSync("release/latest.txt", "utf8").trim(),
);
const profile = path.join(root, "profile");
const app = await _electron.launch({
  executablePath,
  args: ["--user-data-dir=" + profile],
});
console.log(root, executablePath);
try {
  const main = await app.firstWindow();
  await main.locator("aside").waitFor();
  assert.deepEqual(
    await main.evaluate(() => [
      typeof window.ark,
      typeof window.require,
      typeof window.process,
    ]),
    ["object", "undefined", "undefined"],
  );
  await app.evaluate(({ app, BrowserWindow, dialog }, dir) => {
    globalThis.directoryDialogCalls = 0;
    dialog.showOpenDialog = async () => {
      globalThis.directoryDialogCalls++;
      return { filePaths: [dir] };
    };
    const other = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: app.getAppPath() + "/out/preload/index.js",
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: "test-other-window",
      },
    });
    globalThis.testOtherWindow = other;
    return other.loadURL("about:blank");
  }, root);
  const result = await app.evaluate(async () => {
    try {
      return await globalThis.testOtherWindow.webContents.executeJavaScript(
        "window.ark.folder().catch(error => error.message)",
      );
    } finally {
      globalThis.testOtherWindow.destroy();
    }
  });
  assert.match(result, /FRAME/);
  assert.equal(await app.evaluate(() => globalThis.directoryDialogCalls), 0);
  assert.equal(await main.evaluate(() => window.ark.folder()), root);
  assert.equal(await app.evaluate(() => globalThis.directoryDialogCalls), 1);
  await assert.rejects(
    main.evaluate(() =>
      window.ark.run({ op: "apply", token: "test", accept: "false" }),
    ),
    /REQUEST/,
  );
  assert.deepEqual(
    await main.evaluate(
      async () => (await window.ark.run({ op: "list" })).projects,
    ),
    [],
  );
  console.log("IPC sender, runtime arguments and sandbox PASS", profile);
} finally {
  await app.close();
}
