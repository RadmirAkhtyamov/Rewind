import { ipcMain, dialog, shell, type BrowserWindow } from "electron";
import { isPrimaryFrame } from "./ipc";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { existsSync } from "node:fs";
import { link, statfs, unlink, stat, open } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { estimate, validate, type Output, type MovieCommand } from "../movie";

const exe = (process.env.PATH || "")
  .split(path.delimiter)
  .filter((d) => path.isAbsolute(d))
  .map((d) =>
    path.join(d, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"),
  )
  .find((p) => existsSync(p));
async function encoder(dir: string, o: Output) {
  if (!exe) throw Error("FFMPEG");
  const { width: w, height: h, fps, quality: q, format: f } = o;
  const hw = ["h264_nvenc", "h264_qsv", "h264_amf"];
  let codec = "libx264";
  if (f === "mp4" && o.gpu)
    for (const c of hw)
      try {
        await promisify(execFile)(
          exe,
          [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=size=" + w + "x" + h,
            "-frames:v",
            "1",
            "-c:v",
            c,
            "-f",
            "null",
            "-",
          ],
          { timeout: 4000, windowsHide: true },
        );
        codec = c;
        break;
      } catch {}
  const options =
    f === "gif"
      ? [
          "-vf",
          "split[s0][s1];[s0]palettegen=stats_mode=single:max_colors=" +
            Math.round(256 - (q - 14) * 9) +
            "[p];[s1][p]paletteuse=new=1:dither=bayer",
          "-loop",
          "0",
        ]
      : [
          "-pix_fmt",
          "yuv420p",
          ...(f === "webm"
            ? [
                "-c:v",
                "libvpx-vp9",
                "-deadline",
                "realtime",
                "-cpu-used",
                "5",
                "-b:v",
                "0",
                "-crf",
                String(q + 9),
              ]
            : codec === "libx264"
              ? ["-c:v", codec, "-preset", "veryfast", "-crf", String(q)]
              : [
                  "-c:v",
                  codec,
                  "-b:v",
                  String(Math.round((estimate(o) * 8 * fps) / o.count)),
                ]),
        ];
  const name = "Rewind-" + randomUUID(),
    dest = path.join(dir, name + "." + f),
    tmp = name + ".partial." + f,
    file = path.join(dir, tmp);
  // Pass an exclusive file descriptor so Windows path limits of a codec
  // cannot redirect or truncate the output name.
  const handle = await open(file, "wx");
  const child = spawn(
    exe,
    [
      "-v",
      "error",
      "-n",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      w + "x" + h,
      "-r",
      String(fps),
      "-i",
      "pipe:0",
      "-threads",
      "4",
      ...options,
      ...(f === "mp4" ? ["-movflags", "frag_keyframe+empty_moov"] : []),
      "-f",
      f,
      "pipe:1",
    ],
    { windowsHide: true, stdio: ["pipe", handle.fd, "pipe"] },
  );
  const release = handle.close();
  let failure = "",
    count = 0,
    stopped = false;
  child.stderr!.on("data", (b) => (failure = (failure + b).slice(-600)));
  child.stdin!.on("error", () => {});
  const closed = new Promise<boolean>((resolve) => {
    child.on("error", (e) => {
      failure = String(e);
      resolve(false);
    });
    child.once("close", (c) => resolve(c === 0));
  });
  async function cancel() {
    stopped = true;
    child.kill();
    await closed;
    await release;
    await unlink(file).catch(() => {});
  }
  return {
    cancel,
    async send(data: Uint8Array) {
      if (
        !(data instanceof Uint8Array) ||
        data.length !== w * h * 4 ||
        ++count > o.count ||
        stopped
      )
        throw Error("FRAME");
      if (count % 30 === 1) await space(dir, 0);
      if (!child.stdin!.writable) throw Error(failure || "FFMPEG");
      await new Promise<void>((ok, no) =>
        child.stdin!.write(data, (e) =>
          e ? no(Error(failure || "FFMPEG")) : ok(),
        ),
      );
    },
    async finish() {
      await release;
      child.stdin!.end();
      if (
        !(await closed) ||
        count !== o.count ||
        stopped ||
        !(await stat(file)).size
      )
        throw Error(failure || "FFMPEG");
      await link(file, dest);
      await unlink(file);
      return dest;
    },
  };
}
async function space(dir: string, bytes: number) {
  const s = await statfs(dir);
  if (s.bavail * s.bsize < bytes + 32 * 1024 ** 2) throw Error("SPACE");
}
export function movies(win: BrowserWindow) {
  let job: Awaited<ReturnType<typeof encoder>> | undefined,
    last = "",
    starting = false;
  win.on("close", (e) => {
    if (!job) return;
    e.preventDefault();
    void job.cancel().finally(() => {
      job = undefined;
      if (!win.isDestroyed()) win.close();
    });
  });
  ipcMain.handle("movie", async (e, r: MovieCommand) => {
    if (!isPrimaryFrame(win, e)) throw Error("FRAME");
    switch (r.op) {
      case "available":
        return exe || "";
      case "start": {
        if (job || starting) throw Error("BUSY");
        starting = true;
        try {
          validate(r.output);
          const dir = (
            await dialog.showOpenDialog(win, {
              properties: ["openDirectory", "createDirectory"],
            })
          ).filePaths[0];
          if (!dir) return "";
          await space(dir, estimate(r.output));
          job = await encoder(dir, r.output);
          return "ok";
        } finally {
          starting = false;
        }
      }
      case "open":
        if (last && (await shell.openPath(last))) throw Error("OPEN");
        break;
      case "folder":
        if (last) shell.showItemInFolder(last);
        break;
      case "cancel":
        await job?.cancel();
        job = undefined;
        break;
      case "frame":
        if (!job) throw Error("STOP");
        await job.send(r.data);
        break;
      case "finish":
        if (!job) throw Error("STOP");
        last = await job.finish();
        job = undefined;
        return last;
    }
    return "";
  });
}
