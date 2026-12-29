import { app, screen, type BrowserWindow } from "electron";
import fs from "node:fs";
import path from "node:path";
const file = () => path.join(app.getPath("userData"), "window.json");
export function geometry() {
  let saved: Partial<Electron.Rectangle> & { max?: boolean } = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), "utf8"));
    if (
      [parsed.x, parsed.y, parsed.width, parsed.height].every(
        Number.isSafeInteger,
      ) &&
      parsed.width > 0 &&
      parsed.height > 0
    )
      saved = parsed;
  } catch {
    /* First launch or a truncated preferences file. */
  }
  const bounds =
    saved.x === undefined
      ? screen.getPrimaryDisplay().workArea
      : screen.getDisplayMatching(saved as Electron.Rectangle).workArea;
  const minWidth = Math.min(900, bounds.width),
    minHeight = Math.min(600, bounds.height);
  const width = Math.max(minWidth, Math.min(saved.width ?? 1280, bounds.width));
  const height = Math.max(
    minHeight,
    Math.min(saved.height ?? 800, bounds.height),
  );
  const x = Math.min(
    bounds.x + bounds.width - width,
    Math.max(
      bounds.x,
      saved.x ?? Math.round(bounds.x + (bounds.width - width) / 2),
    ),
  );
  const y = Math.min(
    bounds.y + bounds.height - height,
    Math.max(
      bounds.y,
      saved.y ?? Math.round(bounds.y + (bounds.height - height) / 2),
    ),
  );
  return {
    options: { x, y, width, height, minHeight, minWidth },
    max: saved.max === true,
  };
}
export function remember(win: BrowserWindow) {
  win.on("close", () => {
    try {
      const temp = file() + "." + process.pid;
      fs.writeFileSync(
        temp,
        JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() }),
        { flag: "wx", flush: true },
      );
      fs.renameSync(temp, file());
    } catch (e) {
      console.warn("Window state", e);
    }
  });
}
