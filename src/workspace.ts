import type { Frame } from "./visual.ts";
import type { RestorePlan, Change, Shot, RestoreState } from "./shared.ts";
export type Ref =
  | { id: number; kind: "disk" }
  | { id: number; kind: "empty" }
  | { id: number; kind: "shot"; shot: number }
  | { id: number; kind: "commit"; hash: string };
export type Commit = {
  hash: string;
  parents: string[];
  author: string;
  time: number;
  message: string;
};
export type Branch = { name: string; hash: string; remote: boolean };
export type Status = {
  path: string;
  index: string;
  work: string;
  conflict: boolean;
};
export type Repository = {
  version: string;
  state: "missing" | "plain" | "error" | "repo";
  head: string;
  branch: string;
  branches: Branch[];
  commits: Commit[];
  files: Status[];
  github?: string;
  more: boolean;
};
export type VariantMeta = { name: string; color: string; description: string };
export type Variant = VariantMeta & {
  id: number;
  path: string;
  parent: number;
  family: number;
  created: number;
  origin: string;
  anchor: number;
  archived: number;
  removed: number;
  worktree: number;
  latest: number;
  count: number;
  bytes: number;
  dirty: number;
  cover?: Frame;
  restore?: RestoreState;
  error?: string;
};
export type Group = {
  items: Variant[];
  interrupted: { path: string; canDismiss: boolean }[];
  editor?: string;
};
export type Comparison = { token: string; files: Change[]; same: number };
export type WorkspaceRequest =
  | { op: "repo"; id: number; limit?: number }
  | { op: "family"; id: number }
  | {
      op: "createVariant";
      source: Ref;
      meta: VariantMeta;
      parent: string;
      worktree: boolean;
    }
  | { op: "editVariant"; id: number; meta: VariantMeta }
  | { op: "archive"; id: number; archived: boolean }
  | {
      op: "removeVariant";
      id: number;
      name: string;
      confirm: boolean;
      undo: boolean;
    }
  | { op: "compareRefs"; a: Ref; b: Ref }
  | { op: "refFile"; token: string; path: string }
  | {
      op: "transfer";
      id: number;
      source: number;
      paths: string[];
      comparison: string;
    }
  | {
      op: "launch";
      id: number;
      path?: string;
      tool: "reveal" | "editor" | "folder" | "github";
    }
  | { op: "dismissJob"; id: number; path: string };
export type WorkspaceResult<R> = R extends { op: "repo" }
  ? Repository
  : R extends { op: "family" }
    ? Group
    : R extends { op: "createVariant" }
      ? number
      : R extends { op: "compareRefs" }
        ? Comparison
        : R extends { op: "refFile" }
          ? [string, string]
          : R extends { op: "transfer" }
            ? RestorePlan
            : void;
export type Moment = Shot & { gitHead?: string; gitBranch?: string };
