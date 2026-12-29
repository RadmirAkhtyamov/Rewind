import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Engine } from "../src/main/engine.ts";
import { parts } from "../src/main/export.ts";
import { validateRequest } from "../src/main/request.ts";

test("worker requests require explicitly typed write and cleanup arguments", () => {
  const valid = { op: "apply", token: "preview", accept: false, hunks: [0] };
  assert.equal(validateRequest(valid), valid);
  assert.throws(
    () => validateRequest({ ...valid, accept: "false" }),
    /REQUEST/,
  );
  assert.throws(() => validateRequest({ ...valid, hunks: [0.5] }), /REQUEST/);
  assert.throws(
    () =>
      validateRequest({
        op: "removeVariant",
        id: 1,
        name: "Fixture",
        confirm: 1,
        undo: false,
      }),
    /REQUEST/,
  );
  assert.throws(
    () => validateRequest({ op: "clearFrames", id: 1, ids: ["1"] }),
    /REQUEST/,
  );
  assert.throws(
    () => validateRequest({ op: "launch", id: 1, tool: "other" }),
    /REQUEST/,
  );
  assert.throws(() => validateRequest({ op: "other" }), /REQUEST/);
});

test("snapshot paths reject Windows device names before any filesystem operation", () => {
  for (const name of [
    "COM¹.ts",
    "path/lpt².txt",
    "CONIN$",
    "conout$.txt",
    "NUL .txt",
  ])
    assert.throws(() => parts(name), /PATH/);
  assert.deepEqual(parts("controls/com¹ponent.ts"), [
    "controls",
    "com¹ponent.ts",
  ]);
});

test("opening a future vault does not modify its database or create sidecars", () => {
  const dir = fs.mkdtempSync(path.resolve(".test-future-vault-"));
  const database = path.join(dir, "history.sqlite");
  const future = new DatabaseSync(database);
  future.exec("CREATE TABLE future(data TEXT); PRAGMA user_version=7");
  future.close();
  const before = fs.readFileSync(database);
  assert.throws(() => new Engine(dir), /VERSION/);
  assert.deepEqual(fs.readFileSync(database), before);
  assert.deepEqual(fs.readdirSync(dir), ["history.sqlite"]);
});
