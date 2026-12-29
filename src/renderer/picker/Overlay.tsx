import {
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type CSSProperties,
} from "react";
import { preview, spatial, pointer, project } from "../../picker/geometry";
import type { Rect, ElementInfo as Node, Layout } from "../../picker/model";
import type { T } from "../ui";

export function area(box: Rect, id: number): Node {
  return {
    box,
    rects: [box],
    id,
    tag: "",
    parent: 0,
    nth: 0,
    role: "",
    ident: "",
    classes: [],
    hint: "",
    source: "",
    z: 0,
  };
}
export const size = (b: Rect) =>
  Math.round(b.width) + " × " + Math.round(b.height);
export const label = (n: Node) =>
  n.tag +
  (n.ident ? "#" + n.ident : n.classes.length ? "." + n.classes[0] : "");
export function Overlay({
  view,
  image,
  layout,
  selected,
  select,
  t,
  hover,
  highlight,
  title,
  regions,
}: {
  layout: Layout;
  view: { zoom: number; x: number; y: number };
  image: { width: number; height: number };
  selected: Node[];
  select: (n: Node, multi?: boolean) => void;
  t: T;
  hover?: Node;
  highlight: (v?: Node) => void;
  title: string;
  regions: Node[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [viewport, set] = useState<Rect>({ width: 0, height: 0, x: 0, y: 0 });
  const screen = preview(image, viewport, view);
  const hit = useMemo(() => spatial(layout), [layout]);
  const active = selected.at(-1);
  const [drag, draw] = useState<Rect>();
  const start = useRef<{ x: number; y: number } | null>(null);
  const stack = useRef<Node[]>([]);
  const manual = !layout.nodes.length;
  useLayoutEffect(() => {
    const target = ref.current!;
    target.focus({ preventScroll: true });
    const observer = new ResizeObserver(([e]) =>
      set({
        x: 0,
        y: 0,
        width: e.contentRect.width,
        height: e.contentRect.height,
      }),
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [layout]);
  const pos = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return pointer(
      ((e.clientX - r.left) * viewport.width) / r.width,
      ((e.clientY - r.top) * viewport.height) / r.height,
      screen,
      layout,
    );
  };
  const cycle = (dir: number) => {
    const options = stack.current.length ? stack.current : layout.nodes;
    if (!options.length) return;
    const i = options.findIndex((n) => n.id === (hover || active)?.id);
    const n =
      options[(Math.max(-1, i) + options.length + dir) % options.length];
    highlight(n);
    select(n);
  };
  const show = (r: Rect): CSSProperties => {
    const b = project(r, layout, screen);
    return { left: b.x, top: b.y, width: b.width, height: b.height };
  };
  const anchor = hover && project(hover.rects[0], layout, screen);
  return (
    <div
      ref={ref}
      className="pickLayer"
      tabIndex={0}
      role="application"
      aria-label={t("Выбор элемента", "Element selection")}
      onKeyDown={(e) => {
        if (
          ![
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "Enter",
            " ",
          ].includes(e.key)
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        const n = active || hover;
        const next =
          e.key === "ArrowUp"
            ? layout.nodes[(n?.parent || 0) - 1]
            : e.key === "ArrowDown"
              ? layout.nodes.find((x) => x.parent === (n?.id || 0))
              : undefined;
        if (next) {
          highlight(next);
          select(next);
        } else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
          cycle(e.key === "ArrowLeft" ? -1 : 1);
        else if (hover && (e.key === "Enter" || e.key === " "))
          select(hover, e.ctrlKey);
      }}
      onPointerLeave={() => highlight()}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.altKey) return;
        e.stopPropagation();
        const { x, y } = pos(e);
        if (manual) {
          if (x >= 0 && y >= 0 && x <= layout.width && y <= layout.height) {
            start.current = { x, y };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          return;
        }
        const list = hit(x, y);
        stack.current = list;
        if (list.length)
          select(
            e.shiftKey
              ? list[
                  (list.findIndex((n) => n.id === active?.id) + 1) % list.length
                ]
              : list[0],
            e.ctrlKey,
          );
      }}
      onPointerMove={(e) => {
        if (e.buttons && !start.current) return;
        const p = pos(e),
          s = start.current;
        if (s) {
          const x = Math.min(layout.width, Math.max(0, p.x)),
            y = Math.min(layout.height, Math.max(0, p.y));
          draw({
            x: Math.min(x, s.x),
            y: Math.min(y, s.y),
            width: Math.abs(x - s.x),
            height: Math.abs(y - s.y),
          });
        } else {
          const list = hit(p.x, p.y);
          stack.current = list;
          highlight(list[0]);
        }
      }}
      onPointerUp={(e) => {
        if (start.current && drag && drag.width > 2 && drag.height > 2)
          select(
            area(
              drag,
              Math.min(
                0,
                ...regions.map((n) => n.id),
                ...selected.map((n) => n.id),
              ) - 1,
            ),
            e.ctrlKey,
          );
        start.current = null;
        draw(undefined);
      }}
      onPointerCancel={() => {
        start.current = null;
        draw(undefined);
      }}
    >
      {regions
        .filter((n) => !selected.some((v) => v.id === n.id))
        .map((n) => (
          <button
            key={n.id}
            style={show(n.box)}
            className="pickRegion"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => select(n)}
          >
            {t("Область", "Region")} {-n.id}
          </button>
        ))}
      {selected.flatMap((n) =>
        n.rects.map((r, i) => (
          <div
            className="pickBox locked"
            key={n.id + "-" + i}
            style={show(r)}
          />
        )),
      )}
      {drag && <div className="pickBox" style={show(drag)} />}
      {hover?.rects.map((r, i) => (
        <div key={i} className="pickBox" style={show(r)} />
      ))}
      {hover && anchor && (
        <div
          className="pickTip"
          style={{
            left: Math.max(2, Math.min(anchor.x, viewport.width - 235)),
            top: Math.max(
              3,
              Math.min(
                viewport.height - 32,
                anchor.y > 35 ? anchor.y - 32 : anchor.y + 5,
              ),
            ),
          }}
        >
          <b>{title || label(hover)}</b>
          <span>{size(hover.box)}</span>
        </div>
      )}
    </div>
  );
}
