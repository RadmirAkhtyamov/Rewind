import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../src/main/engine.ts";
import type { Request, Result } from "../src/shared.ts";
import type { Ref } from "../src/workspace.ts";
import { fixture } from "./gitFixture.ts";

const meta = { name: "Вариант", description: "Тест", color: "#12abef" };
const disk = (id: number): Ref => ({ id, kind: "disk" });

test("No Git in PATH leaves snapshot functionality operational", () => {
  const f = fixture();
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) =>
        !["path", "programfiles", "localappdata"].includes(k.toLowerCase()),
    ),
  );
  const code = `
 import {Engine} from "./src/main/engine.ts"
 import assert from "node:assert/strict"
 const e=new Engine(process.argv[1])
 const id=e.run({op:"add",path:process.argv[2]})
 e.capture(id,"No Git")
 assert.equal(e.run({op:"repo",id}).state,"missing")
 assert.equal(e.run({op:"history",id}).length,1)
 e.db.close()
 `;
  execFileSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--input-type=module",
      "-e",
      code,
      f.vault,
      f.root,
    ],
    { env: { ...env, PATH: f.dir }, windowsHide: true },
  );
});
test("Migration from v4, branch tips beyond first page and excluded Git sources", () => {
  const f = fixture(),
    hashes = f.seed();
  let { e, run } = client(f.vault);
  const id = run({ op: "add", path: f.root });
  e.capture(id, "Existing");
  const shot = run({ op: "history", id })[0].id;
  e.db.exec(
    "DROP TABLE variant_jobs; DROP TABLE variants; ALTER TABLE shots DROP COLUMN gitHead; ALTER TABLE shots DROP COLUMN gitBranch; PRAGMA user_version=4",
  );
  e.db.close();
  ({ e, run } = client(f.vault));
  assert.equal(run({ op: "read", id: shot, path: "layout.ts" }), f.line(3));
  const repo = run({ op: "repo", id, limit: 1 });
  assert.ok(repo.more && repo.commits.some((c) => c.hash === hashes[2]));
  run({ op: "settings", value: { ...e.settings(), exclude: "layout.ts" } });
  const source = { kind: "commit" as const, id, hash: hashes[2] };
  const create = (worktree: boolean) =>
    run({ op: "createVariant", source, meta, parent: f.dir, worktree });
  assert.throws(() => create(true), /UNSAFE_TREE/);
  const copy = create(false);
  const v = run({ op: "family", id }).items.find((v) => v.id === copy)!;
  assert.ok(!fs.existsSync(path.join(v.path, "layout.ts")));
  assert.throws(
    () =>
      run({ op: "compareRefs", a: disk(id), b: { ...source, hash: "HEAD" } }),
    /GIT_REF/,
  );
  e.db.close();
});

