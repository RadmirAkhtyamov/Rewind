import { analysis } from "./analysis";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { geometry, remember } from "./windowState";
import { seedDemo } from "./demo";
import { movies } from "./movie";
import { BrowserQueue } from "./browser";
import { regression } from "./regression";
import { isPrimaryFrame } from "./ipc";
import { validateRequest } from "./request";
import { writeFile } from "node:fs/promises";
import { Worker } from "node:worker_threads";
import path from "node:path";
import type { Request } from "../shared.ts";
import type { ProposalWork } from "./proposal.ts";
import type { ProposalPreview } from "../ai/restoreModel.ts";
app.setName("Rewind");
const demo =
  process.argv.includes("--rewind-demo") || process.argv.includes("--ark-demo");
app.setAppUserModelId("dev.rewind.app");
if (!app.commandLine.hasSwitch("user-data-dir")) {
  const legacyProfile = path.join(app.getPath("appData"), "ARK-Rewind");
  const history = path.join("vault", "history.sqlite");
  if (
    !existsSync(path.join(app.getPath("userData"), history)) &&
    existsSync(path.join(legacyProfile, history))
  )
    app.setPath("userData", legacyProfile);
}
if (demo) {
  const location = path.join(app.getPath("userData"), "DemoProfile");
  mkdirSync(location, { recursive: true });
  app.setPath("userData", location);
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(async () => {
    const { options, max } = geometry();
    const win = new BrowserWindow({
      ...options,
      show: !demo,
      backgroundColor: "#101114",
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "../preload/index.js"),
        additionalArguments: demo ? ["--rewind-demo"] : [],
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
        spellcheck: false,
      },
    });
    win.removeMenu();
    remember(win);
    if (max) win.maximize();
    if (demo) {
      try {
        await seedDemo(app.getPath("userData"));
      } catch (err) {
        console.error("Demo", err);
        void dialog.showMessageBox(win, {
          type: "error",
          message: "Ошибка демопроекта / Demo failed",
          detail: String(err),
        });
      }
      win.show();
      win.setTitle("Rewind · Demo");
      win.on("page-title-updated", (e) => {
        e.preventDefault();
        win.setTitle("Rewind · Demo");
      });
    }
    ipcMain.handle("demo", (event) => {
      if (demo || !isPrimaryFrame(win, event)) throw Error("FRAME");
      return new Promise<void>((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [
            ...(!app.isPackaged ? [app.getAppPath()] : []),
            "--user-data-dir=" + app.getPath("userData"),
            "--rewind-demo",
          ],
          { stdio: "ignore", detached: true, windowsHide: true },
        );
        child.once("error", reject);
        child.once("spawn", () => {
          child.unref();
          resolve();
        });
      });
    });
    movies(win);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-frame-navigate", (e) => e.preventDefault());
    win.webContents.on("will-redirect", (e) => e.preventDefault());
    win.webContents.on("will-attach-webview", (e) => e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((wc, permission, cb) =>
      cb(wc === win.webContents && permission === "fullscreen"),
    );
    win.webContents.session.setPermissionCheckHandler(
      (wc, permission, _origin, details) =>
        wc === win.webContents &&
        permission === "fullscreen" &&
        details.isMainFrame,
    );
    if (app.isPackaged)
      win.webContents.session.webRequest.onBeforeRequest(
        { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
        (_request, callback) => callback({ cancel: true }),
      );
    const worker = new Worker(path.join(__dirname, "worker.js"), {
      workerData: path.join(app.getPath("userData"), "vault"),
    });
    const queue = new BrowserQueue(worker);
    let seq = 0;
    const pending = new Map<
      number,
      { resolve: (value: unknown) => void; reject: (err: Error) => void }
    >();
    worker.on("message", (msg) => {
      if (msg.cancel) {
        queue.cancel(msg.cancel);
        return;
      }
      if (msg.job) {
        queue.add(msg.job);
        return;
      }
      if (msg.tree) {
        if (!win.isDestroyed()) win.webContents.send("tree", msg.tree);
        return;
      }
      if (msg.update) {
        if (!win.isDestroyed()) win.webContents.send("updated");
        return;
      }
      const task = pending.get(msg.seq);
      if (msg.error) task?.reject(Error(msg.error));
      else task?.resolve(msg.value);
      pending.delete(msg.seq);
    });
    worker.on("error", (err) => {
      dialog.showErrorBox("Rewind", String(err));
      app.quit();
    });
    function dispatch(message: { r: Request } | { work: ProposalWork }) {
      return new Promise<unknown>((resolve, reject) => {
        pending.set(++seq, { resolve, reject });
        worker.postMessage({ seq, ...message });
      });
    }
    analysis(
      win,
      path.join(app.getPath("userData"), "vault"),
      (work) => dispatch({ work }) as Promise<ProposalPreview | undefined>,
    );
    regression(
      win,
      path.join(app.getPath("userData"), "regression.sqlite"),
      (id) =>
        dispatch({ r: { op: "regressionConfig", id } }) as ReturnType<
          Parameters<typeof regression>[2]
        >,
    );
    ipcMain.handle("run", (event, value: unknown) => {
      if (!isPrimaryFrame(win, event)) throw Error("FRAME");
      const r = validateRequest(value);
      return dispatch({ r }).then(async (value) => {
        if (r.op !== "launch") return value;
        if (
          r.tool === "reveal" &&
          typeof value === "string" &&
          path.isAbsolute(value)
        ) {
          shell.showItemInFolder(value);
          return;
        }
        if (
          r.tool === "folder" &&
          typeof value === "string" &&
          path.isAbsolute(value)
        ) {
          if (await shell.openPath(value)) throw Error("PATH");
        } else if (
          r.tool === "github" &&
          typeof value === "string" &&
          /^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/.test(value)
        )
          await shell.openExternal(value);
      });
    });
    ipcMain.handle("folder", async (event) => {
      if (!isPrimaryFrame(win, event)) throw Error("FRAME");
      return (
        await dialog.showOpenDialog(win, { properties: ["openDirectory"] })
      ).filePaths[0];
    });
    ipcMain.handle("save-png", async (event, png: Uint8Array) => {
      if (
        !isPrimaryFrame(win, event) ||
        !(png instanceof Uint8Array) ||
        png.length > 128 * 1024 ** 2 ||
        Buffer.from(png.subarray(0, 8)).toString("hex") !== "89504e470d0a1a0a"
      )
        throw Error("PNG");
      const result = await dialog.showSaveDialog(win, {
        defaultPath: "Rewind-" + Date.now() + ".png",
        filters: [{ name: "PNG", extensions: ["png"] }],
      });
      if (!result.filePath || result.canceled) return false;
      if (!result.filePath.toLowerCase().endsWith(".png")) throw Error("PNG");
      await writeFile(result.filePath, png, { flag: "wx", flush: true });
      return true;
    });
    app.on("second-instance", () => {
      win.restore();
      win.focus();
    });
    win.on("closed", () => app.quit());
    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL)
      void win.loadURL(process.env.ELECTRON_RENDERER_URL);
    else void win.loadFile(path.join(__dirname, "../renderer/index.html"));
  });
