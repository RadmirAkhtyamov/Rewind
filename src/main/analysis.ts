import { providers } from "./providers";
import type { Output } from "../ai/model.ts";
import type {
  ProposalAction,
  ProposalInput,
  ProposalPreview,
  RestoreExport,
  RestoreOutput,
} from "../ai/restoreModel.ts";
import type { ProposalWork } from "./proposal.ts";
import { restoreProposal } from "../ai/restoreProposal.ts";
import { clipboard, ipcMain, dialog, type BrowserWindow } from "electron";
import { isPrimaryFrame } from "./ipc";
import { Worker } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { realpath, writeFile } from "node:fs/promises";
import type { Operation } from "../ai/model.ts";
import { inside } from "./files";
import { checkedRoot } from "./capture";

export function analysis(
  win: BrowserWindow,
  location: string,
  proposalWork: (work: ProposalWork) => Promise<ProposalPreview | undefined>,
) {
  let worker: Worker | undefined,
    idle: ReturnType<typeof setTimeout> | undefined;
  const jobs = new Map<
    string,
    {
      promise: Promise<unknown>;
      done: (r: unknown) => void;
      fail: (e: Error) => void;
    }
  >();
  function stop(reason: string) {
    clearTimeout(idle);
    const old = worker;
    worker = undefined;
    for (const job of jobs.values()) job.fail(Error(reason));
    jobs.clear();
    return old?.terminate();
  }
  win.once("closed", () => void stop("CANCEL"));
  ipcMain.handle("cancel-analysis", async (event) => {
    if (!isPrimaryFrame(win, event)) throw Error("FRAME");
    await stop("CANCEL");
  });
  ipcMain.handle("analysis", (event, r: Operation) => {
    if (!isPrimaryFrame(win, event)) throw Error("FRAME");
    return execute(r);
  });
  providers(
    win,
    path.join(location, "..", "providers.sqlite"),
    (selection) => execute({ op: "build", selection }) as Promise<Output>,
    (selection) =>
      execute({ op: "restore-build", selection }) as Promise<RestoreOutput>,
  );
  function execute(r: Operation) {
    const key = JSON.stringify(r);
    if (key.length > 256000 || jobs.size > 24) throw Error("LIMIT");
    if (jobs.has(key)) return jobs.get(key)!.promise;
    clearTimeout(idle);
    if (!worker) {
      const w = new Worker(path.join(__dirname, "analysis.js"), {
        workerData: location,
        resourceLimits: { maxOldGenerationSizeMb: 512 },
      });
      worker = w;
      w.on("message", (m) => {
        if (w !== worker) return;
        if (m.progress) {
          if (!win.isDestroyed())
            win.webContents.send("ai-progress", ...m.progress);
          return;
        }
        const j = jobs.get(m.key);
        jobs.delete(m.key);
        if (m.error) j?.fail(Error(m.error));
        else j?.done(m.value);
        if (!jobs.size) idle = setTimeout(() => void stop("IDLE"), 120000);
      });
      w.on("error", () => {
        if (worker === w) void stop("ANALYSIS");
      });
      w.on("exit", () => {
        if (worker === w) void stop("ANALYSIS");
      });
    }
    let resolve!: (r: unknown) => void, reject!: (e: Error) => void;
    const promise = new Promise<unknown>((a, b) => {
      resolve = a;
      reject = b;
    });
    jobs.set(key, { promise, done: resolve, fail: reject });
    worker.postMessage({ key, r });
    return promise;
  }
  async function rebuild(input: RestoreExport) {
    if (!input?.selection || typeof input.taskId !== "string")
      throw Error("REQUEST");
    const output = (await execute({
      op: "restore-build",
      selection: input.selection,
    })) as RestoreOutput;
    if (output.task.taskId !== input.taskId) throw Error("STALE");
    return output;
  }
  let review:
    | {
        input: ProposalInput;
        token: string;
        policy: string;
        expires: number;
      }
    | undefined;
  let busy = false;
  ipcMain.handle("proposal", async (event, action: ProposalAction) => {
    if (!isPrimaryFrame(win, event)) throw Error("FRAME");
    if (action?.op === "dismiss") {
      if (review?.token === action.token) {
        review = undefined;
        await proposalWork({ op: "proposal-dismiss", token: action.token });
      }
      return;
    }
    if (busy) throw Error("BUSY");
    busy = true;
    try {
      if (action?.op === "preview") {
        const previous = review;
        review = undefined;
        if (previous)
          await proposalWork({ op: "proposal-dismiss", token: previous.token });
        const { input } = action;
        if (typeof input?.raw !== "string" || input.raw.length > 65536)
          throw Error("LIMIT");
        const { task, policy } = await rebuild(input);
        restoreProposal(input.raw, task);
        const preview = await proposalWork({
          op: "proposal-preview",
          task,
          policy,
          raw: input.raw,
        });
        if (!preview) throw Error("INTEGRITY");
        if (preview.token)
          review = {
            input,
            token: preview.token,
            policy: JSON.stringify(policy),
            expires: Date.now() + 300000,
          };
        return preview;
      }
      if (action?.op !== "confirm" || !review || review.token !== action.token)
        throw Error("STALE");
      const approval = review;
      review = undefined;
      try {
        if (Date.now() >= approval.expires) throw Error("STALE");
        const { task, policy } = await rebuild(approval.input);
        restoreProposal(approval.input.raw, task);
        if (
          Date.now() >= approval.expires ||
          JSON.stringify(policy) !== approval.policy
        )
          throw Error("STALE");
        await proposalWork({ op: "proposal-confirm", token: approval.token });
      } finally {
        await proposalWork({ op: "proposal-dismiss", token: approval.token });
      }
    } finally {
      busy = false;
    }
  });
  ipcMain.handle("copy-context", (event, text: string) => {
    if (
      !isPrimaryFrame(win, event) ||
      typeof text !== "string" ||
      text.length > 16000000
    )
      throw Error("REQUEST");
    clipboard.writeText(text);
  });
  ipcMain.handle(
    "export-context",
    async (event, input: string | RestoreExport, ext: string) => {
      if (!isPrimaryFrame(win, event)) throw Error("FRAME");
      const restore = typeof input !== "string";
      if (restore) ext = input?.raw === undefined ? "md" : "json";
      if (
        !["md", "txt", "json"].includes(ext) ||
        (restore
          ? !input?.selection || typeof input.taskId !== "string"
          : input.length > 16000000)
      )
        throw Error("REQUEST");
      const result = await dialog.showSaveDialog(win, {
        defaultPath: restore
          ? ext === "md"
            ? "rewind-restore-task.md"
            : "rewind-restore-proposal.json"
          : "rewind-context." + ext,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (!result.filePath || result.canceled) return false;
      if (path.extname(result.filePath).toLowerCase() !== "." + ext)
        throw Error("PATH");
      let dest = result.filePath;
      let text: string;
      if (restore) {
        const { task, out } = await rebuild(input);
        text =
          input.raw === undefined
            ? out.prompt
            : JSON.stringify(
                {
                  task,
                  proposal: restoreProposal(input.raw, task),
                },
                null,
                2,
              ) + "\n";
        const parent = await realpath(path.dirname(dest));
        const db = new DatabaseSync(path.join(location, "history.sqlite"), {
          readOnly: true,
        });
        try {
          const root = checkedRoot(db, location, task.to.id);
          if (inside(root, parent) || inside(location, parent))
            throw Error("PATH");
        } finally {
          db.close();
        }
        dest = path.join(parent, path.basename(dest));
      } else text = input;
      await writeFile(dest, text, { flag: "wx", flush: true });
      return true;
    },
  );
}
