import { collect } from "./collect";
import { BrowserWindow, session, type Session } from "electron";
import { capturePng, emulate, stableCss } from "./capturePng";

import { setTimeout as wait } from "node:timers/promises";
import {
  dimensions,
  validated,
  type Device,
  type Job,
  type Picture,
} from "../visual";
import type { Worker } from "node:worker_threads";

const ready = `(async()=>{
 document.querySelectorAll("img").forEach(i=>i.loading="eager")
 await document.fonts.ready
 try{await Promise.all([...document.images].filter(i=>i.currentSrc||i.src).map(i=>i.decode()))}catch{return "ASSETS"}
 if([...document.fonts].some(f=>f.status==="error"))return "ASSETS"
 document.getAnimations().forEach(a=>{try{a.finish()}catch{a.pause();a.currentTime=0}})
 let prev="",count=0
 for(let n=0;n<24;n++){
 await new Promise(resolve=>setTimeout(resolve,80))
 const state=[document.documentElement.scrollWidth,document.documentElement.scrollHeight,document.body.innerText,performance.getEntriesByType("resource").length].join("|")
 count=state===prev?count+1:0;prev=state
 if(count>=3&&document.fonts.status==="loaded"&&[...document.images].every(i=>!i.src||i.complete&&i.naturalWidth))return true
 }
 return "UNSTABLE"
})()`;
let needsCleaning = false;
async function clean(ses: Session) {
  await ses.closeAllConnections();
  await ses.clearAuthCache();
  await ses.clearStorageData();
  await ses.clearCache();
  needsCleaning = false;
}
async function capture(
  job: Job,
  route: string,
  device: Device,
): Promise<Picture> {
  const c = validated(job.config);
  const [width, height] = dimensions(c, device);
  const ses = session.fromPartition("ark-capture", { cache: false });
  if (needsCleaning) await clean(ses);
  needsCleaning = true;
  ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDisplayMediaRequestHandler((_request, callback) => callback(null));
  ses.setSpellCheckerEnabled(false);
  ses.on("will-download", (e) => e.preventDefault());
  ses.webRequest.onBeforeRequest((d, cb) => {
    try {
      const u = new URL(d.url);
      const ok =
        d.url === "about:blank" ||
        (!u.username && !u.password && u.origin === c.origin) ||
        (u.protocol === "ws:" && "http://" + u.host === c.origin) ||
        ["data:", "blob:"].includes(u.protocol);
      cb({ cancel: !ok });
    } catch {
      cb({ cancel: true });
    }
  });
  ses.webRequest.onHeadersReceived((request, callback) => {
    const responseHeaders = Object.fromEntries(
      Object.entries(request.responseHeaders ?? {}).filter(
        ([name]) => name.toLowerCase() !== "x-dns-prefetch-control",
      ),
    );
    callback({
      responseHeaders: {
        ...responseHeaders,
        "x-dns-prefetch-control": ["off"],
      },
    });
  });
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    webPreferences: {
      session: ses,
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      webSecurity: true,
      disableDialogs: true,
      webviewTag: false,
      spellcheck: false,
      devTools: false,
    },
  });
  const web = win.webContents;
  web.setWindowOpenHandler(() => ({ action: "deny" }));
  web.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  web.on("will-frame-navigate", (e) => {
    if (e.isMainFrame) e.preventDefault();
  });
  web.on("will-redirect", (e) => e.preventDefault());
  let timer: NodeJS.Timeout | undefined;
  let stage = "start";
  const task = async () => {
    stage = "blank";
    await ses.setProxy({ mode: "direct" });
    await win.loadURL("about:blank");
    stage = "debug";
    const surface = { width, height, scale: c.scale, full: c.full };
    await emulate(web, surface, device === "Mobile" || device === "Tablet");
    await web.debugger.sendCommand("Page.addScriptToEvaluateOnNewDocument", {
      source: `for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection"]) {
        Object.defineProperty(globalThis, name, { value: undefined, configurable: false });
      }`,
    });
    const url = new URL(route, c.origin).href;
    let status = 0;
    web.on("did-navigate", (_event, _url, code) => {
      status = code;
    });
    stage = "load";
    await win.loadURL(url);
    if (status < 200 || status >= 400 || web.getURL() !== url)
      throw Error("PAGE");
    await web.insertCSS(stableCss, { cssOrigin: "user" });
    stage = "render";
    const state = await web.executeJavaScriptInIsolatedWorld(997, [
      { code: ready },
    ]);
    if (state !== true) throw Error(String(state));
    stage = "png";
    const inspect = async (
      w: number,
      h: number,
      x: number,
      y: number,
    ): Promise<string | undefined> => {
      if (!c.elements) return;
      try {
        const result = await web.executeJavaScriptInIsolatedWorld(997, [
          {
            code:
              "(" + collect.toString() + ")(" + [w, h, x, y].join(",") + ")",
          },
        ]);
        if (typeof result === "string" && result.length < 5000000)
          return result;
      } catch {
        /* Geometry is optional. Preserve the PNG. */
      }
    };
    const { png, image, captured, structure, size } = await capturePng(
      web,
      surface,
      inspect,
    );
    if (web.getURL() !== url || web.isLoadingMainFrame()) throw Error("PAGE");
    const cover = image.crop({
      x: 0,
      y: 0,
      width: size.width,
      height: Math.min(size.height, Math.ceil(size.width * 1.6)),
    });
    const thumb = cover
      .resize({ width: Math.min(360, size.width), quality: "good" })
      .toPNG();
    return { structure, captured, png, thumb, route, device, ...size };
  };
  try {
    return await Promise.race([
      task(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("TIMEOUT " + stage)), 12000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    if (!win.isDestroyed()) win.destroy();
    ses.webRequest.onBeforeRequest((_d, cb) => cb({ cancel: true }));
    ses.webRequest.onHeadersReceived(null);
    ses.removeAllListeners("will-download");
    await clean(ses);
  }
}
export class BrowserQueue {
  private waiting = new Map<number, Job>();
  private running = false;
  private active?: Job;
  cancel(id: number) {
    this.waiting.delete(id);
    if (this.active?.id === id) this.active = undefined;
  }
  private worker: Worker;
  constructor(worker: Worker) {
    this.worker = worker;
  }
  add(job: Job) {
    this.waiting.set(job.id, job);
    if (!this.running) void this.drain();
  }
  private async drain() {
    this.running = true;
    try {
      while (this.waiting.size) {
        const job = this.waiting.values().next().value!;
        this.active = job;
        this.waiting.delete(job.id);
        const pictures: Picture[] = [];
        let error = "",
          bytes = 0;
        await wait(job.config.delay);
        outer: for (const route of job.config.routes)
          for (const device of job.config.devices) {
            if (!this.active || this.waiting.has(job.id)) break outer;
            try {
              const image = await capture(job, route, device);
              if (
                (bytes += image.png.length + (image.structure?.length || 0)) >
                96 * 1024 ** 2
              ) {
                error = "DIMENSIONS";
                break outer;
              }
              pictures.push(image);
            } catch (e) {
              const msg = String(e);
              error =
                ["TIMEOUT", "DIMENSIONS", "UNSTABLE", "PAGE", "ASSETS"].find(
                  (code) => msg.includes(code),
                ) || "OFFLINE";
              if (error === "OFFLINE" || error === "TIMEOUT") break outer;
            }
          }
        this.active = undefined;
        this.worker.postMessage({ finished: { job, pictures, error } });
      }
    } finally {
      this.running = false;
    }
  }
}
