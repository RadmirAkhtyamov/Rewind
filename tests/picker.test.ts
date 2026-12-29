import { versions } from "../src/ai/history.ts";
import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fixture, sidebar } from "./aiFixture.ts";
import { Indexer } from "../src/ai/indexer.ts";
import { mapped } from "../src/ai/mapped.ts";
import { elements, bind, store, purge } from "../src/main/structures.ts";
import { matcher, counterpart } from "../src/picker/match.ts";
import {
  fit,
  preview,
  pointer,
  project,
  spatial,
  selector,
} from "../src/picker/geometry.ts";
import type { Layout, ElementInfo as Node } from "../src/picker/model.ts";
const box = { x: 22.3, y: 53.4, width: 80.53, height: 12 };
const node: Node = {
  id: 1,
  parent: 0,
  nth: 1,
  tag: "aside",
  ident: "",
  classes: ["_rail_934"],
  box,
  rects: [box],
  z: 0,
  hint: "",
  source: "",
  role: "complementary",
};
const layout: Layout = {
  version: 1,
  width: 810,
  height: 1200,
  dpr: 1.5,
  origin: [0, 0],
  scroll: [0, 175],
  viewport: [810, 670],
  truncated: false,
  nodes: [node],
};
test("picker • DOM to PNG to preview and back, 4 sizes × 6 zooms × 4 DPR × 5 interface scales", () => {
  for (const [w, h] of [
    [900, 600],
    [1366, 768],
    [1920, 1080],
    [2560, 1440],
  ])
    for (const zoom of [0.5, 0.75, 1, 1.25, 1.5, 2])
      for (const scale of [0.5, 1, 1.5, 2])
        for (const dpi of [1, 1.25, 1.5, 1.75, 2]) {
          const png = {
            x: 0,
            y: 0,
            width: Math.round(layout.width * scale),
            height: Math.round(layout.height * scale),
          };
          const parent = {
            width: (w - 320) * zoom * dpi,
            height: (h - 140) * zoom * dpi,
            x: 181 - zoom * 225,
            y: 45 - zoom * 87,
          };
          const screen = fit(png, parent);
          const rendered = preview(
            png,
            {
              x: 181 - ((w - 320) * dpi) / 2,
              y: 45 - ((h - 140) * dpi) / 2,
              width: (w - 320) * dpi,
              height: (h - 140) * dpi,
            },
            {
              zoom,
              x: parent.x - 181 + parent.width / 2,
              y: parent.y - 45 + parent.height / 2,
            },
          );
          for (const k of ["x", "y", "width", "height"] as const)
            assert.ok(Math.abs(screen[k] - rendered[k]) < 1e-8);
          const b = project(project(box, layout, png), png, screen);
          const p = pointer(b.x, b.y, screen, layout);
          assert.ok(
            Math.abs(box.x - p.x) < 1e-8 && Math.abs(box.y - p.y) < 1e-8,
          );
          assert.ok(
            Math.abs(b.width / screen.width - box.width / layout.width) < 1e-8,
          );
        }
});
test("picker • ordered overlaps, fragmented inline content, hierarchy", () => {
  const l = {
    ...layout,
    nodes: [
      node,
      {
        ...node,
        id: 2,
        parent: 1,
        tag: "span",
        z: 15,
        rects: [
          { ...box, width: 12 },
          { ...box, x: 72 },
        ],
      },
    ],
  };
  const hit = spatial(l);
  assert.deepEqual(
    hit(24, 56).map((n) => n.id),
    [2, 1],
  );
  assert.equal(hit(48, 56).length, 1);
  assert.equal(
    selector(l, l.nodes[1]),
    "aside:nth-child(1) > span:nth-child(1)",
  );
});
test("picker • local markup, modules, Tailwind, ambiguity, source maps, removals", () => {
  const { e, id, write, dir } = fixture();
  write(
    "page.html",
    '<section class="hello" data-ark-source="page.html:1"></section>',
  );
  write(
    "button.jsx",
    'export function Button(){return <button className={enabled?"px-4 bg-blue":"px-4"} />} ',
  );
  write("app.js", "export const App=0");
  write(
    "app.js.map",
    JSON.stringify({
      version: 3,
      file: "app.js",
      sources: ["button.jsx"],
      mappings: "AAAA",
      names: [],
    }),
  );
  e.capture(id, "test");
  const idx = new Indexer(e),
    ref = { id, shot: 4 };
  try {
    const src = idx.index(ref);
    const match = matcher(src, { bindings: [], layout });
    assert.equal(match(node)[0].path, sidebar);
    const html = {
      ...node,
      id: 2,
      tag: "section",
      classes: ["hello"],
      source: "page.html:1",
    };
    assert.equal(match(html)[0].confidence, "EXACT");
    const js = { ...node, id: 3, tag: "button", classes: ["px-4", "bg-blue"] };
    assert.equal(match(js)[0].name, "Button");
    assert.equal(mapped(idx, ref, "app.js:1:1"), "button.jsx:1");
    assert.equal(match(js, "button.jsx:1")[0].confidence, "EXACT");
    assert.equal(mapped(idx, ref, "app.js:1:3"), "");
    assert.equal(match({ ...node, id: 4, tag: "unseen" }).length, 0);
    const c = match(node)[0];
    assert.equal(
      counterpart(
        { ...layout, nodes: [node, { ...node, id: 9 }] },
        node,
        c,
        match,
        [],
      ),
      undefined,
    );
    assert.equal(
      counterpart({ ...layout, nodes: [] }, node, c, match, []),
      undefined,
    );
    write(
      "second.jsx",
      'export function Second(){return <button className="px-4 bg-blue"/>}',
    );
    e.capture(id, "ambiguous");
    const ambiguous = matcher(idx.index({ id, shot: 5 }), { bindings: [] })(js);
    assert.equal(ambiguous[0].confidence, "MEDIUM");
    assert.equal(ambiguous[1].confidence, "MEDIUM");
    assert.ok(path.isAbsolute(dir));
  } finally {
    idx.db.close();
    e.db.close();
  }
});
test("picker • dedup, binding scope, stale hash, integrity and orphan collection", () => {
  const { e, vault } = fixture();
  const db = e.db;
  const key = String(
    db.prepare("SELECT hash FROM files WHERE shot=1 AND path=?").get(sidebar)
      ?.hash,
  );
  db.exec(
    "INSERT INTO media.images VALUES('test',x'00',x'00');INSERT INTO media.frames(id,project,shot,hash) VALUES(1,1,1,'test'),(2,1,2,'test'),(3,1,3,'test')",
  );
  for (const id of [1, 2]) store(db, id, JSON.stringify(layout));
  assert.equal(db.prepare("SELECT count(*) n FROM media.layouts").get()?.n, 1);
  const b = { path: sidebar, name: "Sidebar", node: 1, hash: key };
  bind(db, 1, b);
  assert.throws(() => bind(db, 2, b), /STALE/);
  assert.equal(elements(db, 2).bindings.length, 0);
  assert.equal(elements(db, 3).layout, undefined);
  const other = new DatabaseSync(path.join(vault, "visual.sqlite"), {
    readOnly: true,
  });
  assert.equal(
    other.prepare("SELECT hash FROM bindings WHERE frame=1").get()?.hash,
    key,
  );
  other.close();
  db.exec("DELETE FROM media.frames WHERE id=1");
  purge(db);
  assert.equal(elements(db, 1).bindings.length, 0);
  assert.deepEqual(elements(db, 2).layout, layout);
  db.exec("UPDATE media.layouts SET data=x'12'");
  assert.throws(() => elements(db, 2), /INTEGRITY/);
  db.exec("DELETE FROM media.frames WHERE id=2");
  purge(db);
  assert.equal(db.prepare("SELECT count(*) n FROM media.layouts").get()?.n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM shots").get()?.n, 3);
  db.close();
});

test("picker • historical provenance after a move and removal in an isolated project", () => {
  const { e, id, dir } = fixture();
  const idx = new Indexer(e);
  try {
    const next = "src/navigation/Rail.tsx";
    fs.renameSync(path.join(dir, sidebar), path.join(dir, next));
    e.capture(id, "renamed file");
    fs.unlinkSync(path.join(dir, next));
    e.capture(id, "removed");
    const first = idx.index({ id, shot: 3 });
    const list = versions(idx, first, first.map.get(sidebar)!, "Sidebar", true);
    assert.equal(list.find((x) => x.shot === 4)?.path, next);
    assert.equal(list.find((x) => x.shot === 5)?.path, "");
  } finally {
    idx.db.close();
    e.db.close();
  }
});