function client(vault: string) {
  const e = new Engine(vault);
  const run = <R extends Request>(r: R) => e.run(r) as Result<R>;
  return { e, run };
}
test("Unborn, local, remote, dirty, status without external filters, commit comparison and detached Worktree", () => {
  const f = fixture();
  const { e, run } = client(f.vault);
  const id = run({ op: "add", path: f.root });
  const repo = () => run({ op: "repo", id });
  assert.equal(repo().branch, "main");
  assert.equal(repo().commits.length, 0);
  const hashes = f.seed();
  const info = repo();
  assert.equal(info.state, "repo");
  assert.equal(info.commits.length, 5);
  assert.equal(info.branches.length, 3);
  assert.equal(info.github, "https://github.com/example/orbit");
  assert.equal(info.files.length, 0);
  f.write("новый.txt", "new");
  f.write("staged.txt", "staged");
  f.run("add", "staged.txt");
  f.write("layout.ts", f.line(7));
  f.write(".gitattributes", "*.ts filter=sample\n");
  f.run("config", "filter.sample.clean", "echo CALLED > unexpected.txt");
  e.capture(id, "Dirty");
  const snapshot = run({ op: "history", id })[0];
  assert.equal(snapshot.gitHead, hashes[3]);
  assert.equal(snapshot.gitBranch, "main");
  const files = repo().files;
  assert.ok(files.some((f) => f.index === "A"));
  assert.ok(files.some((f) => f.work === "M"));
  assert.ok(files.some((f) => f.path === "новый.txt" && f.index === "?"));
  const commit = (n: number): Ref => ({ kind: "commit", id, hash: hashes[n] });
  const diff = run({ op: "compareRefs", a: commit(0), b: commit(4) });
  assert.deepEqual(
    run({ op: "refFile", token: diff.token, path: "layout.ts" }),
    [f.line(0), f.line(4)],
  );
  for (const b of [
    disk(id),
    { kind: "shot" as const, id, shot: snapshot.id },
  ]) {
    assert.equal(run({ op: "compareRefs", a: commit(0), b }).files.length, 4);
  }
  const variant = run({
    op: "createVariant",
    source: commit(0),
    meta,
    parent: f.dir,
    worktree: true,
  });
  const v = run({ op: "family", id }).items.find((v) => v.id === variant)!;
  assert.equal(
    fs.readFileSync(path.join(v.path, "layout.ts"), "utf8"),
    f.line(0),
  );
  assert.equal(run({ op: "repo", id: variant }).head, hashes[0]);
  assert.equal(repo().head, hashes[3]);
  assert.equal(fs.existsSync(path.join(f.root, "unexpected.txt")), false);
  assert.equal(
    fs.readFileSync(path.join(f.root, "layout.ts"), "utf8"),
    f.line(7),
  );
  run({ op: "archive", id: variant, archived: true });
  run({
    op: "removeVariant",
    id: variant,
    name: meta.name,
    confirm: true,
    undo: false,
  });
  assert.ok(!fs.existsSync(v.path));
  run({
    op: "removeVariant",
    id: variant,
    name: meta.name,
    confirm: true,
    undo: true,
  });
  assert.equal(run({ op: "repo", id: variant }).head, hashes[0]);
  assert.equal(repo().branch, "main");
  const link = path.join(v.path, ".git");
  const previous = fs.readFileSync(link);
  const mutate = (bytes: Buffer) => {
    const fd = fs.openSync(link, "r+");
    try {
      fs.writeSync(fd, bytes, 0, bytes.length, 0);
    } finally {
      fs.closeSync(fd);
    }
  };
  mutate(Buffer.from("!"));
  assert.throws(
    () =>
      run({
        op: "removeVariant",
        id: variant,
        name: meta.name,
        confirm: true,
        undo: false,
      }),
    /REPLACED/,
  );
  mutate(previous);
  const blob = (n: number) =>
    f
      .run("rev-parse", hashes[n] + ":layout.ts")
      .toString()
      .trim();
  execFileSync("git", ["-C", f.root, "update-index", "--index-info"], {
    windowsHide: true,
    input:
      "0 " +
      "0".repeat(40) +
      "\tlayout.ts\n" +
      [1, 2, 3]
        .map((n) => "100644 " + blob(n) + " " + n + "\tlayout.ts\n")
        .join(""),
  });
  assert.ok(
    repo().files.some((file) => file.path === "layout.ts" && file.conflict),
  );
  e.db.close();
});
test("Plain folder, lineage, three-way transfer, partial edits, conflicts, restart, undo, removal and ownership", () => {
  const dir = fs.mkdtempSync(path.resolve(".test-variants-"));
  const vault = path.join(dir, "vault"),
    root = path.join(dir, "Код");
  fs.mkdirSync(root);
  const file = (where: string, name = "Данные.ts") => path.join(where, name);
  const write = (where: string, text: string) =>
    fs.writeFileSync(file(where), text);
  const read = (where: string) => fs.readFileSync(file(where), "utf8");
  const base = "one\n2\n3\n4\nfive\n";
  write(root, base);
  fs.writeFileSync(file(root, ".env"), "secret");
  fs.writeFileSync(file(root, ".gitignore"), "ignore.txt");
  fs.writeFileSync(file(root, "ignore.txt"), "ignored");
  const long = path.join(root, "каталог".repeat(17), "путь".repeat(33));
  fs.mkdirSync(long, { recursive: true });
  fs.writeFileSync(file(long), "long");
  let { e, run } = client(vault);
  const id = run({ op: "add", path: root });
  assert.equal(run({ op: "repo", id }).state, "plain");
  e.capture(id, "Initial");
  const shot = run({ op: "history", id })[0].id;
  const create = (source: Ref) =>
    run({ op: "createVariant", source, meta, parent: dir, worktree: false });
  const find = (key: number) =>
    run({ op: "family", id }).items.find((x) => x.id === key)!;
  const v = create(disk(id)),
    copy = find(v).path;
  assert.ok(
    !fs.existsSync(file(copy, ".env")) &&
      !fs.existsSync(file(copy, "ignore.txt")),
  );
  assert.ok(fs.existsSync(file(path.join(copy, path.relative(root, long)))));
  write(copy, "A\n2\n3\n4\nB\n");
  assert.equal(read(root), base);
  const child = create(disk(v));
  assert.equal(find(child).parent, v);
  assert.equal(read(find(child).path), read(copy));
  const older = create({ kind: "shot", id, shot });
  assert.equal(read(find(older).path), base);
  const plan = (paths = ["Данные.ts"]) => {
    const diff = run({ op: "compareRefs", a: disk(v), b: disk(id) });
    return run({
      op: "transfer",
      id,
      source: v,
      paths,
      comparison: diff.token,
    });
  };
  const apply = (token: string, hunks?: number[], accept = false) =>
    run({ op: "apply", token, hunks, accept });
  apply(plan().token, [0]);
  assert.equal(read(root), "A\n2\n3\n4\nfive\n");
  e.db.close();
  ({ e, run } = client(vault));
  apply(run({ op: "undo", id }).token);
  assert.equal(read(root), base);
  write(root, "one\n2\nlocal\n4\nfive\n");
  e.capture(id, "Local");
  fs.writeFileSync(file(copy, "extra.txt"), "new");
  const multi = plan(["Данные.ts", "extra.txt"]);
  assert.ok(!multi.entries.some((x) => x.conflict));
  apply(multi.token);
  assert.equal(read(root), "A\n2\nlocal\n4\nB\n");
  apply(run({ op: "undo", id }).token, undefined, true);
  assert.ok(!fs.existsSync(file(root, "extra.txt")));
  write(root, "different\n2\n3\n4\nfive\n");
  const overlap = plan();
  assert.equal(overlap.entries[0].conflict, true);
  assert.throws(() => apply(overlap.token), /CONFLICT/);
  const stale = plan();
  write(copy, "late");
  assert.throws(() => apply(stale.token, undefined, true), /CONFLICT/);
  assert.ok(read(root).startsWith("different"));
  apply(plan().token, undefined, true);
  assert.equal(read(root), "late");
  run({ op: "editVariant", id: v, meta: { ...meta, name: "Версия Б" } });
  run({ op: "archive", id: v, archived: true });
  assert.throws(() => run({ op: "add", path: copy }), /STALE/);
  const remove = (key: number, confirm = true) =>
    run({
      op: "removeVariant",
      id: key,
      name: "Версия Б",
      confirm,
      undo: false,
    });
  assert.throws(() => remove(v, false), /CONFIRM/);
  assert.throws(() => remove(id), /CONFIRM/);
  assert.throws(() => remove(v), /DIRTY/);
  e.capture(v, "Save");
  remove(v);
  assert.ok(!fs.existsSync(copy));
  assert.ok(fs.existsSync(find(v).path));
  run({
    op: "removeVariant",
    id: v,
    name: "Версия Б",
    confirm: true,
    undo: true,
  });
  fs.writeFileSync(file(copy, ".ark-rewind"), "tampered");
  assert.throws(() => remove(v), /REPLACED/);
  assert.equal(read(copy), "late");
  const interrupted = find(older).path;
  const dest = path.join(dir, "ARK-Removed-interrupted");
  run({ op: "archive", id: older, archived: true });
  e.db
    .prepare(
      "INSERT INTO variant_jobs(dest,family,id,original,undo) VALUES(?,?,?,?,0)",
    )
    .run(dest, id, older, interrupted);
  fs.renameSync(interrupted, dest);
  e.db.close();
  ({ e, run } = client(vault));
  assert.equal(find(older).removed, 1);
  assert.equal(find(older).path, dest);
  assert.equal(read(dest), base);
  assert.equal(run({ op: "read", id: shot, path: "Данные.ts" }), base);
  e.db.close();
});
