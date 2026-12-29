import type { WorkspaceRequest, WorkspaceResult } from "./workspace.ts";
import type { VisualRequest, VisualResult } from "./visual";
export type Settings = {
  lang: "ru" | "en";
  theme: "dark" | "light" | "system";
  delay: number;
  quota: number;
  exclude: string;
  grid: boolean;
};
export type Project = {
  branch?: string;
  cover?: import("./visual").Frame;
  id: number;
  path: string;
  name: string;
  stack: string;
  fav: number;
  active: number;
  opened: number;
  count: number;
  latest: number | null;
  size: number;
  restore?: RestoreState;
  archived?: number;
  family?: number;
};
export type Shot = {
  id: number;
  time: number;
  label: string;
  changes: number;
  pinned: number;
  note: string;
  automatic: number;
  gitHead?: string;
  gitBranch?: string;
};
export type Change = { path: string; kind: "+" | "-" | "~" };
export type Revision = Shot & { kind: Change["kind"] };
export type Cleanup = {
  ids: number[];
  times: number[];
  bytes: number;
  cutoff: number;
  project: number;
};
export type RestoreEntry = {
  path: string;
  before: string | null;
  after: string | null;
  oldSize: number;
  newSize: number;
  conflict: boolean;
  binary: boolean;
};
export type RestorePlan = {
  token: string;
  entries: RestoreEntry[];
  skipped: string[];
  undo: boolean;
  shot: number;
  proposalUndo?: boolean;
};
export type RestoreState = { pending: boolean; backup: number };
export type Entry = { path: string; folder: boolean; excluded?: boolean };
export type Request =
  | {
      op: "tree";
      id: number;
      shot: number;
      dir: string;
      show?: boolean;
      deep?: boolean;
    }
  | { op: "source"; id: number; shot: number; path: string }
  | WorkspaceRequest
  | VisualRequest
  | { op: "regressionConfig"; id: number }
  | { op: "plan"; id: number; shot: number; paths?: string[] }
  | { op: "undo"; id: number }
  | { op: "inspect"; token: string; path: string }
  | { op: "apply"; token: string; hunks?: number[]; accept: boolean }
  | { op: "annotate"; id: number; label: string; note: string }
  | { op: "revisions"; id: number; path: string }
  | { op: "preview"; id: number; days: number }
  | { op: "prune"; plan: Cleanup }
  | { op: "verify" }
  | { op: "list" }
  | { op: "settings"; value: Settings }
  | { op: "add"; path: string }
  | { op: "open" | "fav" | "active" | "history"; id: number }
  | { op: "snapshot"; id: number; label: string }
  | { op: "pin"; id: number }
  | { op: "metrics"; shot: number }
  | { op: "changes"; from: number; to: number }
  | { op: "export"; id: number; parent: string; only?: string }
  | { op: "read"; id: number; path: string };
export type State = {
  projects: Project[];
  settings: Settings;
  bytes: number;
  used: number;
  location: string;
  errors: Record<number, string>;
};
export type Result<R extends Request> = R extends { op: "tree" }
  ? Entry[]
  : R extends { op: "source" }
    ? { text: string; bytes: number }
    : R extends WorkspaceRequest
      ? WorkspaceResult<R>
      : R extends { op: "metrics" }
        ? { files: string; lines: string }
        : R extends VisualRequest
          ? VisualResult<R>
          : R extends { op: "plan" | "undo" }
            ? RestorePlan
            : R extends { op: "inspect" }
              ? [string, string]
              : R extends { op: "preview" }
                ? Cleanup
                : R extends { op: "revisions" }
                  ? Revision[]
                  : R extends { op: "verify" }
                    ? number
                    : R extends { op: "list" }
                      ? State
                      : R extends { op: "history" }
                        ? Shot[]
                        : R extends { op: "changes" }
                          ? Change[]
                          : R extends { op: "read" | "export" }
                            ? string
                            : R extends { op: "add" }
                              ? number
                              : void;
import type { Operation, Response } from "./ai/model.ts";
export type Bridge = {
  regression: <A extends import("./regression").RegressionAction>(
    action: A,
  ) => Promise<import("./regression").RegressionResult<A>>;
  copyContext: (text: string) => Promise<void>;
  provider: (
    action: import("./providers/model").Action,
  ) => Promise<import("./providers/model").Result>;
  stream: (cb: (token: string, text: string) => void) => () => void;
  ai: <O extends Operation>(r: O) => Promise<Response<O>>;
  cancelAI: () => Promise<void>;
  progressAI: (cb: (done: number, total: number) => void) => () => void;
  saveAI: (text: string, ext: string) => Promise<boolean>;
  saveRestore: (
    input: import("./ai/restoreModel.ts").RestoreExport,
  ) => Promise<boolean>;
  proposal: <A extends import("./ai/restoreModel.ts").ProposalAction>(
    action: A,
  ) => Promise<
    A extends { op: "preview" }
      ? import("./ai/restoreModel.ts").ProposalPreview
      : void
  >;
  zoom: (percent: number) => void;
  demo: () => Promise<void>;
  isDemo: boolean;
  movie: (r: import("./movie").MovieCommand) => Promise<string>;
  run: <R extends Request>(request: R) => Promise<Result<R>>;
  savePng: (png: Uint8Array) => Promise<boolean>;
  folder: () => Promise<string | undefined>;
  path: (file: File) => string;
  watch: (cb: (id: number) => void) => () => void;
  updated: (cb: () => void) => () => void;
};
