import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import ignore from "ignore";
import { revision, type Reader, type DiskIndex } from "../main/revisions.ts";
import { decode } from "../main/safeFiles.ts";
import { transaction } from "../main/storage.ts";
import { blocked } from "../main/files.ts";
import { code, language, parse } from "./parser.ts";
import { connect } from "./links.ts";
import {
  symbolId,
  empty,
  key,
  type Options,
  type Pair,
  type Meta,
  type Index,
  type Unit,
} from "./model.ts";

export type Source = Index & {
  map: Map<string, Unit>;
  read: (name: string) => string;
  ref: Pair;
};
export function eligible(name: string, rules: ReturnType<typeof ignore>) {
  return (
    !name.split("/").some((part) => blocked.test(part)) &&
    !rules.ignores(name) &&
    !/(?:^|\/)(?:package-lock|yarn\.lock|pnpm-lock|\.env|\.git|auth\.json|\.npm|.*\.(?:min\.js|map|crt|cer|der)$)/i.test(
      name,
    )
  );
}
export class Indexer {
  private stamps = new Map<number, DiskIndex>();
  db: DatabaseSync;
  reader: Reader;
  recent = new Map<string, Source>();
  tick: (done: number, total: number) => void;
  constructor(
    reader: Reader,
    tick = (done: number, total: number) => {
      void done;
      void total;
    },
  ) {
    this.reader = reader;
    this.tick = tick;
    this.db = new DatabaseSync(path.join(reader.location, "analysis.sqlite"));
    this.db.exec(
      "PRAGMA journal_mode=WAL;CREATE TABLE IF NOT EXISTS metadata(id TEXT PRIMARY KEY,bytes INTEGER,value TEXT,used INTEGER);CREATE TABLE IF NOT EXISTS privacy(id INTEGER PRIMARY KEY,value TEXT)",
    );
  }
  options(id: number, set?: Options): Options {
    if (set) {
      if (
        typeof set.off !== "boolean" ||
        typeof set.exclude !== "string" ||
        set.exclude.length > 8192
      )
        throw Error("REQUEST");
      this.db
        .prepare("INSERT OR REPLACE INTO privacy VALUES(?,?)")
        .run(id, JSON.stringify(set));
      this.recent.clear();
      this.stamps.clear();
      this.db.exec("DELETE FROM metadata");
    }
    return JSON.parse(
      String(
        this.db.prepare("SELECT value FROM privacy WHERE id=?").get(id)
          ?.value ?? JSON.stringify(empty),
      ),
    );
  }
  index(ref: Pair, priority = "", force = false, reuse = false): Source {
    const opt = this.options(ref.id);
    if (opt.off) throw Error("OFF");
    const k = key(ref) + this.reader.settings().exclude;
    if (
      ref.shot &&
      !this.reader.db
        .prepare("SELECT 1 FROM shots WHERE id=? AND project=?")
        .get(ref.shot, ref.id)
    )
      throw Error("STALE");
    if (reuse && this.recent.has(k)) return this.recent.get(k)!;
    if (!reuse) this.tick(0, 0);
    const rules = ignore().add(opt.exclude);
    if (force || !this.stamps.has(ref.id)) this.stamps.set(ref.id, new Map());
    const rev = revision(
      this.reader,
      ref.commit
        ? { id: ref.id, kind: "commit", hash: ref.commit }
        : ref.shot
          ? { id: ref.id, kind: "shot", shot: ref.shot }
          : { id: ref.id, kind: "disk" },
      this.stamps.get(ref.id),
    );
    const read = (name: string) => decode(rev.read(name));
    const names = Array.from(rev.hashes.keys()).filter(
      (n) =>
        eligible(n, rules) &&
        (code.test(language(n)) ||
          /\.(png|svg|jpe?g|webp|gif|woff2?|ico)$/i.test(n)),
    );
    const at = names.indexOf(priority);
    if (at > 0) names.unshift(...names.splice(at, 1));
    const units: Unit[] = [],
      get = this.db.prepare("SELECT bytes,value FROM metadata WHERE id=?"),
      put = this.db.prepare("INSERT OR REPLACE INTO metadata VALUES(?,?,?,?)"),
      touch = this.db.prepare("UPDATE metadata SET used=? WHERE id=?");
    let parsed = 0,
      weight = 0;
    const now = Date.now();
    transaction(this.db, () => {
      for (const name of names) {
        if (units.length >= 20000 || weight > 64 * 1024 ** 2) break;
        const hash = rev.hashes.get(name)!,
          lang = language(name),
          cache = "3:" + lang + ":" + hash;
        let bytes = 0,
          m: Meta;
        const saved = !force && get.get(cache);
        if (saved) {
          bytes = Number(saved.bytes);
          m = JSON.parse(String(saved.value));
          touch.run(now, cache);
        } else {
          const asset = !code.test(lang);
          const b = rev.read(name)!;
          bytes = b.length;
          if (!asset && (bytes > 524288 || b.includes(0))) continue;
          try {
            m = parse(lang, asset ? "" : decode(b));
          } catch {
            continue;
          }
          parsed++;
          put.run(cache, bytes, JSON.stringify(m), now);
        }
        weight += JSON.stringify(m).length;
        const kind = !code.test(lang)
          ? "asset"
          : /^(?:package|[tj]sconfig.*)\.json$/.test(path.basename(name))
            ? "config"
            : /^(s?css)$/.test(lang)
              ? "style"
              : m.symbols.length
                ? "component"
                : m.types.length
                  ? "type"
                  : "module";
        m.symbols.forEach((s, i) => {
          s.id =
            symbolId(name, s.name) +
            (m.symbols.findIndex((v) => v.name === s.name) === i
              ? ""
              : ":" + i);
          s.framework = "React";
        });
        units.push({
          ...m,
          path: name,
          hash,
          kind,
          bytes,
          edges: [],
          parents: [],
          missing: [],
          external: [],
          cycle: false,
          entry: false,
        });
        if (units.length % 100 === 0) this.tick(units.length, names.length);
      }
      this.db
        .prepare("DELETE FROM metadata WHERE used<?")
        .run(now - 7 * 86400000);
      this.db.exec(
        "DELETE FROM metadata WHERE id IN (SELECT id FROM metadata ORDER BY used DESC LIMIT -1 OFFSET 40000)",
      );
    });
    const stack = connect(units, read);
    const result = {
      units,
      stack,
      parsed,
      skipped: rev.hashes.size - units.length + rev.omitted,
      read,
      ref,
      map: new Map(units.map((u) => [u.path, u])),
    };
    this.recent.delete(k);
    if (this.recent.size >= 2)
      this.recent.delete(this.recent.keys().next().value!);
    this.recent.set(k, result);
    if (!reuse) this.tick(names.length, names.length);
    return result;
  }
}
