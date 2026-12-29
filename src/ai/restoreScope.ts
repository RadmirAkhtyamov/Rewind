import { matcher } from "../picker/match.ts";
import { elements } from "../main/structures.ts";
import type { ElementInfo } from "../picker/model.ts";
import type { Indexer, Source } from "./indexer.ts";
import { mapped } from "./mapped.ts";
import { related } from "./relations.ts";
import { mask } from "./privacy.ts";
import type {
  ComponentRef,
  RestoreScope,
  RestoreSelection,
  RestoreTarget,
} from "./restoreModel.ts";
import { restorePath } from "./restoreProposal.ts";

const same = (a: ComponentRef, b: ComponentRef) =>
  a.path === b.path && a.name === b.name;
const allowed = (path: string) => restorePath(path) && mask(path) === path;

export function restoreScope(engine: Indexer, selection: RestoreSelection) {
  const { origin, shot } = selection;
  if (
    ![origin.project, origin.frame, origin.shot, shot].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    !Number.isSafeInteger(origin.node) ||
    !origin.node ||
    origin.shot === shot ||
    !allowed(origin.component.path) ||
    typeof origin.component.name !== "string" ||
    origin.component.name.length > 256
  )
    throw Error("REQUEST");
  const db = engine.reader.db;
  const frame = db
    .prepare(
      "SELECT hash FROM media.frames WHERE id=? AND project=? AND shot=?",
    )
    .get(origin.frame, origin.project, origin.shot);
  if (!frame) throw Error("STALE");
  const a = engine.index(
    { id: origin.project, shot: origin.shot },
    origin.component.path,
  );
  const structure = elements(db, origin.frame);
  let node: ElementInfo | undefined = structure.layout?.nodes[origin.node - 1];
  if (!structure.layout?.nodes.length && origin.node < 0) {
    const binding = structure.bindings.find(
      (binding) => binding.node === origin.node,
    );
    if (binding?.area)
      node = {
        id: origin.node,
        box: binding.area,
        tag: "",
        role: "",
        source: "",
        parent: 0,
        nth: 0,
        classes: [],
        ident: "",
        z: 0,
        rects: [],
        hint: "",
      };
  }
  if (!node) throw Error("LINK");
  const source = matcher(a, structure)(
    node,
    mapped(engine, a.ref, node.source),
  )[0];
  if (
    !source ||
    !same(source, origin.component) ||
    !["EXACT", "HIGH", "MANUAL"].includes(source.confidence)
  )
    throw Error("LINK");
  const original = a.map.get(source.path)!;
  const originalSymbols = original.symbols.filter(
    (symbol) => symbol.name === source.name,
  );
  if (original.kind === "asset" || original.error || originalSymbols.length > 1)
    throw Error("LINK");
  const b = engine.index({ id: origin.project, shot }, source.path);
  const targets = targetOptions(b, source, originalSymbols[0]);
  const automatic = targets.find((option) => option.basis === "same");
  const target = selection.target
    ? targets.find((option) => same(option, selection.target!))
    : automatic;
  const scope: RestoreScope = {
    source,
    region: node.box,
    sourceHash: original.hash,
    target,
    targets,
    files: [],
  };
  if (target) {
    const files = new Set([
      target.path,
      ...related(b.map, target.path, 2, false, target.name).keys(),
      ...related(a.map, source.path, 2, false, source.name).keys(),
    ]);
    const aliases = new Set<string>(),
      collisions = new Set<string>();
    for (const path of b.map.keys()) {
      const key = path.normalize("NFC").toLowerCase();
      if (aliases.has(key)) collisions.add(key);
      aliases.add(key);
    }
    for (const path of files) {
      const beforePath = path === target.path ? source.path : path;
      const before = a.map.get(beforePath);
      const after = b.map.get(path);
      if (
        !after ||
        after.kind === "asset" ||
        after.error ||
        !allowed(path) ||
        collisions.has(path.toLowerCase()) ||
        (before && !allowed(beforePath))
      )
        continue;
      scope.files.push({
        path,
        targetHash: after.hash,
        historical: before
          ? { path: beforePath, hash: before.hash }
          : undefined,
        kind: after.kind,
      });
      if (scope.files.length >= 120) break;
    }
  }
  return { scope, a, b, frameHash: String(frame.hash) };
}

function targetOptions(
  b: Source,
  source: ComponentRef,
  original: Source["units"][number]["symbols"][number] | undefined,
) {
  const targets: RestoreTarget[] = [];
  for (const unit of b.units) {
    if (unit.kind === "asset" || unit.error || !allowed(unit.path)) continue;
    if (!source.name) {
      if (unit.path === source.path)
        targets.push({ path: unit.path, name: "", basis: "same" });
      continue;
    }
    for (const symbol of unit.symbols) {
      const name = symbol.name;
      const basis =
        name === source.name && unit.path === source.path
          ? "same"
          : original && symbol.hash === original.hash
            ? "hash"
            : name === source.name
              ? "name"
              : original && symbol.shape && symbol.shape === original.shape
                ? "shape"
                : undefined;
      if (
        !basis ||
        unit.symbols.filter((item) => item.name === name).length !== 1
      )
        continue;
      targets.push({ path: unit.path, name, basis });
    }
  }
  const order = { same: 0, hash: 1, name: 2, shape: 3 };
  return targets.sort((a, b) => order[a.basis] - order[b.basis]).slice(0, 40);
}
