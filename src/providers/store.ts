import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  defaults,
  type Connection,
  type Usage,
  type Action,
  type Prefs,
} from "./model.ts";
import { config, check } from "./validate.ts";
export interface Vault {
  available: () => Promise<boolean>;
  encrypt: (s: string) => Promise<Buffer>;
  decrypt: (b: Buffer) => Promise<string>;
}
export class Store {
  db: DatabaseSync;
  private memory = new Map<string, string>();
  private vault: Vault;
  constructor(file: string, vault: Vault) {
    this.vault = vault;
    this.db = new DatabaseSync(file);
    this.db.exec(
      "PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS connections(id TEXT PRIMARY KEY, entry TEXT, cipher BLOB);CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, value TEXT);CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,time INTEGER,meta TEXT,body TEXT,answer TEXT);CREATE TABLE IF NOT EXISTS spend(id TEXT PRIMARY KEY,time INTEGER,project INTEGER,cost REAL);",
    );
    this.db
      .prepare(
        "UPDATE connections SET entry=json_set(entry,'$.key','none','$.status','configured') WHERE json_extract(entry,'$.key')='memory'",
      )
      .run();
    this.db
      .prepare(
        "UPDATE requests SET meta=json_set(meta,'$.status','interrupted') WHERE json_extract(meta,'$.status')='running'",
      )
      .run();
    this.expire();
  }
  expire() {
    this.db
      .prepare("DELETE FROM requests WHERE time<?")
      .run(Date.now() - this.settings().days * 86400000);
    this.db
      .prepare("DELETE FROM spend WHERE time<?")
      .run(Date.now() - 40 * 86400000);
  }
  settings(): Prefs {
    return JSON.parse(
      String(
        this.db.prepare("SELECT value FROM settings").get()?.value ||
          JSON.stringify(defaults),
      ),
    );
  }
  save(p: Prefs) {
    this.db
      .prepare("INSERT OR REPLACE INTO settings VALUES(1,?)")
      .run(JSON.stringify(p));
    this.expire();
  }
  all(): Connection[] {
    return this.db
      .prepare("SELECT entry FROM connections")
      .all()
      .map((row) => JSON.parse(String(row.entry)));
  }
  get(id: string) {
    const c = this.all().find((v) => v.id === id);
    check(c);
    return c;
  }
  update(c: Connection) {
    this.db
      .prepare("UPDATE connections SET entry=? WHERE id=?")
      .run(JSON.stringify(c), c.id);
  }
  async key(c: Connection) {
    if (c.key === "none") return "";
    if (c.key === "memory") {
      const key = this.memory.get(c.id);
      check(key, "key");
      return key;
    }
    try {
      const encrypted = this.db
        .prepare("SELECT cipher FROM connections WHERE id=?")
        .get(c.id)?.cipher as Uint8Array;
      const [id, kind, base, protocol, key] = JSON.parse(
        await this.vault.decrypt(Buffer.from(encrypted)),
      );
      check(
        id === c.id &&
          kind === c.kind &&
          base === c.base &&
          protocol === c.protocol &&
          key,
        "key",
      );
      return String(key);
    } catch {
      throw Error("key");
    }
  }
  async configure(a: Extract<Action, { op: "configure" }>) {
    const c = config(a.config),
      prev = c.id ? this.get(c.id) : undefined;
    if (!prev) c.id = randomUUID();
    const changed =
      prev &&
      (prev.base !== c.base ||
        prev.kind !== c.kind ||
        prev.protocol !== c.protocol);
    check(!changed || prev?.key === "none" || a.forget || a.secret, "binding");
    const reset = changed || a.forget || !!a.secret || !prev;
    const entry: Connection = {
      ...c,
      status: reset ? "configured" : prev.status,
      checked: reset ? undefined : prev.checked,
      key: reset ? "none" : prev.key,
      models: reset ? [] : prev.models,
      updated: reset ? undefined : prev.updated,
    };
    if (!reset) {
      const existingKey = await this.key(prev);
      check(
        !existingKey || !JSON.stringify(entry).includes(existingKey),
        "key",
      );
      this.update(entry);
      return c.id;
    }
    let cipher = null;
    if (a.secret) {
      check(
        /^[!-~]{1,4096}$/.test(a.secret) &&
          !JSON.stringify(entry).includes(a.secret),
        "key",
      );
      if (a.temporary) entry.key = "memory";
      else {
        try {
          check(await this.vault.available());
          cipher = await this.vault.encrypt(
            JSON.stringify([c.id, c.kind, c.base, c.protocol, a.secret]),
          );
          entry.key = "os";
        } catch {
          throw Error("secure");
        }
      }
    }
    this.db
      .prepare("INSERT OR REPLACE INTO connections VALUES(?,?,?)")
      .run(c.id, JSON.stringify(entry), cipher);
    this.memory.delete(c.id);
    if (a.secret && a.temporary) this.memory.set(c.id, a.secret);
    return c.id;
  }
  remove(id: string) {
    const p = this.settings();
    if (p.active === id) p.active = "";
    for (const [n, v] of Object.entries(p.choices))
      if (v.id === id) delete p.choices[+n];
    for (const k of Object.keys(p.tags))
      if (JSON.parse(k)[0] === id) delete p.tags[k];
    this.save(p);
    this.db.prepare("DELETE FROM connections WHERE id=?").run(id);
    this.memory.delete(id);
  }
  list(): Usage[] {
    return this.db
      .prepare("SELECT meta FROM requests ORDER BY time DESC")
      .all()
      .map((x) => JSON.parse(String(x.meta)));
  }
  record(u: Usage, body?: string, text?: string) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (!u.local)
        this.db
          .prepare("INSERT OR REPLACE INTO spend VALUES(?,?,?,?)")
          .run(u.id, u.time, u.project, u.cost ?? null);
      this.db
        .prepare("INSERT OR REPLACE INTO requests VALUES(?,?,?,?,?)")
        .run(
          u.id,
          u.time,
          JSON.stringify({ ...u, hasBody: !!body, hasText: !!text }),
          body || null,
          text || null,
        );
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  async state() {
    this.expire();
    return {
      prefs: this.settings(),
      connections: this.all(),
      secure: await this.vault.available().catch(() => false),
      usage: this.list(),
    };
  }
}
