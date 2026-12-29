import type { Film } from "./model";
import { paint } from "./paint";
const bitmaps = new Map<string, ImageBitmap>();
let receive: (b: Blob) => void, film: Film, canvas: OffscreenCanvas;
const send = (data: unknown, t: Transferable[] = []) =>
  self.postMessage(data, { transfer: t });
async function get(key: string) {
  let img = bitmaps.get(key);
  if (!img) {
    const b = key.startsWith("data:")
      ? new Blob([
          Uint8Array.from(atob(key.split(",")[1]), (c) => c.charCodeAt(0)),
        ])
      : await new Promise<Blob>((ok) => {
          receive = ok;
          send({ key });
        });
    img = await createImageBitmap(b);
  }
  bitmaps.delete(key);
  bitmaps.set(key, img);
  if (bitmaps.size > 4) {
    const first = bitmaps.keys().next().value!;
    bitmaps.get(first)?.close();
    bitmaps.delete(first);
  }
  return img;
}
self.onmessage = async ({ data }) => {
  if (data.blob) return receive(data.blob);
  try {
    if (data.film) film = data.film;
    const { width: w, height: h } = film.style;
    if (!canvas || canvas.width !== w || canvas.height !== h)
      canvas = new OffscreenCanvas(w, h);
    const c = canvas.getContext("2d", {
      alpha: false,
      willReadFrequently: !!data.raw,
    })!;
    await paint(c, film, data.time, get);
    if (data.raw) {
      const bytes = c.getImageData(0, 0, w, h).data.buffer;
      send({ bytes }, [bytes]);
    } else {
      const image = canvas.transferToImageBitmap();
      send({ image }, [image]);
    }
  } catch (e) {
    send({ error: String(e) });
  }
};
