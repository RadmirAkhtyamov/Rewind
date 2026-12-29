export type Rect = { x: number; y: number; width: number; height: number };
export type ElementInfo = {
  id: number;
  parent: number;
  nth: number;
  tag: string;
  role: string;
  classes: string[];
  ident: string;
  z: number;
  box: Rect;
  rects: Rect[];
  hint: string;
  source: string;
};
export type Layout = {
  version: 1;
  width: number;
  height: number;
  viewport: number[];
  scroll: number[];
  origin: number[];
  dpr: number;
  truncated: boolean;
  nodes: ElementInfo[];
};
export type Binding = {
  node: number;
  path: string;
  name: string;
  hash: string;
  area?: Rect;
};
export type Structure = { layout?: Layout; bindings: Binding[] };
export type Feature = {
  tag: string;
  ident: string;
  classes: string[];
  role: string;
  ancestors: string[];
  hint: string;
  source: string;
  line: number;
  offset: number;
};
export type Candidate = {
  path: string;
  name: string;
  line: number;
  last: number;
  reasons: string[];
  confidence: "EXACT" | "HIGH" | "MEDIUM" | "LOW" | "MANUAL";
};
