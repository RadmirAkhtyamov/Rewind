import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

export function isPrimaryFrame(win: BrowserWindow, event: IpcMainInvokeEvent) {
  return (
    !win.isDestroyed() &&
    event.sender === win.webContents &&
    event.senderFrame !== null &&
    event.senderFrame === win.webContents.mainFrame
  );
}
