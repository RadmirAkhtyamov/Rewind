import type { Options, Output, Pair } from "./model.ts";
import type { Candidate, Rect } from "../picker/model.ts";

export type ComponentRef = { path: string; name: string };
export type RestoreOrigin = {
  project: number;
  frame: number;
  shot: number;
  node: number;
  component: ComponentRef;
};
export type RestoreSelection = {
  origin: RestoreOrigin;
  shot: number;
  target?: ComponentRef;
};
export type RestoreBuild = RestoreSelection & {
  files: string[];
  recover: string;
  preserve: string;
  budget: number;
  en: boolean;
};
export type RestoreFile = {
  path: string;
  targetHash: string;
  historical?: { path: string; hash: string };
  kind: string;
};
export type RestoreTarget = ComponentRef & {
  basis: "same" | "hash" | "name" | "shape";
};
export type RestoreScope = {
  source: Candidate;
  region: Rect;
  sourceHash: string;
  targets: RestoreTarget[];
  target?: RestoreTarget;
  files: RestoreFile[];
};
export type RestoreTask = {
  version: 1;
  taskId: string;
  from: Pair;
  to: Pair;
  frame: number;
  frameHash: string;
  node: number;
  source: Candidate;
  region: Rect;
  target: RestoreTarget;
  files: RestoreFile[];
  recover: string;
  preserve: string;
};
export type RestorePolicy = { privacy: Options; exclude: string };
export type RestoreOutput = {
  task: RestoreTask;
  out: Output;
  policy: RestorePolicy;
};
export type RestoreExport = {
  selection: RestoreBuild;
  taskId: string;
  raw?: string;
};
export type ProposalInput = RestoreExport & { raw: string };
export type ProposalAction =
  | { op: "preview"; input: ProposalInput }
  | { op: "confirm"; token: string }
  | { op: "dismiss"; token: string };
export type ProposalIssue = {
  code: string;
  edit?: number;
  diagnostic?: string;
};
export type ProposalFile = {
  path: string;
  issue?: ProposalIssue;
  before?: string;
  after?: string;
  bom?: boolean;
  format?: string;
  diff?: { offset: number; before: string; after: string }[];
};
export type ProposalPreview = {
  project: { id: number; name: string; root: string };
  source: number;
  target: number;
  files: ProposalFile[];
  token?: string;
};
export type RestoreProposal = {
  version: 1;
  taskId: string;
  summary: string;
  changes: {
    path: string;
    description: string;
    edits: { before: string; after: string }[];
  }[];
  questions: string[];
};
export const restoreLimits = {
  response: 64 * 1024,
  files: 24,
  instructions: 4000,
  edit: 8192,
  edits: 16,
} as const;
