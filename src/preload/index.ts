import { contextBridge, webFrame, ipcRenderer, webUtils } from "electron";
import type { Bridge } from "../shared";
const api: Bridge = {
  regression: (action) => ipcRenderer.invoke("regression", action),
  copyContext: (text) => ipcRenderer.invoke("copy-context", text),
  provider: (a) => ipcRenderer.invoke("providers", a),
  stream: (cb) => {
    const notify = (_: unknown, token: string, text: string) => cb(token, text);
    ipcRenderer.on("provider-stream", notify);
    return () => {
      ipcRenderer.off("provider-stream", notify);
    };
  },
  ai: (r) => ipcRenderer.invoke("analysis", r),
  cancelAI: () => ipcRenderer.invoke("cancel-analysis"),
  progressAI: (cb) => {
    const notify = (_: unknown, d: number, t: number) => cb(d, t);
    ipcRenderer.on("ai-progress", notify);
    return () => {
      ipcRenderer.off("ai-progress", notify);
    };
  },
  saveAI: (text, ext) => ipcRenderer.invoke("export-context", text, ext),
  saveRestore: (input) => ipcRenderer.invoke("export-context", input),
  proposal: (action) => ipcRenderer.invoke("proposal", action),
  zoom: (value) => {
    if (Number.isFinite(value))
      webFrame.setZoomFactor(Math.min(1.5, Math.max(0.75, value / 100)));
  },
  demo: () => ipcRenderer.invoke("demo"),
  isDemo: process.argv.includes("--rewind-demo"),
  movie: (r) => ipcRenderer.invoke("movie", r),
  run: (r) => ipcRenderer.invoke("run", r),
  savePng: (png) => ipcRenderer.invoke("save-png", png),
  folder: () => ipcRenderer.invoke("folder"),
  path: (file) => webUtils.getPathForFile(file),
  watch: (cb) => {
    const notify = (_: unknown, id: number) => cb(id);
    ipcRenderer.on("tree", notify);
    return () => {
      ipcRenderer.off("tree", notify);
    };
  },
  updated: (cb) => {
    const notify = () => cb();
    ipcRenderer.on("updated", notify);
    return () => {
      ipcRenderer.off("updated", notify);
    };
  },
};
contextBridge.exposeInMainWorld("ark", api);
