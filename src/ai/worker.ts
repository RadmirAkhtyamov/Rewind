import { mapped } from "./mapped.ts";
import { workerData, parentPort } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Indexer } from "./indexer.ts";
import type { Operation } from "./model.ts";
import { report, versions } from "./history.ts";
import { build } from "./build.ts";
import { restoreScope } from "./restoreScope.ts";
import { buildRestore } from "./restoreBuild.ts";
const port = parentPort!;
const db = new DatabaseSync(path.join(workerData, "history.sqlite"), {
  readOnly: true,
});
db.exec("PRAGMA busy_timeout=3000");
const engine = new Indexer(
  {
    db,
    location: workerData,
    settings: () =>
      JSON.parse(
        String(
          db.prepare("SELECT data FROM prefs WHERE id=1").get()?.data ||
            '{"exclude":""}',
        ),
      ),
  },
  (d, t) => port.postMessage({ progress: [d, t] }),
);
function handle(r: Operation) {
  if (r.op === "restore-scope") return restoreScope(engine, r.selection).scope;
  if (r.op === "restore-build") return buildRestore(engine, r.selection);
  if (r.op === "trace") {
    const src = engine.index(r.ref, r.path, false, true),
      u = src.map.get(r.path);
    if (!u) throw Error("STALE");
    return versions(engine, src, u, r.name, true);
  }
  if (r.op === "mapped") return mapped(engine, r.ref, r.source);
  if (r.op === "options") return engine.options(r.id, r.set);
  if (r.op === "index") {
    const { units, stack, parsed, skipped } = engine.index(
      r.ref,
      r.priority,
      r.force,
    );
    return { units, stack, parsed, skipped };
  }
  if (r.op === "report") return report(engine, r.selection);
  if (r.op === "build") return build(engine, r.selection);
  throw Error("REQUEST");
}
let media = false;
port.on("message", ({ key, r }) => {
  try {
    if (!media && (r.op === "restore-scope" || r.op === "restore-build")) {
      db.prepare("ATTACH DATABASE ? AS media").run(
        pathToFileURL(path.join(workerData, "visual.sqlite")).href + "?mode=ro",
      );
      media = true;
    }
    db.exec("BEGIN");
    const value = handle(r);
    db.exec("COMMIT");
    port.postMessage({ key, value });
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    port.postMessage({
      key,
      error: String(e).split(" ").slice(0, 2).join(" "),
    });
  }
});
