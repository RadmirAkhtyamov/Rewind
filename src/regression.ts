import { dimensions, type Config, type Device } from "./visual";

export type CaptureProfile = {
  device: Device;
  width: number;
  height: number;
  scale: number;
  full: boolean;
};
export function captureProfile(config: Config, device: Device): CaptureProfile {
  const [width, height] = dimensions(config, device);
  return { device, width, height, scale: config.scale, full: config.full };
}
export function sameProfile(a: CaptureProfile, b: CaptureProfile) {
  return (
    a.device === b.device &&
    a.width === b.width &&
    a.height === b.height &&
    a.scale === b.scale &&
    a.full === b.full
  );
}
export const channelTolerance = 8;
export const differenceThreshold = 0.1;
export const stepTimeout = 5000;
export const maxSteps = 80;
export const maxImages = 12;

export type Target = { attribute: "id" | "data-testid"; value: string };
export type Step =
  | { kind: "open" | "arrive"; route: string }
  | { kind: "click" | "visible"; route: string; target: Target }
  | { kind: "capture"; route: string; baseline: string };
export type Scenario = {
  version: 1;
  id: number;
  project: number;
  name: string;
  origin: string;
  start: string;
  profile: CaptureProfile;
  steps: Step[];
};
export type Outcome =
  "passed" | "functional" | "visual" | "unavailable" | "stopped" | "skipped";
export type Reason =
  | "missing"
  | "ambiguous"
  | "hidden"
  | "covered"
  | "route"
  | "offline"
  | "origin"
  | "originChanged"
  | "timeout"
  | "baseline"
  | "profile"
  | "capture"
  | "limit"
  | "target"
  | "session"
  | "storage";
export class RegressionError extends Error {
  constructor(readonly reason: Reason) {
    super(reason);
  }
}
export type Check = {
  outcome: Outcome;
  duration: number;
  reason?: Reason;
  comparison?: {
    baseline: string;
    current: string;
    percent?: number;
    threshold: number;
    tolerance: number;
  };
};
export type Report = {
  version: 1;
  id: number;
  scenario: Scenario;
  profile: CaptureProfile;
  started: number;
  duration: number;
  outcome: Outcome;
  checks: Check[];
};
export type ReportEntry = Pick<Report, "id" | "started" | "outcome">;
export type RegressionState = {
  mode: "idle" | "recording" | "review" | "running";
  steps?: Step[];
  index?: number;
  pending?: "visible" | "capture" | "open";
  reason?: Reason;
  report?: number;
};
export type RegressionAction =
  | { op: "list" | "state" | "focus" | "stop" | "discard"; project: number }
  | {
      op: "start";
      project: number;
      route: string;
      device: Device;
      lang: "ru" | "en";
    }
  | { op: "open"; project: number; route: string }
  | { op: "visible" | "capture"; project: number }
  | { op: "save"; project: number; name: string }
  | { op: "run"; project: number; scenario: number; lang: "ru" | "en" }
  | { op: "reports"; project: number; scenario: number }
  | { op: "report" | "export"; project: number; report: number }
  | { op: "baseline"; project: number; report: number; index: number }
  | { op: "image"; project: number; report: number; hash: string };
export type RegressionResult<A extends RegressionAction> = A extends {
  op: "list";
}
  ? Scenario[]
  : A extends { op: "state" }
    ? RegressionState
    : A extends { op: "save" }
      ? Scenario
      : A extends { op: "reports" }
        ? ReportEntry[]
        : A extends { op: "report" }
          ? Report
          : A extends { op: "image" }
            ? Uint8Array | undefined
            : A extends { op: "export" }
              ? boolean
              : void;

// Only literal path segments. In particular, query strings, hashes and
// percent-encoded form input cannot become recorded route metadata.
export function routePath(value: string) {
  if (
    typeof value !== "string" ||
    value.length > 512 ||
    !/^\/(?:[a-zA-Z0-9._~-]+\/)*[a-zA-Z0-9._~-]*$/.test(value) ||
    value.split("/").some((part) => part === "." || part === "..")
  )
    throw new RegressionError("route");
  return value;
}
