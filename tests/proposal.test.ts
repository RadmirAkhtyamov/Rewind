import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { Engine } from "../src/main/engine.ts";
import { Indexer } from "../src/ai/indexer.ts";
import { prepareProposal, replaceText } from "../src/main/proposal.ts";
import { digest } from "../src/main/safeFiles.ts";
import type { RestoreProposal, RestoreTask } from "../src/ai/restoreModel.ts";

const names = ["src/Sidebar.css", "src/Account.ts"];
const originals = [
  "\uFEFF.rail {\r\n  width: 232px;\r\n}\r\n",
  "export const total = 4;\n",
];
const changes = [
  [{ before: "232px", after: "288px" }],
  [{ before: "total = 4", after: "total = 8" }],
];

function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.resolve(".test-proposal-"));
  const root = path.join(dir, "project");
  const store = path.join(dir, "vault");
  const file = (name: string) => path.join(root, name);
  const write = (name: string, value: string) =>
    fs.writeFileSync(file(name), value);
  const read = (name: string) => fs.readFileSync(file(name), "utf8");
  fs.mkdirSync(file("src"), { recursive: true });
  let e = new Engine(store);
  t.after(() => e.db.close());
  const id = e.run({ op: "add", path: root }) as number;
  for (const [i, name] of names.entries())
    write(name, originals[i].replace("232px", "288px"));
  write("keep", "untouched");
  e.capture(id, "source");
  for (const [i, name] of names.entries()) write(name, originals[i]);
  e.capture(id, "target");
  const source = e.db.prepare("SELECT hash FROM files WHERE shot=? AND path=?");
  e.db.exec("INSERT INTO media.images VALUES('frame',x'00',x'00')");
  e.db
    .prepare(
      "INSERT INTO media.frames(project,shot,route,device,hash) VALUES(?,1,'/','fixture','frame')",
    )
    .run(id);
  const index = new Indexer(e);
  t.after(() => index.db.close());
  const policy = { privacy: index.options(id), exclude: e.settings().exclude };
  const files = names.map((name) => ({
    path: name,
    targetHash: digest(fs.readFileSync(file(name)))!,
    historical: { path: name, hash: String(source.get(1, name)?.hash) },
    kind: "text",
  }));
  const task: RestoreTask = {
    version: 1,
    taskId: "test-task",
    from: { id, shot: 1 },
    to: { id, shot: 2 },
    frame: 1,
    frameHash: "frame",
    node: 1,
    source: {
      path: names[0],
      name: "",
      line: 1,
      last: 1,
      confidence: "MANUAL",
      reasons: [],
    },
    region: { x: 0, y: 0, width: 300, height: 600 },
    target: { path: names[0], name: "", basis: "same" },
    files,
    recover: "Sidebar width",
    preserve: "Other files",
  };
  function preview(edits = changes, overrides: Partial<RestoreProposal> = {}) {
    return e.restore.propose(
      {
        op: "proposal-preview",
        task,
        policy,
        raw: JSON.stringify({
          version: 1,
          taskId: task.taskId,
          summary: "Update test files",
          questions: [],
          changes: edits.map((edits, i) => ({
            path: names[i],
            description: "Test edit",
            edits,
          })),
          ...overrides,
        }),
      },
      prepareProposal,
    );
  }
  return {
    id,
    dir,
    file,
    write,
    read,
    preview,
    index,
    engine: () => e,
    restart: () => {
      e.db.close();
      e = new Engine(store);
      return e;
    },
  };
}

test("byte offsets and replacements preserve UTF-8 BOM, untouched bytes and original CRLF", () => {
  const old = Buffer.from("\uFEFF// Пример\r\nabc\r\ndef\r\n// τέλος\n");
  const next = replaceText(old, [
    { before: "def", after: "xyz" },
    { before: "abc\r\n", after: "123\n456\n" },
  ]);
  assert.equal(next.bom, true);
  assert.deepEqual(
    next.bytes,
    Buffer.from("\uFEFF// Пример\r\n123\r\n456\r\nxyz\r\n// τέλος\n"),
  );
  assert.equal(next.diff[0].offset, Buffer.byteLength("\uFEFF// Пример\r\n"));
  assert.equal(next.diff[0].after, "123\r\n456\r\n");
  assert.throws(
    () => replaceText(Buffer.from("aaa"), [{ before: "aa", after: "b" }]),
    /AMBIGUOUS/,
  );
});

test("proposal blocks missing, overlapping, out-of-scope and syntactically invalid edits", (t) => {
  const f = fixture(t);
  assert.equal(
    f.preview([[{ before: "unknown", after: "0" }]]).files[0].issue?.code,
    "MISSING",
  );
  assert.equal(
    f.preview([
      [
        { before: "232px", after: "0" },
        { before: "width: 232px", after: "width: 1px" },
      ],
    ]).files[0].issue?.code,
    "OVERLAP",
  );
  const bad = f.preview([[{ before: "232px", after: "/*" }]]);
  assert.equal(bad.files[0].issue?.code, "SYNTAX");
  assert.equal(bad.token, undefined);
  assert.throws(
    () =>
      f.preview([], {
        changes: [
          { path: "keep", description: "Outside scope", edits: changes[0] },
        ],
      }),
    /SCOPE/,
  );
  assert.throws(() => f.preview(changes, { taskId: "old-task" }), /STALE/);
  assert.deepEqual(names.map(f.read), originals);
  assert.equal(f.engine().restore.state(f.id), undefined);
});

