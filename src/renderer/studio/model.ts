import type { Frame } from "../../visual.ts";
import type { Output } from "../../movie.ts";
export type Clip = Frame & {
  project: number;
  name: string;
  date: number;
  day: number;
  changes: number;
  branch: string;
  version?: string;
  length: number;
  lines?: string;
  files?: string;
};
export const templates = [
  "Minimal",
  "Cinematic",
  "Developer",
  "Social",
  "GitHub",
  "Before / After",
  "Rewind Signature",
];
export const layerNames = [
  "Project",
  "Date",
  "Day",
  "Version",
  "Branch",
  "Changes",
  "Files",
  "Lines",
  "Text",
  "Logo",
  "Rewind",
  "Progress",
];
export const transitions = [
  "Cut",
  "Crossfade",
  "Fade to Black",
  "Slide",
  "Smooth Zoom",
];
export const modes = ["Timelapse", "Slider", "Overlay", "Switch", "Split"];
export function preset(i: number) {
  const dark = i !== 0 && i !== 4;
  return {
    template: templates[i],
    mode: i === 5 ? 1 : 0,
    before: "Before",
    after: "After",
    transition: [1, 4, 0, 3, 0, 1, 1][i],
    fade: 0.32,
    power: 75,
    ease: 80,
    bg: [0, 1, 0, 1, 0, 0, 1][i],
    color: dark ? "#121324" : "#e7ebf3",
    end: i === 3 ? "#b84683" : i === 6 ? "#6639c2" : "#343a51",
    image: "",
    logo: "",
    radius: i === 4 ? 0 : 12,
    shadow: i === 4 ? 0 : 32,
    pad: i === 4 ? 0 : 9,
    scale: 100,
    x: 50,
    y: 50,
    chrome: [0, 0, 1, 0, 0, 0, 2][i],
    text: "",
    layers: layerNames.map((name, j) => ({
      name,
      on: [[], [0], [0, 1, 4, 5, 6, 7, 11], [0, 2, 11], [], [], [0, 3, 10, 11]][
        i
      ].includes(j),
      x: [5, 5, 75, 74, 45, 38, 57, 76, 5, 5, 76, 5][j],
      y: [5, 95, 5, 5, 5, 95, 95, 95, 10, 8, 95, 98][j],
      size: j === 0 ? 3.2 : j === 9 ? 7 : 2.1,
      font: i === 2 ? "Consolas" : "Segoe UI",
      color: dark ? "#ffffff" : "#171832",
      opacity: 100,
    })),
    width: i === 3 ? 720 : i === 4 ? 768 : 1280,
    height: i === 3 ? 1280 : i === 4 ? 432 : 720,
    format: i === 4 ? "gif" : "mp4",
    quality: 21,
    fps: 24,
    gpu: false,
    loop: true,
  };
}
export type Style = ReturnType<typeof preset>;
export type Film = { clips: Clip[]; style: Style };
export const duration = (clips: Clip[]) =>
  clips.reduce((n, c) => n + c.length, 0);
export function output(f: Film): Output {
  const { format, width, height, quality, fps, gpu } = f.style;
  return {
    format,
    width,
    height,
    quality,
    fps,
    gpu,
    count: Math.max(1, Math.round(duration(f.clips) * fps)),
  };
}
export function locate(clips: Clip[], time: number) {
  let index = 0,
    start = 0;
  while (index + 1 < clips.length && time >= start + clips[index].length - 1e-8)
    start += clips[index++].length;
  return { index, start };
}
export function draftsDB() {
  return new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open("ark-studio", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("films");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
export async function persist(key: string, value?: Film) {
  const db = await draftsDB();
  try {
    return await new Promise<Film | undefined>((ok, no) => {
      const tx = db.transaction("films", value ? "readwrite" : "readonly"),
        s = tx.objectStore("films"),
        r = value ? s.put(value, key) : s.get(key);
      tx.oncomplete = () => {
        const draft = (value || r.result) as Film | undefined;
        if (draft?.style.template === "ARK Signature")
          draft.style.template = templates[6];
        ok(draft);
      };
      tx.onabort = () => no(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function names() {
  const db = await draftsDB();
  const r = db.transaction("films").objectStore("films").getAllKeys();
  db.close();
  return new Promise<string[]>((ok, no) => {
    r.onsuccess = () => ok(r.result.map(String));
    r.onerror = () => no(r.error);
  });
}
