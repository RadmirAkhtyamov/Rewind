import { watch, type FSWatcher } from "node:fs";
import { blocked } from "./files.ts";
import { checkedRoot } from "./capture.ts";
import type { Engine } from "./engine.ts";

type Queue = {
  watcher: FSWatcher;
  paths: Set<string>;
  full: boolean;
  first: number;
  timer?: NodeJS.Timeout;
  retries: number;
  notify?: NodeJS.Timeout;
};
export class Tracker {
  onChange?: (id: number) => void;
  private engine: Engine;
  private update: () => void;
  private queues = new Map<number, Queue>();
  private interval: NodeJS.Timeout;
  private delay: number;
  constructor(engine: Engine, update: () => void, period = 120000) {
    this.engine = engine;
    this.update = update;
    this.delay = engine.settings().delay * 1000;
    this.interval = setInterval(() => this.sync(true), period);
    this.sync();
  }
  private stop(id: number) {
    const q = this.queues.get(id);
    if (!q) return;
    this.queues.delete(id);
    clearTimeout(q.timer);
    clearTimeout(q.notify);
    q.watcher.close();
  }
  close() {
    clearInterval(this.interval);
    for (const id of this.queues.keys()) this.stop(id);
  }
  private queue(id: number, filename: string | null) {
    const q = this.queues.get(id);
    if (!q) return;
    const name = filename?.replaceAll("\\", "/");
    if (name?.split("/").some((part) => blocked.test(part))) return;
    if (this.onChange && !q.notify)
      q.notify = setTimeout(() => {
        q.notify = undefined;
        this.onChange?.(id);
      }, 400);
    if (!name || q.paths.size >= 64) q.full = true;
    else if (!q.full) q.paths.add(name);
    const now = Date.now();
    if (!q.first) q.first = now;
    clearTimeout(q.timer);
    const deadline =
      q.first + Math.min(4 * this.delay, Math.max(60000, this.delay));
    q.timer = setTimeout(
      () => this.flush(id, q),
      Math.max(0, Math.min(this.delay, deadline - now)),
    );
  }
  private flush(id: number, q: Queue) {
    if (this.queues.get(id) !== q) return;
    clearTimeout(q.timer);
    q.timer = undefined;
    q.first = 0;
    const paths = q.full ? undefined : q.paths;
    q.paths = new Set();
    q.full = false;
    const old = this.engine.errors[id];
    try {
      const result = this.engine.capture(id, "", true, paths);
      q.retries = 0;
      if (result.created || old) this.update();
    } catch (e) {
      q.full = true;
      this.engine.errors[id] = String(e);
      if (/BUSY|EPERM|ENOENT|EACCES/.test(String(e)) && q.retries++ < 3) {
        q.timer = setTimeout(() => this.flush(id, q), 1000 * q.retries);
      }
      if (String(e) !== old) this.update();
    }
  }
  sync(reconcile = false) {
    this.delay = this.engine.settings().delay * 1000;
    const roots = this.engine.roots();
    for (const id of this.queues.keys())
      if (!roots.some((p) => p.id === id)) this.stop(id);
    for (const { id } of roots) {
      const current = this.queues.get(id);
      if (current) {
        if (reconcile) {
          current.full = true;
          if (!current.timer) this.flush(id, current);
        }
        continue;
      }
      try {
        const root = checkedRoot(this.engine.db, this.engine.location, id);
        const watcher = watch(root, { recursive: true }, (_, file) =>
          this.queue(id, file),
        );
        const q: Queue = {
          watcher,
          paths: new Set(),
          full: true,
          first: 0,
          retries: 0,
        };
        this.queues.set(id, q);
        watcher.on("error", (error) => {
          if (this.queues.get(id) !== q) return;
          this.stop(id);
          this.engine.errors[id] = String(error);
          this.update();
        });
        setImmediate(() => this.flush(id, q));
      } catch (e) {
        if (this.engine.errors[id] !== String(e)) {
          this.engine.errors[id] = String(e);
          this.update();
        }
      }
    }
  }
}