test("only explicit single-use confirmation writes the reviewed bytes and undo works after restart", (t) => {
  const f = fixture(t);
  const restore = f.engine().restore;
  const refused = f.preview().token!;
  restore.dismissProposal(refused);
  assert.throws(() => restore.confirmProposal(refused), /STALE/);
  const plan = f.preview();
  assert.ok(plan.token);
  assert.throws(() => restore.apply(plan.token!, true), /REQUEST/);
  assert.deepEqual(names.map(f.read), originals);
  restore.confirmProposal(plan.token);
  assert.throws(() => restore.confirmProposal(plan.token!), /STALE/);
  for (const file of plan.files)
    assert.equal(digest(fs.readFileSync(f.file(file.path))), file.after);
  assert.equal(f.read("keep"), "untouched");
  const next = f.restart();
  const undo = next.restore.plan(f.id, 0, undefined, true);
  assert.ok(undo.proposalUndo);
  assert.equal(undo.entries.length, 2);
  next.restore.apply(undo.token, false);
  assert.deepEqual(names.map(f.read), originals);
  assert.equal(next.restore.state(f.id), undefined);
});

test("changes on disk, in ignore policy or in AI privacy invalidate approval", (t) => {
  const f = fixture(t);
  const restore = f.engine().restore;
  const before = f.preview().token!;
  f.write(names[1], "// later\n" + originals[1]);
  assert.throws(() => restore.confirmProposal(before), /CONFLICT/);
  assert.equal(f.preview().files[1].issue?.code, "CONFLICT");
  assert.equal(f.read(names[0]), originals[0]);
  f.write(names[1], originals[1]);
  const staleIgnore = f.preview().token!;
  f.write(".gitignore", "# policy changed");
  assert.throws(() => restore.confirmProposal(staleIgnore), /STALE/);
  const stalePrivacy = f.preview().token!;
  f.index.options(f.id, { off: false, exclude: "keep" });
  assert.throws(() => restore.confirmProposal(stalePrivacy), /STALE/);
  assert.deepEqual(names.map(f.read), originals);
  assert.equal(restore.state(f.id), undefined);
});

test("junction substitution blocks approval without writing outside the project", (t) => {
  const f = fixture(t);
  const token = f.preview().token!;
  const outside = path.join(f.dir, "outside");
  fs.renameSync(f.file("src"), outside);
  fs.symlinkSync(outside, f.file("src"), "junction");
  assert.throws(
    () => f.engine().restore.confirmProposal(token),
    /PATH|REPLACED/,
  );
  assert.deepEqual(names.map(f.read), originals);
  assert.equal(f.engine().restore.state(f.id), undefined);
});

test("partial batch recovers after reopen and late edits are retained during undo", (t) => {
  const f = fixture(t);
  const token = f.preview().token!;
  const rename = fs.renameSync;
  const failure = t.mock.method(
    fs,
    "renameSync",
    (from: fs.PathLike, to: fs.PathLike) => {
      if (to === f.file(names[1])) throw Error("TEST_WRITE_FAILURE");
      rename(from, to);
    },
  );
  assert.throws(
    () => f.engine().restore.confirmProposal(token),
    /TEST_WRITE_FAILURE/,
  );
  failure.mock.restore();
  assert.match(f.read(names[0]), /288px/);
  assert.equal(f.read(names[1]), originals[1]);
  const next = f.restart();
  assert.ok(next.restore.state(f.id)?.pending);
  const undo = next.restore.plan(f.id, 0, undefined, true);
  assert.deepEqual(
    undo.entries.map((entry) => entry.path),
    [names[0]],
  );
  next.restore.apply(undo.token, false);
  assert.deepEqual(names.map(f.read), originals);

  next.restore.confirmProposal(f.preview().token!);
  const oldUndo = next.restore.plan(f.id, 0, undefined, true);
  f.write(names[0], "/* edited after the undo preview */");
  assert.throws(() => next.restore.apply(oldUndo.token, false), /CONFLICT/);
  const freshUndo = next.restore.plan(f.id, 0, undefined, true);
  assert.deepEqual(freshUndo.skipped, [names[0]]);
  assert.throws(() => next.restore.apply(freshUndo.token, false), /CONFLICT/);
  next.restore.apply(next.restore.plan(f.id, 0, undefined, true).token, true);
  assert.equal(f.read(names[0]), "/* edited after the undo preview */");
  assert.equal(f.read(names[1]), originals[1]);
  assert.equal(next.restore.state(f.id), undefined);
});
