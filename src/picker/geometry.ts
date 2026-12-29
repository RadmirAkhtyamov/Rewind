import type { Layout, ElementInfo, Rect } from "./model.ts";
type Size = { width: number; height: number };
export function project(box: Rect, from: Size, to: Rect): Rect {
  const sx = to.width / from.width,
    sy = to.height / from.height;
  return {
    x: to.x + box.x * sx,
    y: to.y + box.y * sy,
    width: box.width * sx,
    height: box.height * sy,
  };
}
export function fit(image: Size, viewport: Rect): Rect {
  const scale = Math.min(
    viewport.width / image.width,
    viewport.height / image.height,
  );
  const width = scale * image.width,
    height = scale * image.height;
  return {
    x: viewport.x + (viewport.width - width) / 2,
    y: viewport.y + (viewport.height - height) / 2,
    width,
    height,
  };
}
export function pointer(clientX: number, clientY: number, r: Rect, size: Size) {
  return {
    x: ((clientX - r.x) * size.width) / r.width,
    y: ((clientY - r.y) * size.height) / r.height,
  };
}
export function chain(layout: Layout, node: ElementInfo) {
  const list = [node];
  while (node.parent && list.length < 130) {
    node = layout.nodes[node.parent - 1];
    list.unshift(node);
  }
  return list;
}
export function selector(layout: Layout, node: ElementInfo) {
  return chain(layout, node)
    .map((n) => n.tag + ":nth-child(" + n.nth + ")")
    .join(" > ");
}
export function spatial(layout: Layout) {
  const grid = new Map<number, ElementInfo[]>(),
    wide: ElementInfo[] = [];
  const key = (x: number, y: number) => y * 1024 + x;
  const cell = (x: number) => Math.floor(x / 64);
  for (const node of layout.nodes) {
    for (const b of node.rects) {
      if ((2 + b.width / 64) * (2 + b.height / 64) > 200) {
        wide.push(node);
        break;
      }
      for (let i = cell(b.x); i <= cell(b.x + b.width); i++)
        for (let j = cell(b.y); j <= cell(b.y + b.height); j++) {
          const k = key(i, j),
            bucket = grid.get(k) || [];
          bucket.push(node);
          grid.set(k, bucket);
        }
    }
  }
  return (x: number, y: number) =>
    Array.from(new Set([...(grid.get(key(cell(x), cell(y))) || []), ...wide]))
      .filter((n) =>
        n.rects.some(
          (r) =>
            x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height,
        ),
      )
      .sort((a, b) => b.z - a.z || b.id - a.id);
}

export function preview(
  image: Size,
  viewport: Rect,
  view: { zoom: number; x: number; y: number },
) {
  const r = fit(image, viewport);
  const width = r.width * view.zoom,
    height = r.height * view.zoom;
  return {
    x: r.x + (r.width - width) / 2 + view.x,
    y: r.y + (r.height - height) / 2 + view.y,
    width,
    height,
  };
}
