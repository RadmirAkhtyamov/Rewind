import path from "node:path";
import fs from "node:fs";
import { fixture, sidebar } from "./aiFixture.ts";
import { Indexer } from "../src/ai/indexer.ts";
import { impact, related } from "../src/ai/relations.ts";
import { build } from "../src/ai/build.ts";
import assert from "node:assert/strict";
for (const n of [100, 1000, 5000, 10000]) {
  const { e, id, vault, dir, write, selection } = fixture(),
    idx = new Indexer(e);
  let count = fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((x) => x.isFile() && x.name !== ".env").length;
  for (let i = count; i < n; i++)
    write(
      "src/views/Page" + i + ".tsx",
      "import {Sidebar} from '../navigation';export function Page" +
        i +
        "(){return <Sidebar path='/" +
        i +
        "' go={()=>{}}/>}",
    );
  const ref = { id, shot: 0 },
    ms = (fn) => {
      const start = performance.now();
      fn();
      return +(performance.now() - start).toFixed(1);
    };
  let src;
  const index = () => (src = idx.index(ref, sidebar));
  const cold = ms(index),
    warm = ms(index);
  assert.equal(src.parsed, 0);
  assert.equal(src.units.length, n);
  write(
    "src/views/Page" + (n - 1) + ".tsx",
    "export function Final(){return <main>Ready</main>}",
  );
  const edit = ms(index);
  assert.equal(src.parsed, 1);
  const graph = ms(() => {
    related(src.map, sidebar, 2, true);
    impact(src.map, sidebar, "Sidebar");
  });
  const context = ms(() => build(idx, { ...selection, to: ref }));
  idx.db.close();
  console.log(
    JSON.stringify({
      n,
      cold,
      warm,
      edit,
      graph,
      context,
      bytes: fs.statSync(path.join(vault, "analysis.sqlite")).size,
      rss: process.memoryUsage().rss,
      peakKiB: process.resourceUsage().maxRSS,
    }),
  );
  e.db.close();
}
