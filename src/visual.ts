import type { Binding, Structure } from "./picker/model.ts";
export const profiles = {
  Desktop: [1920, 1080],
  Laptop: [1366, 768],
  Tablet: [768, 1024],
  Mobile: [390, 844],
  Custom: [1280, 800],
} as const;
export type Device = keyof typeof profiles;
export type Config = {
  origin: string;
  routes: string[];
  devices: Device[];
  width: number;
  height: number;
  scale: number;
  full: boolean;
  elements?: boolean;
  auto: boolean;
  delay: number;
  quota: number;
};
export const defaults: Config = {
  origin: "",
  routes: ["/"],
  devices: ["Laptop"],
  width: 1280,
  height: 800,
  scale: 1,
  full: false,
  elements: true,
  auto: false,
  delay: 800,
  quota: 1024,
};
export function dimensions(c: Config, d: Device): readonly [number, number] {
  return d === "Custom" ? [c.width, c.height] : profiles[d];
}
export function local(value: string) {
  const url = new URL(value);
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.protocol !== "http:" ||
    url.username ||
    url.password ||
    url.href !== url.origin + "/"
  )
    throw Error("LOCAL");
  return url.origin;
}
export function validated(c: Config): Config {
  const origin = local(c.origin);
  if (
    !Array.isArray(c.routes) ||
    !c.routes.length ||
    c.routes.length > 10 ||
    c.routes.some(
      (r) =>
        typeof r !== "string" ||
        !r.startsWith("/") ||
        r.startsWith("//") ||
        r.includes("\\") ||
        r.length > 512 ||
        new URL(r, origin).origin !== origin,
    )
  )
    throw Error("ROUTE");
  if (
    !Array.isArray(c.devices) ||
    !c.devices.length ||
    c.devices.some((d) => !Object.hasOwn(profiles, d)) ||
    ![0.5, 1, 1.5, 2].includes(c.scale) ||
    typeof c.auto !== "boolean" ||
    typeof c.full !== "boolean"
  )
    throw Error("CONFIG");
  for (const [n, min, max] of [
    [c.width, 240, 3840],
    [c.height, 240, 3840],
    [c.quota, 1, 65536],
    [c.delay, 0, 30000],
  ])
    if (!Number.isInteger(n) || n < min || n > max) throw Error("CONFIG");
  return {
    ...c,
    elements: c.elements !== false,
    origin,
    routes: [...new Set(c.routes)],
    devices: [...new Set(c.devices)],
  };
}
export type Frame = {
  id: number;
  shot: number;
  route: string;
  device: Device;
  hash: string;
  time: number;
  width: number;
  height: number;
  fav: number;
  full: number;
  scale: number;
  viewport: string;
};
export type Visual = {
  config: Config;
  frames: Frame[];
  status: string;
  used: number;
  physical: number;
  total: number;
};
export type Job = { id: number; shot: number; config: Config };
export type Picture = {
  width: number;
  height: number;
  device: Device;
  route: string;
  structure?: string;
  captured?: number;
  png: Uint8Array;
  thumb: Uint8Array;
};
export type VisualRequest =
  | { op: "elements"; frame: number }
  | { op: "binding"; frame: number; binding: Binding }
  | { op: "visual"; id: number }
  | { op: "configure"; id: number; config: Config }
  | { op: "detect"; id: number }
  | { op: "shoot"; id: number }
  | { op: "frame"; hash: string; thumb: boolean }
  | { op: "favoriteFrame"; id: number }
  | { op: "reviewFrames"; id: number; days: number }
  | { op: "clearFrames"; id: number; ids: number[] };
export type VisualResult<R> = R extends { op: "elements" }
  ? Structure
  : R extends { op: "visual" }
    ? Visual
    : R extends { op: "frame" }
      ? Uint8Array
      : R extends { op: "detect" }
        ? string[]
        : R extends { op: "reviewFrames" }
          ? number[]
          : void;
