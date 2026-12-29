import type { Request } from "../shared.ts";

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => typeof v === "string";
const bool = (v: unknown) => typeof v === "boolean";
const number = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const index = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const list = (v: unknown, item: (entry: unknown) => boolean) =>
  Array.isArray(v) && v.every(item);
const strings = (v: unknown) => list(v, text);
const indices = (v: unknown) => list(v, index);
const opt = (v: unknown, check: (entry: unknown) => boolean) =>
  v === undefined || check(v);
const meta = (v: unknown) =>
  object(v) && text(v.name) && text(v.color) && text(v.description);
const ref = (v: unknown) =>
  object(v) &&
  index(v.id) &&
  (v.kind === "disk" ||
    v.kind === "empty" ||
    (v.kind === "shot" && index(v.shot)) ||
    (v.kind === "commit" && text(v.hash)));
const id = (v: Record<string, unknown>) => index(v.id);
const file = (v: Record<string, unknown>) => id(v) && text(v.path);
const tokenFile = (v: Record<string, unknown>) => text(v.token) && text(v.path);
const labeled = (v: Record<string, unknown>) => id(v) && text(v.label);
const days = (v: Record<string, unknown>) => id(v) && number(v.days);

const validators: Record<
  Request["op"],
  (v: Record<string, unknown>) => boolean
> = {
  list: () => true,
  verify: () => true,
  add: (v) => text(v.path),
  settings: ({ value }) =>
    object(value) &&
    text(value.lang) &&
    text(value.theme) &&
    number(value.delay) &&
    number(value.quota) &&
    text(value.exclude) &&
    bool(value.grid),
  open: id,
  fav: id,
  active: id,
  history: id,
  snapshot: labeled,
  pin: id,
  annotate: (v) => labeled(v) && text(v.note),
  metrics: (v) => index(v.shot),
  changes: (v) => index(v.from) && index(v.to),
  read: file,
  export: (v) => id(v) && text(v.parent) && opt(v.only, text),
  tree: (v) =>
    id(v) &&
    index(v.shot) &&
    text(v.dir) &&
    opt(v.show, bool) &&
    opt(v.deep, bool),
  source: (v) => file(v) && index(v.shot),
  revisions: file,
  plan: (v) => id(v) && index(v.shot) && opt(v.paths, strings),
  undo: id,
  inspect: tokenFile,
  apply: (v) => text(v.token) && bool(v.accept) && opt(v.hunks, indices),
  preview: days,
  prune: ({ plan }) =>
    object(plan) &&
    indices(plan.ids) &&
    list(plan.times, number) &&
    number(plan.bytes) &&
    number(plan.cutoff) &&
    index(plan.project),
  repo: (v) => id(v) && opt(v.limit, index),
  family: id,
  createVariant: (v) =>
    ref(v.source) && meta(v.meta) && text(v.parent) && bool(v.worktree),
  editVariant: (v) => id(v) && meta(v.meta),
  archive: (v) => id(v) && bool(v.archived),
  removeVariant: (v) =>
    id(v) && text(v.name) && bool(v.confirm) && bool(v.undo),
  compareRefs: (v) => ref(v.a) && ref(v.b),
  refFile: tokenFile,
  transfer: (v) =>
    id(v) && index(v.source) && strings(v.paths) && text(v.comparison),
  launch: (v) =>
    id(v) &&
    opt(v.path, text) &&
    (v.tool === "reveal" ||
      v.tool === "folder" ||
      v.tool === "editor" ||
      v.tool === "github"),
  dismissJob: file,
  regressionConfig: id,
  elements: (v) => index(v.frame),
  binding: (v) => index(v.frame) && object(v.binding),
  visual: id,
  configure: (v) => id(v) && object(v.config),
  detect: id,
  shoot: id,
  frame: (v) => text(v.hash) && bool(v.thumb),
  favoriteFrame: id,
  reviewFrames: days,
  clearFrames: (v) => id(v) && indices(v.ids),
};

export function validateRequest(value: unknown): Request {
  if (
    !object(value) ||
    typeof value.op !== "string" ||
    !Object.hasOwn(validators, value.op) ||
    !validators[value.op as Request["op"]](value)
  )
    throw Error("REQUEST");
  return value as Request;
}
