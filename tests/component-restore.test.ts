import assert from "node:assert/strict";
import { test } from "node:test";
import { restorePath, restoreProposal } from "../src/ai/restoreProposal.ts";
import type { RestoreTask } from "../src/ai/restoreModel.ts";
import { Answer } from "../src/providers/stream.ts";

const paths = ["src/Sidebar.tsx", "src/Sidebar.css"];
const files = paths.map((path) => ({
  path,
  targetHash: "fixture",
  kind: "text",
}));
const task: RestoreTask = {
  version: 1,
  taskId: "orbit-1-to-3",
  from: { id: 1, shot: 1 },
  to: { id: 1, shot: 3 },
  frame: 1,
  frameHash: "fixture",
  node: 1,
  region: { x: 0, y: 0, width: 288, height: 600 },
  source: {
    path: paths[0],
    name: "Sidebar",
    line: 1,
    last: 2,
    confidence: "MANUAL",
    reasons: ["manual"],
  },
  target: { path: paths[0], name: "Sidebar", basis: "same" },
  files,
  recover: "Return the original width",
  preserve: "Preserve Account and navigation",
};
const change = {
  path: paths[1],
  description: "Restore width",
  edits: [{ before: "232px", after: "288px" }],
};
const response = {
  version: 1,
  taskId: task.taskId,
  summary: "Restore the Sidebar appearance",
  changes: [change],
  questions: [],
};
const check = (v: unknown) => restoreProposal(JSON.stringify(v), task);

test("component restore accepts complete bound JSON and preserves source fragments", () => {
  assert.deepEqual(check(response), response);
  const snippets = {
    ...change,
    edits: [
      {
        before: '<analysis>{"path":1}</analysis>',
        after: 'const x = "path:";',
      },
    ],
  };
  assert.deepEqual(check({ ...response, changes: [snippets] }).changes, [
    snippets,
  ]);
  assert.equal(
    check({ ...response, changes: [], questions: ["Which design token?"] })
      .questions.length,
    1,
  );
});

test("component restore rejects stale, truncated, oversized and ambiguous JSON", () => {
  const raw = JSON.stringify(response);
  assert.throws(() => restoreProposal(raw.slice(0, -1), task), /FORMAT/);
  assert.throws(
    () => restoreProposal("~~~json\n" + raw + "\n~~~", task),
    /FORMAT/,
  );
  assert.throws(
    () =>
      restoreProposal(
        raw.replace('"version":1', '"version":0,"vers\\u0069on":1'),
        task,
      ),
    /FORMAT/,
  );
  assert.throws(
    () =>
      restoreProposal(
        raw.replace('"path":', '"path":"../outside","path":'),
        task,
      ),
    /FORMAT/,
  );
  assert.throws(() => check({ ...response, taskId: "different" }), /STALE/);
  assert.throws(() => restoreProposal("界".repeat(22000), task), /LIMIT/);
});

test("component restore requires exact approved target paths and text replacements", () => {
  for (const path of [
    "../src/Sidebar.css",
    "src/../Sidebar.css",
    "src/./Sidebar.css",
    "src//Sidebar.css",
    "./src/Sidebar.css",
    "/src/Sidebar.css",
    "C:/src/Sidebar.css",
    "src\\Sidebar.css",
    "src/Sidebar.css:stream",
    "src/Sidebar.css.",
    "src/Sidebar.css ",
    "src/%2e%2e.css",
    "src/CON.css",
    "src/SIDEB~1.CSS",
    "src/Side\u200bbar.css",
    "src/e\u0301.css",
  ]) {
    assert.equal(restorePath(path), false, path);
    assert.throws(
      () => check({ ...response, changes: [{ ...change, path }] }),
      /SCOPE/,
    );
  }
  for (const path of [
    "SRC/Sidebar.css",
    "src/navigation.tsx",
    "src/Account.tsx",
  ])
    assert.throws(
      () => check({ ...response, changes: [{ ...change, path }] }),
      /SCOPE/,
    );
  assert.throws(
    () => check({ ...response, changes: [change, change] }),
    /SCOPE/,
  );
  assert.throws(
    () => check({ ...response, changes: [{ ...change, operation: "delete" }] }),
    /FORMAT/,
  );
  assert.throws(
    () =>
      check({
        ...response,
        changes: [{ ...change, edits: [{ before: "232px", after: "" }] }],
      }),
    /FORMAT/,
  );
  assert.throws(
    () =>
      check({
        ...response,
        changes: [{ ...change, edits: [{ before: "232px", after: "232px" }] }],
      }),
    /FORMAT/,
  );
});

test("structured provider output keeps literal tags and marks filtered content incomplete", () => {
  const answer = new Answer("chat", true);
  answer.accept(
    JSON.stringify({
      choices: [
        {
          message: { content: '<analysis a="1">example</analysis>' },
          finish_reason: "content_filter",
        },
      ],
    }),
    false,
  );
  assert.equal(answer.visible("", true), '<analysis a="1">example</analysis>');
  assert.equal(answer.incomplete, true);
});
