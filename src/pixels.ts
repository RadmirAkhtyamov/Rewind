export function difference(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  tolerance: number,
) {
  if (a.length !== b.length || a.length % 4 || !a.length) throw Error("SIZE");
  const out = new Uint8ClampedArray(a.length);
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    const diff = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2]),
      Math.abs(a[i + 3] - b[i + 3]),
    );
    if (diff > tolerance) {
      count++;
      out[i] = 251;
      out[i + 1] = 52;
      out[i + 2] = 112;
    } else {
      const gray = (a[i] + a[i + 1] + a[i + 2]) / 10;
      out[i] = gray + 14;
      out[i + 1] = gray + 16;
      out[i + 2] = gray + 22;
    }
    out[i + 3] = 255;
  }
  return { out, count, percent: (count * 400) / a.length };
}
