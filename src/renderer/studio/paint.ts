import { duration, locate, type Film } from "./model";
import { rewindMarkPath } from "../../rewindMark";
type C = OffscreenCanvasRenderingContext2D;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
export async function paint(
  c: C,
  f: Film,
  time: number,
  get: (hash: string) => Promise<ImageBitmap>,
) {
  const { clips, style: s } = f,
    { width: w, height: h } = c.canvas,
    u = Math.min(w, h) / 100,
    total = duration(clips),
    p = clamp(time / Math.max(0.001, total - 1 / s.fps));
  const { index, start } = locate(clips, time),
    a = clips[s.mode ? 0 : index],
    b = clips[s.mode ? clips.length - 1 : index + 1];
  const power = s.power / 100,
    d = Math.min(a.length, s.fade);
  let t = s.mode
    ? p
    : !b || !s.transition || !d
      ? 0
      : clamp((time - start - a.length + d) / d);
  t += (s.ease / 100) * (t * t * (3 - 2 * t) - t);
  const img = await get(a.hash),
    next = b && (s.mode || t) ? await get(b.hash) : undefined;
  c.fillStyle = s.color;
  c.fillRect(0, 0, w, h);
  if (s.bg === 1) {
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, s.color);
    g.addColorStop(1, s.end);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  if (s.bg === 3 || (s.bg === 2 && s.image)) {
    const bg = s.bg === 3 ? (t > 0.5 && next) || img : await get(s.image);
    c.save();
    if (s.bg === 3) c.filter = "blur(" + 3 * u + "px) brightness(50%)";
    const z = Math.max(w / bg.width, h / bg.height) * (s.bg === 3 ? 1.2 : 1);
    c.drawImage(
      bg,
      (w - bg.width * z) / 2,
      (h - bg.height * z) / 2,
      bg.width * z,
      bg.height * z,
    );
    c.restore();
  }
  function draw(pic: ImageBitmap, x = 0, zoom = 1, opacity = 1, side = -1) {
    c.save();
    const area = s.mode ? h - 8 * u : h;
    c.globalAlpha = clamp(opacity);
    const width = side < 0 ? w : w / 2,
      bar = s.chrome ? 4 * u : 0,
      k =
        ((Math.min(width / pic.width, (area - bar) / pic.height) *
          (1 - s.pad / 50) *
          s.scale) /
          100) *
        zoom,
      W = pic.width * k,
      H = pic.height * k;
    c.translate(
      ((width - W) * s.x) / 100 + x + Math.max(0, side) * width,
      ((area - H - bar) * s.y) / 100,
    );
    c.beginPath();
    c.roundRect(0, 0, W, H + bar, (s.radius * u) / 10);
    c.shadowBlur = (s.shadow * u) / 8;
    c.shadowOffsetY = (s.shadow * u) / 22;
    c.shadowColor = "#0009";
    c.fillStyle = "#262733";
    c.fill();
    c.shadowColor = "transparent";
    c.clip();
    if (s.chrome) {
      if (s.chrome === 3) {
        c.fillStyle = "white";
        c.font = 2 * u + "px Segoe UI";
        c.fillText("—     □     ×", W - 14 * u, 2.7 * u);
      } else
        for (let i = 0; i < 3; i++) {
          c.fillStyle = ["#ff655e", "#febd41", "#28c941"][i];
          c.beginPath();
          c.arc((2 + i * 2) * u, 2 * u, 0.62 * u, 0, 7);
          c.fill();
        }
      if (s.chrome === 1) {
        c.fillStyle = "#424451";
        c.fillRect(W * 0.18, u, W * 0.64, 2 * u);
      }
    }
    c.drawImage(pic, 0, bar, W, H);
    c.restore();
  }
  if (!next) draw(img);
  else if (s.mode === 1) {
    c.save();
    c.beginPath();
    c.rect(0, 0, (1 - t) * w, h);
    c.clip();
    draw(img);
    c.restore();
    c.save();
    c.beginPath();
    c.rect((1 - t) * w, 0, t * w, h);
    c.clip();
    draw(next);
    c.restore();
    c.fillStyle = "white";
    c.fillRect((1 - t) * w - u * 0.2, 0, u * 0.4, h);
  } else if (s.mode === 3) draw(t < 0.5 ? img : next);
  else if (s.mode === 4) {
    draw(img, 0, 1, 1, 0);
    draw(next, 0, 1, 1, 1);
  } else if (!s.mode && s.transition === 2) {
    draw(t < 0.5 ? img : next);
    c.fillStyle =
      "rgba(0,0,0," + (1 - Math.abs(2 * t - 1)) ** (2 - power * 1.6) + ")";
    c.fillRect(0, 0, w, h);
  } else if (!s.mode && s.transition === 3) {
    draw(img, -w * t, 1, 1 - t * (1 - power));
    draw(next, w * (1 - t) * power, 1, power + t * (1 - power));
  } else {
    const zoom = !s.mode && s.transition === 4 ? 0.18 * power : 0;
    draw(img, 0, 1 + t * zoom);
    draw(next, 0, 1 + (1 - t) * zoom, t ** (s.mode ? 1 : 1.75 - power));
  }
  const v = next && t >= 0.5 ? b : a;
  const values = [
    v.name,
    new Date(v.date).toLocaleString(),
    "Day " + v.day,
    v.version || "#" + v.shot,
    v.branch,
    "Δ " + v.changes,
    v.files && v.files + " files",
    v.lines,
    s.text,
    "",
    "Rewind",
    "",
  ];
  c.textBaseline = "middle";
  for (const [i, l] of s.layers.entries()) {
    if (!l.on) continue;
    c.save();
    c.globalAlpha = l.opacity / 100;
    c.fillStyle = l.color;
    c.font = "600 " + l.size * u + "px " + l.font;
    const x = (w * l.x) / 100,
      y = ((s.mode ? h - 8 * u : h) * l.y) / 100;
    if (i === 11) c.fillRect(x, y, w * 0.9 * p, u * 0.45);
    else if (i === 9 && s.logo) {
      const logo = await get(s.logo);
      c.drawImage(
        logo,
        x,
        y,
        (l.size * u * logo.width) / logo.height,
        l.size * u,
      );
    } else if (i === 10) {
      c.save();
      const z = (l.size * u) / 24;
      c.translate(x, y - 16 * z);
      c.scale(z, z);
      c.fill(new Path2D(rewindMarkPath));
      c.restore();
      c.fillText(values[i]!, x + 40 * z, y);
    } else if (values[i]) c.fillText(values[i]!, x, y, Math.max(1, w - x - u));
    c.restore();
  }
  if (s.mode) {
    c.font = "bold " + u * 2.7 + "px Segoe UI";
    c.fillStyle = "#000b";
    c.fillRect(0, h - 8 * u, w, 8 * u);
    c.fillStyle = "white";
    c.fillText(s.before, 4 * u, h - 4 * u, w * 0.4);
    c.textAlign = "right";
    c.fillText(s.after, w - 4 * u, h - 4 * u, w * 0.4);
    c.textAlign = "left";
  }
}
