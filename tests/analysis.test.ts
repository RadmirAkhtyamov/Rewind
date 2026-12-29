import { fixture as gitFixture } from "./gitFixture.ts";
import { Engine } from "../src/main/engine.ts";
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { fixture, sidebar, instructions } from "./aiFixture.ts";
import { Indexer } from "../src/ai/indexer.ts";
import { report } from "../src/ai/history.ts";
import { impact, related } from "../src/ai/relations.ts";
import { parse } from "../src/ai/parser.ts";
import { scrub } from "../src/ai/privacy.ts";
import { build } from "../src/ai/build.ts";
import { format, scenarios } from "../src/ai/scenarios.ts";
test("AST syntax recovery, exports, JSX, hooks, wrappers, partial markup", () => {
  const jsx = parse(
    "jsx",
    "export const Input=React.memo(()=> <input/>);export default function Form(){return <Input/>}",
  );
  assert.deepEqual(
    jsx.symbols.map((x) => x.kind),
    ["React.memo", "function"],
  );
  assert.deepEqual(jsx.exports, [
    ["Input", "Input"],
    ["default", "Form"],
  ]);
  assert.ok(parse("tsx", "export function Broken( { return <div>").error);
  assert.ok(parse("scss", ".test {").error);
  assert.ok(parse("json", "{").error);
  assert.equal(
    parse("html", '<img src="logo.svg">').imports[0].spec,
    "logo.svg",
  );
  assert.equal(
    parse("css", '.one{background:url("./hero.png")}').imports[0].spec,
    "./hero.png",
  );
  assert.equal(parse("ts", "import('./view')").imports[0].spec, "./view");
});
test("Component history, barrel consumption, TypeScript changes and styles", () => {
  const { e, selection: s } = fixture(),
    idx = new Indexer(e),
    src = idx.index(s.to);
  try {
    assert.equal(src.units.flatMap((x) => x.symbols).length, 25);
    const names = src.map.get("src/screens.tsx")!.symbols.map((x) => x.kind);
    for (const k of ["memo", "forwardRef", "class", "arrow"])
      assert.ok(names.includes(k));
    assert.ok(src.units.some((u) => u.symbols.some((x) => x.kind === "hook")));
    assert.ok(src.map.get(sidebar)!.edges.includes("src/types.ts"));
    assert.deepEqual(impact(src.map, sidebar, s.symbol).uses, [
      "src/App.tsx · App",
    ]);
    assert.ok(related(src.map, sidebar, 2, true).has("src/App.tsx"));
    const r = report(idx, s);
    assert.deepEqual(
      r.history.map((h) => h.shot),
      [1, 2, 3],
    );
    assert.ok(r.history[1].style.length);
    assert.ok(r.history[2].delta.some((x) => x.includes("useSession")));
    assert.match(r.patch, /readAll/);
    assert.ok(r.props.some((p) => p.includes("compact")));
  } finally {
    idx.db.close();
    e.db.close();
  }
});
test("Cycles, unresolved edges, persistent hash cache, single change, moved and ambiguous symbols", () => {
  const { e, id, dir, write, selection: s } = fixture();
  write("a.ts", "import './b'");
  write("b.ts", "import './a';import './missing'");
  let idx = new Indexer(e);
  const ref = { id, shot: 0 },
    first = idx.index(ref, sidebar);
  assert.equal(first.units[0].path, sidebar);
  assert.equal(first.map.get("a.ts")?.cycle, true);
  assert.deepEqual(first.map.get("b.ts")?.missing, ["./missing"]);
  idx.db.close();
  idx = new Indexer(e);
  assert.equal(idx.index(ref).parsed, 0);
  write("b.ts", "export const x = 1");
  const updated = idx.index(ref);
  assert.equal(updated.parsed, 1);
  assert.equal(updated.map.get("a.ts")?.cycle, false);
  const next = "src/navigation/Menu.tsx";
  fs.renameSync(path.join(dir, sidebar), path.join(dir, next));
  e.capture(id, "move");
  const r = report(idx, {
    ...s,
    to: { id, shot: 4 },
    from: s.to,
    files: [next],
  });
  assert.equal(r.oldPath, sidebar);
  assert.equal(r.history.at(-1)?.path, next);
  fs.copyFileSync(path.join(dir, next), path.join(dir, sidebar));
  e.capture(id, "copies");
  fs.renameSync(path.join(dir, next), path.join(dir, "other.tsx"));
  fs.renameSync(path.join(dir, sidebar), path.join(dir, "second.tsx"));
  e.capture(id, "candidates");
  const amb = report(idx, {
    ...s,
    from: { id, shot: 5 },
    to: { id, shot: 6 },
    files: ["other.tsx"],
  });
  assert.equal(amb.oldPath, "");
  assert.ok(amb.history.some((v) => v.alternatives.length === 2));
  idx.db.close();
  e.db.close();
});
test("Builder, language, offline formats, local privacy and budget", () => {
  const { e, selection: s, id, write } = fixture(),
    idx = new Indexer(e);
  write(
    "values.ts",
    'const apiKey = "SYNTHETIC_12345"; const password="TEST_VALUE"',
  );
  idx.options(id, { off: false, exclude: "private/**" });
  const ref = { id, shot: 0 },
    src = idx.index(ref);
  assert.ok(!src.map.has("private/cache.ts") && !src.map.has(".env"));
  const result = build(idx, { ...s, to: ref, files: [sidebar, "values.ts"] });
  assert.ok(result.masked >= 2);
  for (const ext of ["json", "txt", "md"]) {
    const text = format(result, ext);
    assert.ok(
      text.includes(instructions) &&
        text.includes("readAll") &&
        text.includes("Sidebar.module.scss"),
    );
    assert.doesNotMatch(
      text,
      /privateExample|SYNTHETIC|TEST_VALUE|Billing.tsx|[A-Z]:[\\/]/,
    );
  }
  assert.doesNotMatch(
    scrub(
      "-----BEGIN PRIVATE KEY-----\nARTIFICIAL\n-----END PRIVATE KEY-----\nsk-synthetic_abcdef",
    ),
    /ARTIFICIAL|synthetic/,
  );
  const small = build(idx, { ...s, budget: 128 });
  assert.ok(
    small.tokens > 128 && small.costs.some((c) => c.reason === "budget"),
  );
  assert.ok(small.prompt.includes("readAll"));
  for (const mode of ["diff", "outline", "full"] as const) {
    const data = build(idx, {
      ...s,
      mode,
      en: true,
      template: scenarios[1][3],
      instructions: "",
      omit: ["src/types.ts"],
    });
    assert.ok(data.prompt.includes("Recover behavior of Sidebar"));
    assert.ok(data.costs.some((c) => c.reason === "excluded"));
  }
  idx.options(id, { off: true, exclude: "" });
  assert.throws(() => idx.index(ref), /OFF/);
  idx.db.close();
  e.db.close();
});

