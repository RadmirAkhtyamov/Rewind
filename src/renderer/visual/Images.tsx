import { useEffect, useRef, useState } from "react";
import type { Frame } from "../../visual";
const cache = new Map<string, Blob>();
const pending = new Map<string, Promise<Blob>>();
let used = 0;
export function fetchPng(hash: string, thumb = false) {
  const key = hash + (thumb ? "t" : "");
  const existing = cache.get(key);
  if (existing) {
    cache.delete(key);
    cache.set(key, existing);
    return Promise.resolve(existing);
  }
  const request = pending.get(key);
  if (request) return request;
  const result = window.ark
    .run({ op: "frame", hash, thumb })
    .then((bytes) => {
      const blob = new Blob([new Uint8Array(bytes)], { type: "image/png" });
      cache.set(key, blob);
      used += blob.size;
      while (used > 64 * 1024 ** 2 || cache.size > 128) {
        const oldest = cache.keys().next().value!;
        used -= cache.get(oldest)!.size;
        cache.delete(oldest);
      }
      return blob;
    })
    .finally(() => pending.delete(key));
  pending.set(key, result);
  return result;
}
export function purge() {
  cache.clear();
  used = 0;
}
export function useImage(frame?: Frame, thumb = false) {
  const [url, set] = useState<{ key: string; url: string }>();
  const key = frame?.hash;
  useEffect(() => {
    if (!key) {
      set(undefined);
      return;
    }
    let valid = true,
      src = "";
    fetchPng(key, thumb)
      .then((blob) => {
        if (valid) {
          src = URL.createObjectURL(blob);
          set({ key, url: src });
        }
      })
      .catch(() => {
        if (valid) set({ key, url: "error" });
      });
    return () => {
      valid = false;
      if (src) setTimeout(() => URL.revokeObjectURL(src), 500);
    };
  }, [key, thumb]);
  return url && url.key === key ? url.url : undefined;
}
export function Thumbnail({
  frame,
  eager = false,
}: {
  frame: Frame;
  eager?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, show] = useState(eager);
  const url = useImage(visible ? frame : undefined, true);
  useEffect(() => {
    if (eager) return;
    const io = new IntersectionObserver(([item]) => show(item.isIntersecting), {
      rootMargin: "240px",
    });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  return (
    <span className="thumb" ref={ref}>
      {url && url !== "error" ? (
        <img src={url} draggable={false} alt={frame.route} />
      ) : url === "error" ? (
        "!"
      ) : null}
    </span>
  );
}
export async function save(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return window.ark.savePng(bytes);
}
