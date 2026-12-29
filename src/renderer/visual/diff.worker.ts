import { difference } from "../../pixels";
self.onmessage = async ({ data: { left, right, tolerance } }) => {
  try {
    const a = await createImageBitmap(left),
      b = await createImageBitmap(right);
    if (a.width !== b.width || a.height !== b.height) throw Error("SIZE");
    const canvas = new OffscreenCanvas(a.width, a.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    function read(bitmap: ImageBitmap) {
      ctx.clearRect(0, 0, a.width, a.height);
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, a.width, a.height).data;
    }
    const result = difference(read(a), read(b), tolerance);
    ctx.putImageData(new ImageData(result.out, a.width, a.height), 0, 0);
    a.close();
    b.close();
    self.postMessage({
      image: await canvas.convertToBlob(),
      percent: result.percent,
      count: result.count,
    });
  } catch {
    self.postMessage({ error: true });
  }
};
