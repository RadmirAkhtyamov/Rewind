import { install, purge, store, elements, bind } from "./structures.ts";
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import {
  defaults,
  validated,
  dimensions,
  type Config,
  type Job,
  type Picture,
  type VisualRequest,
} from "../visual.ts";
import { transaction } from "./storage.ts";
import { scan } from "./files.ts";
import { checkedRoot } from "./capture.ts";
import type { Engine } from "./engine.ts";

const hash = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
export class VisualStore {
  private db: DatabaseSync;
  private engine: Engine;
  private review?: { id: number; ids: number[]; cutoff: number };
  private states = new Map<number, string>();
  constructor(engine: Engine) {
    this.db = engine.db;
    this.engine = engine;
    this.db
      .prepare("ATTACH DATABASE ? AS media")
      .run(path.join(engine.location, "visual.sqlite"));
    this.db.exec(`PRAGMA media.journal_mode=WAL;PRAGMA media.synchronous=FULL;
 CREATE TABLE IF NOT EXISTS media.preferences(project INTEGER PRIMARY KEY,json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS media.images(hash TEXT PRIMARY KEY,png BLOB NOT NULL,thumb BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS media.frames(id INTEGER PRIMARY KEY AUTOINCREMENT,project INTEGER,shot INTEGER,route TEXT,device TEXT,hash TEXT REFERENCES images,time INTEGER,width INTEGER,height INTEGER,fav INTEGER DEFAULT 0,full INTEGER,scale REAL,viewport TEXT,UNIQUE(shot,route,device));
 CREATE INDEX IF NOT EXISTS media.by_project ON frames(project,shot);
 CREATE INDEX IF NOT EXISTS media.by_hash ON frames(hash);`);
    install(this.db);
    this.gc();
  }
  gc() {
    this.db.exec(
      "DELETE FROM media.frames WHERE NOT EXISTS(SELECT 1 FROM main.shots WHERE shots.id=frames.shot AND shots.project=frames.project); DELETE FROM media.images WHERE NOT EXISTS(SELECT 1 FROM media.frames WHERE frames.hash=images.hash)",
    );
    purge(this.db);
  }
  status(id: number, status: string) {
    this.states.set(id, status);
  }
  config(id: number): Config {
    const r = this.db
      .prepare("SELECT json FROM media.preferences WHERE project=?")
      .get(id);
    return r ? validated(JSON.parse(String(r.json))) : defaults;
  }
  job(id: number, manual = false): Job | undefined {
    const config = this.config(id);
    if (!manual && !config.auto) return;
    if (!config.origin) throw Error("LOCAL");
    const shot = Number(
      this.db.prepare("SELECT max(id) id FROM shots WHERE project=?").get(id)
        ?.id,
    );
    if (!shot) throw Error("STALE");
    this.status(id, "queued");
    return { id, shot, config };
  }
  current(job: Job) {
    const { id, shot, config } = job;
    const latest = this.db
      .prepare("SELECT max(id) id FROM shots WHERE project=?")
      .get(id)?.id;
    if (
      latest !== shot ||
      JSON.stringify(config) !== JSON.stringify(this.config(id))
    )
      return false;
    const root = checkedRoot(this.db, this.engine.location, id);
    const files = new Map(
      this.db
        .prepare("SELECT path,hash FROM files WHERE shot=?")
        .all(shot)
        .map((r) => [String(r.path), r.hash]),
    );
    scan(root, this.engine.settings().exclude, (name, data) => {
      if (files.get(name) !== hash(data)) throw Error("STALE");
      files.delete(name);
    });
    return files.size === 0;
  }
  private usage(id?: number) {
    const clause = id
      ? " WHERE hash IN(SELECT hash FROM media.frames WHERE project=?)"
      : "";
    return (
      Number(
        this.db
          .prepare(
            "SELECT coalesce(sum(length(data)),0) n FROM media.layouts" +
              (id
                ? " WHERE digest IN (SELECT digest FROM media.geometry g JOIN media.frames f ON g.frame=f.id WHERE project=?)"
                : ""),
          )
          .get(...(id ? [id] : []))?.n,
      ) +
      Number(
        this.db
          .prepare(
            "SELECT coalesce(sum(length(png)+length(thumb)),0) n FROM media.images" +
              clause,
          )
          .get(...(id ? [id] : []))?.n,
      )
    );
  }
  commit(job: Job, pictures: Picture[]) {
    if (!this.current(job)) throw Error("STALE");
    const { id, shot, config } = job;
    transaction(this.db, () => {
      const put = this.db.prepare(
        "INSERT OR IGNORE INTO media.images VALUES(?,?,?)",
      );
      const frame = this.db.prepare(
        "INSERT INTO media.frames(project,shot,route,device,hash,time,width,height,full,scale,viewport) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      );
      for (const p of pictures) {
        const key = hash(p.png);
        put.run(key, p.png, p.thumb);
        const result = frame.run(
          id,
          shot,
          p.route,
          p.device,
          key,
          p.captured ?? Date.now(),
          p.width,
          p.height,
          Number(config.full),
          config.scale,
          dimensions(config, p.device).join("×"),
        );
        if (p.structure)
          store(this.db, Number(result.lastInsertRowid), p.structure);
        if (this.usage(id) > config.quota * 1048576) throw Error("MEDIA_LIMIT");
      }
    });
  }
  private candidates(id: number, cutoff: number) {
    return this.db
      .prepare(
        "SELECT f.id FROM media.frames f JOIN shots s ON s.id=f.shot WHERE f.project=? AND f.time<=? AND f.fav=0 AND s.pinned=0 ORDER BY f.id",
      )
      .all(id, cutoff)
      .map((r) => Number(r.id));
  }
  run(r: VisualRequest): unknown {
    const sql = (q: string) => this.db.prepare(q);
    switch (r.op) {
      case "elements":
        return elements(this.db, r.frame);
      case "binding":
        return bind(this.db, r.frame, r.binding);
      case "visual":
        return {
          config: this.config(r.id),
          frames: sql(
            "SELECT * FROM media.frames WHERE project=? ORDER BY shot DESC,id DESC",
          ).all(r.id),
          status: this.states.get(r.id) || "",
          used: this.usage(r.id),
          total: this.usage(),
          physical: fs
            .readdirSync(this.engine.location)
            .filter((n) => n.startsWith("visual.sqlite"))
            .reduce(
              (n, f) =>
                n + fs.statSync(path.join(this.engine.location, f)).size,
              0,
            ),
        };
      case "configure": {
        const config = validated(r.config);
        sql("INSERT OR REPLACE INTO media.preferences VALUES(?,?)").run(
          r.id,
          JSON.stringify(config),
        );
        this.status(r.id, "");
        return;
      }
      case "frame": {
        const row = sql(
          r.thumb
            ? "SELECT thumb data FROM media.images WHERE hash=?"
            : "SELECT png data FROM media.images WHERE hash=?",
        ).get(r.hash);
        if (!row) throw Error("STALE");
        if (!r.thumb && hash(row.data as Uint8Array) !== r.hash)
          throw Error("INTEGRITY");
        return row.data;
      }
      case "favoriteFrame":
        sql("UPDATE media.frames SET fav=1-fav WHERE id=?").run(r.id);
        return;
      case "reviewFrames": {
        if (![0, 7, 30, 90].includes(r.days)) throw Error("REQUEST");
        const cutoff = Date.now() - r.days * 86400000;
        const ids = this.candidates(r.id, cutoff);
        this.review = { id: r.id, ids: [...ids], cutoff };
        return ids;
      }
      case "clearFrames": {
        const review = this.review;
        this.review = undefined;
        if (
          !review ||
          review.id !== r.id ||
          JSON.stringify(review.ids) !== JSON.stringify(r.ids)
        )
          throw Error("STALE");
        transaction(this.db, () => {
          if (
            JSON.stringify(review.ids) !==
            JSON.stringify(this.candidates(r.id, review.cutoff))
          )
            throw Error("STALE");
          const del = sql("DELETE FROM media.frames WHERE id=? AND project=?");
          for (const id of review.ids) del.run(id, r.id);
          this.gc();
        });
        return;
      }
      default:
        throw Error("REQUEST");
    }
  }
}
