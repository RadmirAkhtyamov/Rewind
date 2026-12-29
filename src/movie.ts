export type Output = {
  format: string;
  width: number;
  height: number;
  fps: number;
  quality: number;
  count: number;
  gpu: boolean;
};
export type MovieCommand =
  | { op: "available" | "finish" | "cancel" | "open" | "folder" }
  | { op: "start"; output: Output }
  | { op: "frame"; data: Uint8Array };
export function estimate(o: Output) {
  return Math.ceil(
    o.width *
      o.height *
      o.count *
      (o.format === "gif" ? 0.35 : (35 - o.quality) * 0.0015),
  );
}
export function validate(o: Output) {
  if (
    !["mp4", "webm", "gif"].includes(o.format) ||
    ![24, 30, 60].includes(o.fps) ||
    ![o.width, o.height, o.count, o.quality].every(Number.isInteger) ||
    o.width % 2 ||
    o.height % 2 ||
    Math.min(o.width, o.height) < 64 ||
    Math.max(o.width, o.height) > 4096 ||
    o.width * o.height > 8847360 ||
    o.count < 1 ||
    o.count > 216000 ||
    o.quality < 14 ||
    o.quality > 32
  )
    throw Error("FORMAT");
}
