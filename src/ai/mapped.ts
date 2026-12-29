import type { Indexer } from "./indexer.ts";
import type { Pair } from "./model.ts";
import { revision } from "../main/revisions.ts";
import { decode } from "../main/safeFiles.ts";
import { SourceMap } from "node:module";
import path from "node:path";
import ignore from "ignore";
// Only an explicit generated position can bridge an element to a source map.
// Do not dereference URLs or sourceRoot on disk.
export function mapped(engine: Indexer, ref: Pair, source: string) {
  const m = /^([\w./-]+\.js):(\d+):(\d+)$/.exec(source);
  if (!m || !ref.shot || !Number(m[3])) return "";
  const unit = engine.index(ref, m[1], false, true);
  const file = m[1] + ".map";
  if (
    !unit.map.has(m[1]) ||
    ignore().add(engine.options(ref.id).exclude).ignores(file)
  )
    return "";
  const rev = revision(engine.reader, {
    id: ref.id,
    kind: "shot",
    shot: ref.shot,
  });
  if (!rev.hashes.has(file)) return "";
  try {
    const raw = JSON.parse(decode(rev.read(file)));
    if (
      raw.version !== 3 ||
      !Array.isArray(raw.sources) ||
      raw.sections ||
      raw.sourceRoot
    )
      return "";
    const entry = new SourceMap({ ...raw, sourcesContent: [] }).findEntry(
      Number(m[2]) - 1,
      Number(m[3]) - 1,
    );
    if (
      !("originalSource" in entry) ||
      entry.generatedLine !== Number(m[2]) - 1 ||
      entry.generatedColumn !== Number(m[3]) - 1
    )
      return "";
    const name = path.posix.join(
      path.posix.dirname(file),
      entry.originalSource,
    );
    if (unit.map.has(name)) return name + ":" + (entry.originalLine + 1);
  } catch {
    /* Ambiguous or invalid mappings have no authority. */
  }
  return "";
}
