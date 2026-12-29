import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Engine } from "./engine.ts";
import type {
  Group,
  Variant,
  VariantMeta,
  WorkspaceRequest,
} from "../workspace.ts";
import { compareHashes, revision, rootFor, latest } from "./revisions.ts";
import { identity, inside, detect } from "./files.ts";
import { digest, writeChecked } from "./safeFiles.ts";
import { git, repository } from "./git.ts";
import { transaction } from "./storage.ts";

type Create = Extract<WorkspaceRequest, { op: "createVariant" }>;
type Removal = Extract<WorkspaceRequest, { op: "removeVariant" }>;
type Row = Variant & { owned: string; original: string };
function metadata(meta: VariantMeta) {
  const name = meta.name.trim();
  if (
    !name ||
    name.length > 80 ||
    /[\x00-\x1f]/.test(name) ||
    meta.description.length > 1000 ||
    !/^#[0-9a-f]{6}$/i.test(meta.color)
  )
    throw Error("META");
  return { ...meta, name };
}
function ownership(root: string, worktree: boolean) {
  const file = path.join(root, worktree ? ".git" : ".ark-rewind");
  const s = fs.lstatSync(file);
  if (
    !s.isFile() ||
    s.nlink !== 1 ||
    s.size > 4096 ||
    fs.realpathSync.native(file) !== file
  )
    throw Error("REPLACED");
  return identity(root) + ":" + digest(fs.readFileSync(file));
}
export function family(e: Engine, id: number) {
  return Number(
    e.db
      .prepare(
        "SELECT coalesce(v.family,p.id) id FROM projects p LEFT JOIN variants v ON v.id=p.id WHERE p.id=?",
      )
      .get(id)?.id,
  );
}
function row(e: Engine, id: number) {
  return e.db
    .prepare(
      "SELECT p.name,p.path,v.* FROM variants v JOIN projects p ON p.id=v.id WHERE v.id=?",
    )
    .get(id) as unknown as Row | undefined;
}
export function group(e: Engine, id: number): Group {
  const main = family(e, id);
  const records = e.db
    .prepare(
      "SELECT v.*,p.id AS projectId,p.name,p.path,p.opened FROM projects p LEFT JOIN variants v ON v.id=p.id WHERE p.id=? OR v.family=? ORDER BY p.id",
    )
    .all(main, main);
  const items = records.map((record) => {
    const key = Number(record.projectId);
    const item = {
      ...record,
      id: key,
      family: main,
      restore: e.restore.state(key),
      color: record.color || "#9160ef",
      description: record.description || "",
      created: record.created || 0,
      dirty: 0,
      bytes: 0,
    } as unknown as Variant;
    const stats = e.db
      .prepare(
        "SELECT count(*) count,max(time) latest FROM shots WHERE project=?",
      )
      .get(key);
    item.count = Number(stats?.count);
    item.latest = Number(stats?.latest);
    if (e.media)
      item.cover = e.db
        .prepare(
          "SELECT * FROM media.frames WHERE project=? ORDER BY shot DESC,id DESC LIMIT 1",
        )
        .get(key) as unknown as Variant["cover"];
    try {
      const disk = revision(e, { id: key, kind: "disk" });
      const last = latest(e, key);
      const saved = last
        ? revision(e, { id: key, kind: "shot", shot: last }).hashes
        : new Map();
      item.dirty = compareHashes(saved, disk.hashes).files.length;
      for (const name of disk.hashes.keys()) {
        const st = fs.lstatSync(path.join(disk.root, name));
        item.bytes += st.size;
        item.latest = Math.max(item.latest, st.mtimeMs);
      }
    } catch (err) {
      item.error = String(err);
    }
    return item;
  });
  return {
    items,
    interrupted: e.db
      .prepare("SELECT dest,id FROM variant_jobs WHERE family=?")
      .all(main)
      .map((r) => ({ path: String(r.dest), canDismiss: r.id === null })),
  };
}
export function createVariant(e: Engine, r: Create) {
  const { name, color, description } = metadata(r.meta);
  const source = r.source;
  const main = family(e, source.id);
  const owner = row(e, source.id);
  if (!main || owner?.archived || owner?.removed || source.kind === "empty")
    throw Error("STALE");
  const parent = fs.realpathSync.native(r.parent);
  if (
    !path.isAbsolute(r.parent) ||
    !fs.statSync(parent).isDirectory() ||
    inside(e.location, parent) ||
    parent.toLowerCase().split(path.sep).includes(".git") ||
    e.db
      .prepare("SELECT path FROM projects")
      .all()
      .some((p) => inside(String(p.path), parent))
  )
    throw Error("DEST");
  if (source.kind === "disk") e.capture(source.id, "", true);
  const sourceShot =
    source.kind === "commit"
      ? null
      : source.kind === "disk"
        ? latest(e, source.id)
        : source.shot;
  const data = revision(
    e,
    sourceShot ? { kind: "shot", id: source.id, shot: sourceShot } : source,
  );
  const label = source.kind === "commit" ? source.hash : "#" + sourceShot;
  if (
    r.worktree &&
    (source.kind !== "commit" ||
      data.omitted ||
      !fs.lstatSync(path.join(data.root, ".git")).isDirectory())
  )
    throw Error("UNSAFE_TREE");
  const dest = path.join(parent, "Rewind-" + randomUUID());
  e.db
    .prepare("INSERT INTO variant_jobs(dest,family) VALUES(?,?)")
    .run(dest, main);
  try {
    fs.mkdirSync(dest);
    if (fs.realpathSync.native(dest) !== dest) throw Error("PATH");
    const key = identity(dest);
    const check = () => {
      if (fs.realpathSync.native(dest) !== dest || identity(dest) !== key)
        throw Error("REPLACED");
    };
    if (r.worktree) {
      git(data.root, [
        "worktree",
        "add",
        "--detach",
        "--no-checkout",
        dest,
        label,
      ]);
      check();
      git(dest, ["read-tree", label]);
    } else
      fs.writeFileSync(path.join(dest, ".ark-rewind"), randomUUID(), {
        flag: "wx",
        flush: true,
      });
    const owned = ownership(dest, r.worktree);
    for (const name of data.hashes.keys())
      writeChecked(dest, name, null, data.read(name), check);
    check();
    const created = Date.now();
    return transaction(e.db, () => {
      const id = Number(
        e.db
          .prepare(
            "INSERT INTO projects(path,name,stack,opened,identity) VALUES(?,?,?,?,?)",
          )
          .run(dest, name, detect(dest), created, key).lastInsertRowid,
      );
      const anchor = e.db
        .prepare(
          "INSERT INTO shots(project,time,label,changes,gitHead,gitBranch) VALUES(?,?,?,?,?,?)",
        )
        .run(
          id,
          created,
          (e.settings().lang === "ru" ? "Основа " : "Base ") + label,
          data.hashes.size,
          r.worktree ? label : null,
          r.worktree ? "HEAD" : null,
        ).lastInsertRowid;
      const put = e.db.prepare(
        "INSERT OR IGNORE INTO objects(hash,data) VALUES(?,?)",
      );
      const link = e.db.prepare(
        "INSERT INTO files(shot,path,hash) VALUES(?,?,?)",
      );
      const current = revision(e, { id, kind: "disk" });
      if (compareHashes(current.hashes, data.hashes).files.length)
        throw Error("STALE");
      for (const [name, hash] of current.hashes) {
        if (
          !put.run(hash, current.read(name)).changes &&
          digest(
            e.db.prepare("SELECT data FROM objects WHERE hash=?").get(hash)
              ?.data as Buffer,
          ) !== hash
        )
          throw Error("INTEGRITY");
        link.run(anchor, name, hash);
      }
      e.db
        .prepare(
          "INSERT INTO variants(id,family,parent,created,origin,anchor,sourceShot,color,description,worktree,owned,original) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          main,
          source.id,
          created,
          label,
          anchor,
          sourceShot,
          color,
          description,
          Number(r.worktree),
          owned,
          dest,
        );
      if (
        Number(
          e.db
            .prepare(
              "SELECT (page_count-freelist_count)*page_size n FROM pragma_page_count,pragma_freelist_count,pragma_page_size",
            )
            .get()?.n,
        ) >
        e.settings().quota * 1048576
      )
        throw Error("QUOTA");
      e.db.prepare("DELETE FROM variant_jobs WHERE dest=?").run(dest);
      return id;
    });
  } catch (err) {
    throw Error("PARTIAL " + dest + " " + String(err));
  }
}
export function edit(e: Engine, id: number, meta: VariantMeta) {
  const { name, color, description } = metadata(meta);
  if (!row(e, id) || row(e, id)?.removed) throw Error("REQUEST");
  transaction(e.db, () => {
    e.db.prepare("UPDATE projects SET name=? WHERE id=?").run(name, id);
    e.db
      .prepare("UPDATE variants SET color=?,description=? WHERE id=?")
      .run(color, description, id);
  });
}
export function archive(e: Engine, id: number, archived: boolean) {
  const v = row(e, id);
  if (
    !v ||
    v.removed ||
    typeof archived !== "boolean" ||
    e.restore.state(id)?.pending
  )
    throw Error("PENDING");
  rootFor(e, id);
  transaction(e.db, () => {
    e.db
      .prepare("UPDATE variants SET archived=? WHERE id=?")
      .run(Number(archived), id);
    e.db
      .prepare("UPDATE projects SET active=? WHERE id=?")
      .run(Number(!archived), id);
  });
}
// Removing a variant moves only its owned folder to a reversible sibling.
// A durable intent allows completion after a crash between the move and SQLite update.
function finishMove(e: Engine, id: number, dest: string, undo: boolean) {
  const v = row(e, id);
  if (
    !v ||
    ownership(dest, !!v.worktree) !== v.owned ||
    fs.realpathSync.native(dest) !== dest
  )
    throw Error("REPLACED");
  transaction(e.db, () => {
    e.db
      .prepare("UPDATE projects SET path=?,active=0 WHERE id=?")
      .run(dest, id);
    e.db
      .prepare("UPDATE variants SET removed=? WHERE id=?")
      .run(Number(!undo), id);
    e.db.prepare("DELETE FROM variant_jobs WHERE dest=?").run(dest);
  });
}
export function recoverMoves(e: Engine) {
  for (const job of e.db
    .prepare("SELECT * FROM variant_jobs WHERE id IS NOT NULL")
    .all()) {
    try {
      if (
        !fs.existsSync(String(job.original)) &&
        fs.existsSync(String(job.dest))
      )
        finishMove(e, Number(job.id), String(job.dest), !!job.undo);
      else if (
        !fs.existsSync(String(job.dest)) &&
        fs.existsSync(String(job.original))
      )
        e.db.prepare("DELETE FROM variant_jobs WHERE dest=?").run(job.dest);
    } catch {
      /* Ambiguous ownership stays visible for manual inspection. */
    }
  }
}
export function removeVariant(e: Engine, r: Removal) {
  const v = row(e, r.id);
  if (
    !v ||
    !v.archived ||
    !!v.removed !== r.undo ||
    r.confirm !== true ||
    r.name !== v.name ||
    e.restore.state(r.id)?.pending
  )
    throw Error("CONFIRM");
  const root = rootFor(e, r.id);
  const check = () => {
    if (
      ownership(root, !!v.worktree) !== v.owned ||
      (!r.undo && root !== v.original) ||
      e.db
        .prepare("SELECT path FROM projects WHERE id<>?")
        .all(r.id)
        .some(
          (p) => inside(root, String(p.path)) || inside(String(p.path), root),
        )
    )
      throw Error("REPLACED");
  };
  check();
  if (!r.undo) {
    const saved = revision(e, {
      kind: "shot",
      id: v.id,
      shot: latest(e, v.id),
    });
    const disk = revision(e, { kind: "disk", id: v.id });
    if (compareHashes(saved.hashes, disk.hashes).files.length)
      throw Error("DIRTY");
    if (v.worktree) {
      const repo = repository(root, e.location);
      if (
        repo.state !== "repo" ||
        repo.files.length ||
        repo.branch !== "HEAD" ||
        repo.head !== v.origin
      )
        throw Error("DIRTY");
    } else if (fs.existsSync(path.join(root, ".git"))) throw Error("DIRTY");
  }
  const dest = r.undo
    ? v.original
    : path.join(path.dirname(root), "Rewind-Removed-" + randomUUID());
  if (
    fs.lstatSync(dest, { throwIfNoEntry: false }) ||
    path.dirname(root) !== path.dirname(dest)
  )
    throw Error("DEST");
  e.db
    .prepare(
      "INSERT INTO variant_jobs(dest,family,id,original,undo) VALUES(?,?,?,?,?)",
    )
    .run(dest, v.family, v.id, root, Number(r.undo));
  try {
    check();
    if (v.worktree) git(rootFor(e, v.parent), ["worktree", "move", root, dest]);
    else fs.renameSync(root, dest);
    finishMove(e, v.id, dest, r.undo);
  } catch (err) {
    recoverMoves(e);
    throw err;
  }
}
