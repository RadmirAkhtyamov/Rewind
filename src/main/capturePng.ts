import { nativeImage, type WebContents } from "electron";

type Surface = {
  width: number;
  height: number;
  scale: number;
  full: boolean;
};
export const stableCss =
  "*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important}";

export async function emulate(
  web: WebContents,
  { width, height, scale }: Surface,
  mobile: boolean,
) {
  web.debugger.attach("1.3");
  await web.debugger.sendCommand("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: scale,
    mobile,
  });
  await web.debugger.sendCommand("Emulation.setScrollbarsHidden", {
    hidden: true,
  });
  await web.debugger.sendCommand("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
}

export async function capturePng<T>(
  web: WebContents,
  { width, height, scale, full }: Surface,
  inspect?: (w: number, h: number, x: number, y: number) => Promise<T>,
) {
  const metrics = await web.debugger.sendCommand("Page.getLayoutMetrics");
  const bounds = full ? metrics.cssContentSize : metrics.cssLayoutViewport;
  const w = Math.ceil(full ? Math.max(width, bounds.width) : width);
  const h = Math.ceil(full ? Math.max(height, bounds.height) : height);
  if (w * h * scale * scale > 16000000 || Math.max(w, h) * scale > 16000)
    throw Error("DIMENSIONS");
  const x = full ? 0 : bounds.pageX || 0;
  const y = full ? 0 : bounds.pageY || 0;
  const before = await inspect?.(w, h, x, y);
  const captured = Date.now();
  const { data } = await web.debugger.sendCommand("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: true,
    clip: { x, y, width: w, height: h, scale: 1 },
  });
  const structure =
    before && before === (await inspect?.(w, h, x, y)) ? before : undefined;
  const png = Buffer.from(data, "base64");
  const image = nativeImage.createFromBuffer(png);
  const size = image.getSize();
  if (!size.width || !size.height) throw Error("PAGE");
  return { png, image, captured, structure, size };
}