test("Analysis can pair a local commit and a separate variant without changing Git", () => {
  const f = gitFixture(),
    hashes = f.seed(),
    e = new Engine(f.vault),
    idx = new Indexer(e);
  try {
    const id = e.run({ op: "add", path: f.root }) as number;
    e.capture(id, "Origin");
    const variant = e.run({
      op: "createVariant",
      source: { id, kind: "disk" },
      meta: { name: "Experiment", description: "Isolation", color: "#12abef" },
      parent: f.dir,
      worktree: false,
    }) as number;
    const from = { id, commit: hashes[0], shot: 0 },
      to = { id: variant, shot: 0 };
    const request = {
      from,
      to,
      files: ["layout.ts"],
      symbol: "",
      depth: 1,
      omit: [],
      mode: "full" as const,
      budget: 8192,
      template: "Inspect {file}",
      instructions: "",
      profile: "Universal",
      en: true,
    };
    const out = build(idx, request);
    assert.match(out.prompt, /theme = 'light'/);
    assert.match(out.prompt, /theme = 'night'/);
    assert.ok(out.prompt.includes(hashes[0].slice(0, 10)));
    assert.equal(f.run("rev-parse", "HEAD").toString().trim(), hashes[3]);
    assert.equal(
      fs.readFileSync(path.join(f.root, "layout.ts"), "utf8"),
      f.line(3),
    );
  } finally {
    idx.db.close();
    e.db.close();
  }
});
