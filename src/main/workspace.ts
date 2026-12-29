import { verifiedFile } from "./explorer.ts";
import path from "node:path";
import fs from "node:fs";
import { spawn } from "node:child_process";
import type { Engine } from "./engine.ts";
import type { WorkspaceRequest } from "../workspace.ts";
import {
  archive,
  createVariant,
  edit,
  removeVariant,
  group,
  family,
} from "./variants.ts";
import { repository, github } from "./git.ts";
import { Comparisons, latest, rootFor } from "./revisions.ts";
import { prepareTransfer } from "./transfer.ts";

function editor() {
  for (const dir of [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs"),
    process.env.ProgramFiles,
  ]) {
    if (!dir || !path.isAbsolute(dir)) continue;
    for (const app of [
      "Microsoft VS Code/Code.exe",
      "Cursor/Cursor.exe",
      "VSCodium/VSCodium.exe",
      "Zed/Zed.exe",
    ]) {
      const exe = path.join(dir, app);
      if (fs.existsSync(exe)) return exe;
    }
  }
}
export class Workspace {
  private comparisons = new Comparisons();
  run(e: Engine, r: WorkspaceRequest) {
    switch (r.op) {
      case "repo":
        return repository(rootFor(e, r.id), e.location, r.limit);
      case "family":
        return {
          ...group(e, r.id),
          editor: editor()?.split(path.sep).at(-1)?.replace(".exe", ""),
        };
      case "createVariant":
        return createVariant(e, r);
      case "editVariant":
        return edit(e, r.id, r.meta);
      case "archive":
        return archive(e, r.id, r.archived);
      case "removeVariant":
        return removeVariant(e, r);
      case "dismissJob":
        e.db
          .prepare(
            "DELETE FROM variant_jobs WHERE family=? AND dest=? AND id IS NULL",
          )
          .run(family(e, r.id), r.path);
        return;
      case "compareRefs":
        return this.comparisons.compare(e, r.a, r.b);
      case "refFile":
        return this.comparisons.pair(r.token, r.path);
      case "transfer": {
        const { a, b } = this.comparisons.get(r.comparison);
        if (a.ref.id !== r.source || b.ref.id !== r.id) throw Error("STALE");
        return e.restore.plan(
          r.id,
          latest(e, r.source),
          r.paths,
          false,
          prepareTransfer(e, a, b, r.paths),
        );
      }
      case "launch": {
        const root = rootFor(e, r.id);
        if (r.tool === "reveal") return verifiedFile(e, r.id, r.path || "");
        if (r.tool === "editor") {
          const exe = editor();
          if (!exe) throw Error("EDITOR");
          return new Promise<void>((ok, no) => {
            const child = spawn(
              exe,
              [r.path ? verifiedFile(e, r.id, r.path) : root],
              {
                windowsHide: false,
                detached: true,
                stdio: "ignore",
              },
            );
            child.once("error", no);
            child.once("spawn", () => {
              child.unref();
              ok();
            });
          });
        }
        if (r.tool === "folder") return root;
        const url = github(root);
        if (!url) throw Error("GIT");
        return url;
      }
    }
  }
}
