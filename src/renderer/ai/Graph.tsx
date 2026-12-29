import { useState, useRef, useLayoutEffect, useMemo } from "react";
import {
  ZoomIn,
  ZoomOut,
  Scan,
  Network,
  Plus,
  History,
  CodeXml,
  Boxes,
  FileCode,
  Palette,
  Settings2,
  Package,
  Braces,
  Image,
} from "lucide-react";
import type { Unit } from "../../ai/model";
import { related } from "../../ai/relations";
import type { T } from "../ui";
const icons = {
  component: Boxes,
  style: Palette,
  type: Braces,
  config: Settings2,
  external: Package,
  module: FileCode,
  asset: Image,
};
type Point = { x: number; y: number };
export function Graph({
  map,
  path,
  t,
  go,
  add,
  symbol,
}: {
  map: Map<string, Unit>;
  path: string;
  t: T;
  go: (s: string, n: number) => void;
  add: (x: string) => void;
  symbol: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [depth, level] = useState(1),
    [hidden, filter] = useState<string[]>([]),
    [focus, select] = useState(path),
    [query, search] = useState("");
  const [positions, move] = useState<Record<string, Point>>({}),
    [zoom, scale] = useState(1),
    [origin, pan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ id: string; base: Point; x: number; y: number } | null>(
    null,
  );
  const kind = (s: string) => map.get(s)?.kind || "external";
  const layout = useMemo(() => {
    const columns = new Map<number, string[]>(),
      nodes = new Map<string, Point>(),
      all = new Set<string>();
    const parents = related(map, path, depth, true),
      children = related(map, path, depth, false, symbol);
    for (const n of [
      path,
      ...parents.keys(),
      ...children.keys(),
      ...(map.get(path)?.external || []),
    ]) {
      if (all.has(n)) continue;
      all.add(n);
      if (
        n !== path &&
        (hidden.includes(kind(n)) ||
          !n.toLowerCase().includes(query.toLowerCase()))
      )
        continue;
      const i =
        n === path
          ? 0
          : parents.has(n)
            ? -parents.get(n)!
            : children.get(n) || 1;
      if (!columns.has(i)) columns.set(i, []);
      const list = columns.get(i)!;
      if (list.length < 12) list.push(n);
    }
    for (const [i, names] of columns)
      names.forEach((s, j) =>
        nodes.set(s, { x: i * 224, y: (j - (names.length - 1) / 2) * 82 }),
      );
    return { nodes, all };
  }, [depth, query, hidden, map, path, symbol]);
  const point = (k: string) =>
    Object.hasOwn(positions, k) ? positions[k] : layout.nodes.get(k)!;
  function fit(reset = false) {
    const el = ref.current;
    if (!el) return;
    if (reset) move({});
    const points = Array.from(layout.nodes, ([k, v]) => (reset ? v : point(k)));
    const x = points.map((v) => v.x),
      y = points.map((v) => v.y);
    const z = Math.max(
      0.15,
      Math.min(
        1.2,
        (el.clientWidth - 32) / (Math.max(...x) - Math.min(...x) + 174),
        (el.clientHeight - 32) / (Math.max(...y) - Math.min(...y) + 62),
      ),
    );
    scale(z);
    pan({
      x: el.clientWidth / 2 - (z * (Math.max(...x) + Math.min(...x))) / 2,
      y: el.clientHeight / 2 - (z * (Math.max(...y) + Math.min(...y))) / 2,
    });
  }
  useLayoutEffect(() => {
    const obs = new ResizeObserver(() => fit(true));
    obs.observe(ref.current!);
    return () => obs.disconnect();
  }, [layout]);
  const keys = [...layout.nodes.keys()];
  const adjust = (n: number) => {
    const z = Math.max(0.15, Math.min(3, n)),
      el = ref.current!;
    pan({
      x: el.clientWidth / 2 + ((origin.x - el.clientWidth / 2) * z) / zoom,
      y: el.clientHeight / 2 + ((origin.y - el.clientHeight / 2) * z) / zoom,
    });
    scale(z);
  };
  const titles: Record<string, string> = {
    component: t("Компоненты", "Components"),
    type: t("Типы", "Types"),
    style: t("Стили", "Styles"),
    external: t("Пакеты", "Packages"),
    config: t("Настройки", "Configs"),
    module: t("Модули", "Modules"),
    asset: t("Ресурсы", "Assets"),
  };
  return (
    <div className="network">
      <div className="aiRow wrap">
        <input
          placeholder={t("Поиск связей", "Find links")}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          title={t("Глубина", "Depth")}
          value={depth}
          onChange={(e) => level(+e.target.value)}
        >
          {[1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {t("Уровни", "Depth")} · {n}
            </option>
          ))}
        </select>
        <button
          title={t("Уменьшить", "Zoom out")}
          onClick={() => adjust(zoom / 1.2)}
        >
          <ZoomOut />
        </button>
        <button
          title={t("Увеличить", "Zoom in")}
          onClick={() => adjust(zoom * 1.2)}
        >
          <ZoomIn />
        </button>
        <button title={t("Вписать", "Fit")} onClick={() => fit()}>
          <Scan />
        </button>
        <button
          title={t("Разложить заново", "Reset layout")}
          onClick={() => fit(true)}
        >
          <Network />
        </button>
        <small>
          {keys.length} / {layout.all.size}
        </small>
      </div>
      <div className="aiRow wrap tags">
        {Object.keys(icons)
          .filter((k) => [...layout.all].some((n) => kind(n) === k))
          .map((k) => (
            <button
              key={k}
              className={hidden.includes(k) ? "" : "current"}
              onClick={() =>
                filter(
                  hidden.includes(k)
                    ? hidden.filter((x) => x !== k)
                    : [...hidden, k],
                )
              }
            >
              {titles[k]}
            </button>
          ))}
      </div>
      <div
        ref={ref}
        className="graphCanvas"
        onWheel={(e) => adjust(zoom * (e.deltaY < 0 ? 1.12 : 0.9))}
        onPointerDown={(e) => {
          const id =
            (e.target as HTMLElement).closest<HTMLElement>("[data-node]")
              ?.dataset.node || "";
          drag.current = {
            id,
            x: e.clientX,
            y: e.clientY,
            base: id ? point(id) : origin,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          if (id) select(id);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const s = d.id ? zoom : 1,
            p = {
              x: d.base.x + (e.clientX - d.x) / s,
              y: d.base.y + (e.clientY - d.y) / s,
            };
          if (d.id) move((old) => ({ ...old, [d.id]: p }));
          else pan(p);
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <div
          className="plot"
          style={{
            transform:
              "translate(" +
              origin.x +
              "px," +
              origin.y +
              "px) scale(" +
              zoom +
              ")",
          }}
        >
          <svg width="1" height="1" style={{ overflow: "visible" }}>
            {keys.flatMap((n) =>
              [
                ...new Set([
                  ...(map.get(n)?.edges || []),
                  ...(map.get(n)?.external || []),
                ]),
              ]
                .filter((m) => layout.nodes.has(m))
                .map((m) => {
                  const a = point(n),
                    b = point(m),
                    active = focus === n || focus === m;
                  return (
                    <path
                      key={JSON.stringify([n, m])}
                      d={[
                        "M",
                        a.x,
                        a.y,
                        "C",
                        (a.x + b.x) / 2,
                        a.y,
                        (a.x + b.x) / 2,
                        b.y,
                        b.x,
                        b.y,
                      ].join(" ")}
                      stroke={active ? "var(--accent)" : "var(--strong)"}
                      strokeWidth={active ? 2 : 1.5}
                      fill="none"
                    />
                  );
                }),
            )}
          </svg>
          {keys.map((n) => {
            const Icon = icons[kind(n) as keyof typeof icons],
              u = map.get(n);
            return (
              <button
                key={n}
                title={n}
                data-node={n}
                data-kind={kind(n)}
                className={
                  "graphNode " +
                  (n === path ? "core " : "") +
                  (focus === n ? "chosen" : "")
                }
                style={{ left: point(n).x, top: point(n).y }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && u) go(n, 0);
                }}
                onFocus={() => select(n)}
                onDoubleClick={() => u && go(n, 0)}
              >
                <Icon />
                <span>
                  <b>{u?.symbols[0]?.name || n.split("/").at(-1)}</b>
                  <small>{u ? n : titles.external}</small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="aiRow">
        <strong title={focus}>{focus}</strong>
        {map.has(focus) && (
          <>
            <button title={t("Код", "Code")} onClick={() => go(focus, 0)}>
              <CodeXml />
            </button>
            <button
              title={t("История", "History")}
              onClick={() => go(focus, 1)}
            >
              <History />
            </button>
            <button
              title={t("Добавить в контекст", "Include in context")}
              onClick={() => add(focus)}
            >
              <Plus />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
