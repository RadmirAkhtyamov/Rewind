import { fetchPng } from "../visual/Images";
import type { Film } from "./model";
export class Renderer {
  worker = new Worker(new URL("./render.worker.ts", import.meta.url), {
    type: "module",
  });
  reject?: (e: unknown) => void;
  draw(time: number, film?: Film, raw = false) {
    return new Promise<{ image: ImageBitmap; bytes: ArrayBuffer }>((ok, no) => {
      this.reject = no;
      this.worker.onerror = (e) => no(Error(e.message));
      this.worker.onmessage = ({ data }) => {
        if (data.key)
          fetchPng(data.key)
            .then((blob) => this.worker.postMessage({ blob }))
            .catch(no);
        else if (data.error) no(Error(data.error));
        else ok(data);
      };
      this.worker.postMessage({ time, film, raw });
    });
  }
  close() {
    this.worker.terminate();
    this.reject?.(Error("STOP"));
  }
}
const stats = new Map<number, { files: string; lines: string }>();
export async function enrich(f: Film, stop: () => boolean) {
  if (f.style.layers[6].on || f.style.layers[7].on)
    for (const clip of f.clips) {
      if (stop()) return;
      if (!stats.has(clip.shot))
        stats.set(
          clip.shot,
          await window.ark.run({ op: "metrics", shot: clip.shot }),
        );
      Object.assign(clip, stats.get(clip.shot));
    }
}
export async function simplify(
  f: Film,
  threshold: number,
  stop: () => boolean,
) {
  const seen = new Set<string>(),
    result = [];
  let previous: Uint8ClampedArray | undefined;
  const c = new OffscreenCanvas(128, 72).getContext("2d", {
    willReadFrequently: true,
  })!;
  for (const clip of f.clips) {
    if (stop()) throw Error("STOP");
    if (seen.has(clip.hash)) continue;
    seen.add(clip.hash);
    if (threshold) {
      const img = await createImageBitmap(await fetchPng(clip.hash, true));
      c.clearRect(0, 0, 128, 72);
      c.drawImage(img, 0, 0, 128, 72);
      img.close();
      const data = c.getImageData(0, 0, 128, 72).data;
      let diff = 0;
      if (previous) {
        for (let i = 0; i < data.length; i += 4)
          if (
            Math.max(
              ...[0, 1, 2].map((n) => Math.abs(data[i + n] - previous![i + n])),
            ) > 12
          )
            diff++;
        if (diff * 100 < 128 * 72 * threshold) continue;
      }
      previous = data;
    }
    result.push(clip);
  }
  return result;
}
