export type SymbolInfo = {
  id?: string;
  framework?: string;
  name: string;
  kind: string;
  start: number;
  end: number;
  line: number;
  last: number;
  props: string[];
  uses: string[];
  signature: string;
  hash: string;
  shape: string;
};
export type Link = {
  target?: string;
  spec: string;
  bindings: [string, string][];
  re?: boolean;
  type?: boolean;
};
export type Meta = {
  features?: import("../picker/model.ts").Feature[];
  lang: string;
  symbols: SymbolInfo[];
  imports: Link[];
  exports: [string, string][];
  types: string[];
  classes: string[];
  error?: string;
};
export type Unit = Meta & {
  path: string;
  hash: string;
  bytes: number;
  kind: string;
  edges: string[];
  parents: string[];
  missing: string[];
  external: string[];
  cycle: boolean;
  entry: boolean;
};
export type Index = {
  units: Unit[];
  stack: string[];
  parsed: number;
  skipped: number;
};
export type Pair = { id: number; shot: number; commit?: string };
export type Options = { off: boolean; exclude: string };
export type Selection = {
  from: Pair;
  to: Pair;
  files: string[];
  symbol: string;
  depth: number;
  omit: string[];
  mode: "full" | "diff" | "outline" | "smart";
  budget: number;
  template: string;
  instructions: string;
  profile: string;
  en: boolean;
  oldPath?: string;
};
export type Segment = { title: string; text: string };
export type Cost = {
  path: string;
  bytes: number;
  chars: number;
  group: number;
  reason: string;
};
export type Output = {
  sections: Segment[];
  prompt: string;
  costs: Cost[];
  tokens: number;
  masked: number;
  breakdown: number[];
  skipped: number;
};
export type Version = {
  shot: number;
  time: number;
  label: string;
  git: string;
  path: string;
  name: string;
  confidence: number;
  added: number;
  removed: number;
  delta: string[];
  style: string[];
  alternatives: string[];
};
export type Report = {
  sourceLinks: [string, number][];
  a: string;
  b: string;
  patch: string;
  props: string[];
  removed: string[];
  shared: string[];
  history: Version[];
  oldPath: string;
};
export type Operation =
  | {
      op: "restore-scope";
      selection: import("./restoreModel.ts").RestoreSelection;
    }
  | { op: "restore-build"; selection: import("./restoreModel.ts").RestoreBuild }
  | { op: "trace"; ref: Pair; path: string; name: string }
  | { op: "mapped"; ref: Pair; source: string }
  | { op: "index"; ref: Pair; priority: string; force: boolean }
  | { op: "report"; selection: Selection }
  | { op: "build"; selection: Selection }
  | { op: "options"; id: number; set?: Options };
export type Response<O extends Operation> = O extends { op: "restore-scope" }
  ? import("./restoreModel.ts").RestoreScope
  : O extends { op: "restore-build" }
    ? import("./restoreModel.ts").RestoreOutput
    : O extends { op: "trace" }
      ? Version[]
      : O extends { op: "mapped" }
        ? string
        : O extends { op: "index" }
          ? Index
          : O extends { op: "report" }
            ? Report
            : O extends { op: "build" }
              ? Output
              : Options;
export type Jump = {
  restore?: { origin: import("./restoreModel.ts").RestoreOrigin; shot: number };
  symbol?: string;
  instructions?: string;
  scenario?: number;
  oldPath?: string;
  files?: string[];
  path?: string;
  shot?: number;
  from?: number;
  tab?: number;
  commit?: string;
};
export const empty: Options = { off: false, exclude: "" };
export const unique = <T>(values: T[]) => Array.from(new Set(values));
export const key = (p: Pair) => JSON.stringify([p.id, p.shot, p.commit]);
export const symbolId = (path: string, name: string) =>
  JSON.stringify([path, name]);
