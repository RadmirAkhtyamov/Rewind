import { explore } from "./explorer.ts";
import { diffLines } from "diff";
import { Workspace } from "./workspace.ts";
import { recoverMoves } from "./variants.ts";
import { head } from "./git.ts";
import { checkedRoot } from "./capture.ts";
import { Restore } from "./restore.ts";
import { VisualStore } from "./visualStore.ts";
import { exportCopy } from "./export.ts";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { detect, rootOf, identity } from "./files.ts";
import type { Request, Settings, Project } from "../shared.ts";

import { capture } from "./capture.ts";
import {
  schemaVersion,
  upgrade,
  changes,
  revisions,
  preview,
  prune,
  verify,
} from "./storage.ts";
const hash = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
const defaults: Settings = {
  lang: "ru",
  theme: "dark",
  delay: 10,
  quota: 4096,
  exclude: "",
  grid: true,
};
export class Engine {
  private totals = new Map<
    number,
    { count: number; last: number; bytes: number }
  >();
  private projectSize(id: number, count: number, last: number) {
    const saved = this.totals.get(id);
    if (saved && saved.count === count && saved.last === last)
      return saved.bytes;
    const bytes = Number(
      this.db
        .prepare(
          "SELECT coalesce(sum(length(data)),0) n FROM objects WHERE hash IN (SELECT hash FROM files JOIN shots ON shots.id=files.shot WHERE shots.project=?)",
        )
        .get(id)?.n,
    );
    this.totals.set(id, { count, last, bytes });
    return bytes;
  }
  private workspace = new Workspace();
  private consent?: string;
  media?: VisualStore;
  onShot?: (id: number) => void;
  restore: Restore;
  db: DatabaseSync;
  location: string;
  errors: Record<number, string> = {};
  constructor(location: string) {
    fs.mkdirSync(location, { recursive: true });
    this.location = fs.realpathSync.native(location);
    this.db = new DatabaseSync(path.join(location, "history.sqlite"));
    try {
      const version = schemaVersion(this.db);
      this.db
        .exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS prefs(id INTEGER PRIMARY KEY,data TEXT);
 CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY,path TEXT UNIQUE,name TEXT,stack TEXT,fav INTEGER DEFAULT 0,active INTEGER DEFAULT 1,opened INTEGER);
 CREATE TABLE IF NOT EXISTS shots(id INTEGER PRIMARY KEY,project INTEGER REFERENCES projects,time INTEGER,label TEXT,changes INTEGER,pinned INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS timeline ON shots(project,id);
 CREATE TABLE IF NOT EXISTS objects(hash TEXT PRIMARY KEY,data BLOB);
 CREATE TABLE IF NOT EXISTS files(shot INTEGER REFERENCES shots,path TEXT,hash TEXT REFERENCES objects,PRIMARY KEY(shot,path)) WITHOUT ROWID;`);
      upgrade(this.db, version);
    } catch (error) {
      this.db.close();
      throw error;
    }
    this.restore = new Restore(this);
    recoverMoves(this);
    try {
      this.media = new VisualStore(this);
    } catch {
      this.media = undefined;
    }
  }
  settings(): Settings {
    return {
      ...defaults,
      ...JSON.parse(
        String(
          this.db.prepare("SELECT data FROM prefs WHERE id=1").get()?.data ??
            JSON.stringify(defaults),
        ),
      ),
    };
  }
  roots() {
    return this.db
      .prepare("SELECT * FROM projects WHERE active=1")
      .all() as unknown as Project[];
  }
  run(r: Request): unknown {
    const sql = (q: string) => this.db.prepare(q);
    switch (r.op) {
      case "list":
        return {
          projects:
            sql(`SELECT p.*,v.archived,v.family,count(s.id) count,max(s.time) latest,
 max(s.id) lastShot,(SELECT gitBranch FROM shots WHERE project=p.id ORDER BY id DESC LIMIT 1) branch
 FROM projects p LEFT JOIN variants v ON v.id=p.id LEFT JOIN shots s ON p.id=s.project WHERE coalesce(v.removed,0)=0 GROUP BY p.id ORDER BY opened DESC`)
              .all()
              .map((row) => ({
                ...row,
                size: this.projectSize(
                  Number(row.id),
                  Number(row.count),
                  Number(row.lastShot),
                ),
                cover: this.media
                  ? sql(
                      "SELECT * FROM media.frames WHERE project=? ORDER BY shot DESC,id DESC LIMIT 1",
                    ).get(row.id)
                  : undefined,
                restore: this.restore.state(Number(row.id)),
              })),
          settings: this.settings(),
          location: this.location,
          errors: this.errors,
          used: Number(
            sql(
              "SELECT (page_count-freelist_count)*page_size AS n FROM pragma_page_count,pragma_freelist_count,pragma_page_size",
            ).get()?.n,
          ),
          bytes: fs
            .readdirSync(this.location)
            .filter((n) => n.startsWith("history.sqlite"))
            .reduce(
              (n, f) => n + fs.statSync(path.join(this.location, f)).size,
              0,
            ),
        };
      case "settings": {
        const { lang, theme, delay, quota, exclude, grid } = r.value;
        if (
          !["ru", "en"].includes(lang) ||
          !["dark", "light", "system"].includes(theme) ||
          !Number.isInteger(delay) ||
          delay < 2 ||
          delay > 3600 ||
          !Number.isSafeInteger(quota) ||
          quota < 1 ||
          quota > 1048576 ||
          typeof exclude !== "string" ||
          exclude.length > 8192 ||
          typeof grid !== "boolean"
        )
          throw Error("SETTINGS");
        sql("INSERT OR REPLACE INTO prefs VALUES(1,?)").run(
          JSON.stringify({ lang, theme, delay, quota, exclude, grid }),
        );
        return;
      }
      case "add": {
        const root = rootOf(r.path, this.location);
        if (
          sql(
            "SELECT 1 FROM projects p JOIN variants v ON v.id=p.id WHERE p.path=? AND (v.archived=1 OR v.removed=1)",
          ).get(root)
        )
          throw Error("STALE");
        return sql(
          "INSERT INTO projects(path,name,stack,opened,identity) VALUES(?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET opened=excluded.opened RETURNING id",
        ).get(
          root,
          path.basename(root),
          detect(root),
          Date.now(),
          identity(root),
        )!.id;
      }
      case "open":
        sql("UPDATE projects SET opened=? WHERE id=?").run(Date.now(), r.id);
        return;
      case "fav":
        sql("UPDATE projects SET fav=1-fav WHERE id=?").run(r.id);
        return;
      case "active":
        if (
          sql(
            "SELECT 1 FROM variants WHERE id=? AND (archived=1 OR removed=1)",
          ).get(r.id)
        )
          throw Error("STALE");
        sql("UPDATE projects SET active=1-active WHERE id=?").run(r.id);
        delete this.errors[r.id];
        return;
      case "pin":
        sql("UPDATE shots SET pinned=1-pinned WHERE id=?").run(r.id);
        return;
      case "history":
        return sql("SELECT * FROM shots WHERE project=? ORDER BY id DESC").all(
          r.id,
        );
      case "metrics": {
        const n = sql("select count(*) n from files where shot=?").get(
          r.shot,
        )?.n;
        const prev = Number(
          sql(
            "select max(id) n from shots where project=(select project from shots where id=?) and id<?",
          ).get(r.shot, r.shot)?.n,
        );
        let plus = 0,
          minus = 0,
          partial = false;
        for (const item of changes(this.db, prev, r.shot)) {
          const read = (id: number) =>
            this.run({ op: "read", id, path: String(item.path) }) as string;
          try {
            const diff = diffLines(read(prev), read(r.shot), {
              timeout: 100,
              maxEditLength: 8000,
            });
            if (!diff) {
              partial = true;
              continue;
            }
            for (const d of diff) {
              if (d.added) plus += d.count;
              if (d.removed) minus += d.count;
            }
          } catch {
            partial = true;
          }
        }
        return {
          files: String(n),
          lines: "+" + plus + " −" + minus + (partial ? " *" : ""),
        };
      }
      case "changes":
        return changes(this.db, r.from, r.to);
      case "plan":
        return this.restore.plan(r.id, r.shot, r.paths);
      case "undo":
        return this.restore.plan(r.id, 0, undefined, true);
      case "inspect":
        return this.restore.inspect(r.token, r.path);
      case "apply":
        return this.restore.apply(r.token, r.accept, r.hunks);
      case "verify":
        return verify(this.db);
      case "preview": {
        const plan = preview(this.db, r.id, r.days);
        this.consent = JSON.stringify(plan);
        return plan;
      }
      case "prune": {
        if (!this.consent || this.consent !== JSON.stringify(r.plan))
          throw Error("STALE");
        this.consent = undefined;
        if (!this.media) throw Error("MEDIA_DB");
        prune(this.db, r.plan);
        this.totals.clear();
        this.media.gc();
        return;
      }
      case "revisions":
        return revisions(this.db, r.id, r.path);
      case "annotate": {
        const label = r.label.trim();
        const note = r.note.trim();
        if (label.length > 120 || note.length > 4000) throw Error("LIMIT_NOTE");
        if (
          !sql(
            "UPDATE shots SET label=?,note=? WHERE id=? AND (automatic=1 OR ?<>'')",
          ).run(label, note, r.id, label).changes
        )
          throw Error("STALE");
        return;
      }
      case "export":
        return exportCopy(this.db, this.location, r.id, r.parent, r.only);
      case "tree":
      case "source":
        return explore(this, r);
      case "read": {
        const row = sql(
          "SELECT hash,data FROM files JOIN objects USING(hash) WHERE shot=? AND path=?",
        ).get(r.id, r.path);
        if (!row) return "";
        const bytes = row.data as Uint8Array;
        if (hash(bytes) !== row.hash) throw Error("INTEGRITY");
        if (bytes.length > 512 * 1024 || bytes.includes(0))
          throw Error("BINARY");
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      }
      case "snapshot":
        this.capture(r.id, r.label || "Manual");
        return;
      case "repo":
      case "family":
      case "createVariant":
      case "editVariant":
      case "archive":
      case "removeVariant":
      case "compareRefs":
      case "refFile":
      case "transfer":
      case "launch":
      case "dismissJob":
        return this.workspace.run(this, r);
      case "regressionConfig": {
        if (!this.media || !Number.isSafeInteger(r.id) || r.id < 1)
          throw Error("PATH");
        const root = checkedRoot(this.db, this.location, r.id);
        const identity = sql("SELECT identity FROM projects WHERE id=?").get(
          r.id,
        )?.identity;
        const owner = hash(Buffer.from(JSON.stringify([r.id, root, identity])));
        return { owner, config: this.media.config(r.id) };
      }
      default:
        if (!this.media) throw Error("MEDIA_DB");
        return this.media.run(r);
    }
  }
  capture(
    id: number,
    label: string,
    auto = false,
    paths?: Set<string>,
    sourceOnly = false,
  ) {
    const result = capture(
      this.db,
      this.location,
      this.settings(),
      id,
      label,
      auto,
      paths,
    );
    delete this.errors[id];
    if (result.created && !sourceOnly) {
      try {
        const point = head(checkedRoot(this.db, this.location, id));
        if (point)
          this.db
            .prepare(
              "UPDATE shots SET gitHead=?,gitBranch=? WHERE id=(SELECT max(id) FROM shots WHERE project=?)",
            )
            .run(point.head, point.branch, id);
      } catch {
        /* Git availability cannot prevent source capture. */
      }
      this.onShot?.(id);
    }
    return result;
  }
}
