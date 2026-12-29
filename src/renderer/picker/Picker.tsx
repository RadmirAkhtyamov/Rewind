import { useEffect, useMemo, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  ArrowDown,
  Undo2,
  ChevronRight,
  MousePointer2,
  X,
} from "lucide-react";
import { type Index } from "../../ai/model";
import type { Frame } from "../../visual";
import { chain } from "../../picker/geometry";
import { matcher } from "../../picker/match";
import type {
  ElementInfo as Node,
  Structure,
  Layout,
} from "../../picker/model";
import type { T } from "../ui";
import { Stage } from "../visual/Stage";
import { ResizablePanel } from "../ark/layout";
import { Overlay, area, label } from "./Overlay";
import { Detail } from "./Detail";

export type Props = {
  project: number;
  b: Frame;
  frames: Map<number, Frame>;
  root: RefObject<HTMLDivElement | null>;
  fail: (e: unknown) => void;
  t: T;
  exit: () => void;
  openFile: (path: string) => void;
  choose: (id: number) => void;
  mark: (ids: number[]) => void;
  track?: { path: string; name: string; tag: string; ident: string };
  follow: (ref?: Props["track"]) => void;
};
export function legacy(b: Frame): Layout {
  return {
    version: 1,
    width: b.width / b.scale,
    height: b.height / b.scale,
    nodes: [],
    dpr: b.scale,
    scroll: [0, 0],
    origin: [0, 0],
    viewport: [],
    truncated: false,
  };
}
export function Picker(props: Props) {
  const { root, project, b, t, exit, fail, track, follow } = props;
  const [structure, load] = useState<Structure>();
  const [index, store] = useState<Index>();
  const [error, warn] = useState("");
  const [selected, set] = useState<Node[]>([]);
  const [history, push] = useState<Node[][]>([]);
  const [hover, highlight] = useState<Node>();
  const [components, mode] = useState(false);
  const [direct, resolve] = useState<{ node: Node; source: string }>();
  const [auto, attempt] = useState(true);
  const node = selected.at(-1);
  const layout = useMemo(() => structure?.layout || legacy(b), [structure, b]);
  const match = useMemo(
    () => (index && structure ? matcher(index, structure) : undefined),
    [index, structure],
  );
  const regions = useMemo(
    () =>
      structure?.bindings
        .filter((v) => v.area)
        .map((v) => area(v.area!, v.node)) || [],
    [structure],
  );
  function select(n?: Node, multi = false) {
    if (track) {
      follow();
      props.mark([]);
    }
    push((h) => [...h.slice(-30), selected]);
    highlight(undefined);
    attempt(false);
    set(
      !n
        ? []
        : !multi
          ? [n]
          : selected.includes(n)
            ? selected.filter((v) => v.id !== n.id)
            : [...selected, n],
    );
  }
  function back() {
    set(history.at(-1) || []);
    push((h) => h.slice(0, -1));
    highlight(undefined);
    attempt(false);
  }
  useEffect(() => {
    let valid = true;
    const ref = { id: project, shot: b.shot };
    window.ark
      .run({ op: "elements", frame: b.id })
      .then((s) => {
        if (valid) load(s);
      })
      .catch((e) => {
        if (valid) {
          load({ bindings: [] });
          fail(e);
        }
      });
    window.ark
      .ai({ op: "index", ref, priority: "", force: false })
      .then((i) => {
        if (valid) store(i);
      })
      .catch((e) => {
        if (valid)
          warn(
            String(e).includes("OFF")
              ? t("Анализ проекта отключён", "Analysis disabled")
              : t("Исходники недоступны", "Source unavailable"),
          );
      });
    return () => {
      valid = false;
    };
  }, []);
  useEffect(() => {
    if (!auto || !track || !match) return;
    attempt(false);
    const candidates = layout.nodes.filter(
      (n) => n.tag === track.tag && (!track.ident || track.ident === n.ident),
    );
    const hits =
      candidates.length > 500
        ? []
        : candidates.filter((n) => {
            const m = match(n)[0];
            return (
              m &&
              m.name === track.name &&
              m.path === track.path &&
              ["HIGH", "EXACT", "MANUAL"].includes(m.confidence)
            );
          });
    if (hits.length === 1) set(hits);
  }, [match, auto]);
  useEffect(() => {
    if (!node || !node.source.match(/\.js:\d+:\d+$/)) return;
    let active = true;
    window.ark
      .ai({
        op: "mapped",
        ref: { id: project, shot: b.shot },
        source: node.source,
      })
      .then((source) => {
        if (active) resolve({ node, source });
      })
      .catch(fail);
    return () => {
      active = false;
    };
  }, [node]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (node) {
        select();
        follow();
      } else exit();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  const extras = useMemo(
    () =>
      Array.from(
        new Set(
          selected.slice(0, -1).flatMap((n) => {
            const m = match?.(n)[0];
            return m && ["HIGH", "EXACT", "MANUAL"].includes(m.confidence)
              ? [m.path]
              : [];
          }),
        ),
      ),
    [selected, match],
  );
  const full = node ? chain(layout, node) : [];
  const confirmed = full.filter((n) =>
    ["EXACT", "MANUAL"].includes(
      match?.(n, n === direct?.node ? direct.source : "")[0]?.confidence || "",
    ),
  );
  const crumbs = components && confirmed.length ? confirmed : full;
  const [tip, hint] = useState<Node>();
  useEffect(() => {
    const timer = setTimeout(() => hint(hover), 65);
    return () => clearTimeout(timer);
  }, [hover]);
  const title = hover && tip === hover && match?.(hover)[0];
  const help = t(
    "Наведите и щёлкните · Ctrl — добавить · Shift — слой · Alt — панорама",
    "Click to select · Ctrl to add · Shift to cycle · Alt to pan",
  );
  useEffect(() => {
    document.querySelector(".pickPanel")?.scrollTo(0, 0);
    document
      .querySelector(".pickCrumbs .current:last-child")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [node?.id]);
  const manual = !layout.nodes.length;
  const text = t(
    "Для этого снимка отсутствуют данные элементов. Можно выбрать область вручную или создать новый снимок.",
    "No element data for this frame. Drag a region or take a new capture.",
  );
  return (
    <>
      <div className="pickWork">
        <Stage
          {...{ b, t, fail }}
          overlay={(view) =>
            structure && (
              <Overlay
                view={view}
                image={b}
                {...{ layout, selected, select, t, hover, highlight, regions }}
                title={
                  title &&
                  ["HIGH", "EXACT", "MANUAL"].includes(title.confidence)
                    ? title.name
                    : ""
                }
              />
            )
          }
        />
        <div className="pickCrumbs">
          <button
            disabled={!history.length}
            onClick={back}
            title={t("Вернуться", "Back")}
          >
            <Undo2 />
          </button>
          {node && (
            <>
              <button
                title={t("Родитель", "Parent")}
                disabled={!node.parent}
                onClick={() => select(layout.nodes[node.parent - 1])}
              >
                <ArrowUp />
              </button>
              <button
                title={t("Потомок", "Child")}
                disabled={!layout.nodes.some((n) => n.parent === node.id)}
                onClick={() =>
                  select(layout.nodes.find((n) => n.parent === node.id))
                }
              >
                <ArrowDown />
              </button>
              {confirmed.length > 0 && (
                <button className="current" onClick={() => mode(!components)}>
                  {components ? t("Связи", "Links") : "DOM"}
                </button>
              )}
              {crumbs.map((n) => (
                <button
                  key={n.id}
                  className={n === node ? "current" : ""}
                  onPointerEnter={() => highlight(n)}
                  onPointerLeave={() => highlight(undefined)}
                  onClick={() => select(n)}
                >
                  <ChevronRight />
                  {components && confirmed.length
                    ? match?.(n, n === direct?.node ? direct.source : "")[0]
                        ?.name || n.tag
                    : label(n) || t("Область", "Region")}
                </button>
              ))}
            </>
          )}
          {!node && (
            <span>
              {manual
                ? t("Выделите прямоугольник мышью", "Drag a region")
                : help}
            </span>
          )}
        </div>
      </div>
      {root.current &&
        createPortal(
          <ResizablePanel
            name="right"
            className="pickDock"
            label={t("Элемент", "Element")}
            min={276}
            max={530}
            reverse
          >
            <div className="pickPanel">
              <div className="pickHead">
                <MousePointer2 />
                <b>{t("Выбор элемента", "Select element")}</b>
                <button title="Esc" onClick={exit}>
                  <X />
                </button>
              </div>
              {layout.truncated && (
                <p>{t("Показана часть структуры", "Partial structure")}</p>
              )}
              {error && <p>{error}</p>}
              {selected.length > 1 && (
                <div className="pickList">
                  {selected.map((n) => (
                    <button
                      key={n.id}
                      className={n === node ? "current" : ""}
                      onClick={() =>
                        set([...selected.filter((x) => x !== n), n])
                      }
                    >
                      {label(n) || -n.id}
                    </button>
                  ))}
                </div>
              )}
              {!structure ? (
                "…"
              ) : node ? (
                <Detail
                  key={node.id}
                  {...{
                    ...props,
                    node,
                    structure,
                    layout,
                    index,
                    load,
                    extras,
                  }}
                  candidates={
                    match?.(node, node === direct?.node ? direct.source : "") ||
                    []
                  }
                />
              ) : (
                <div className="pickGuide">
                  <MousePointer2 />
                  <h3>
                    {manual
                      ? t("Ручной выбор", "Manual selection")
                      : t("Выберите элемент", "Select an element")}
                  </h3>
                  <p>
                    {manual
                      ? text
                      : track
                        ? t(
                            "Нет однозначной связи с этим кадром. Выберите элемент вручную.",
                            "No unique link for this frame. Select manually.",
                          )
                        : t(
                            "Наведите курсор на снимок и нажмите на элемент, чтобы найти его исходный код.",
                            "Hover over the frame and click an element to find its source.",
                          )}
                  </p>
                  {!manual && (
                    <>
                      <p>↑ ↓　{t("Родитель и потомок", "Parent and child")}</p>
                      <p>← →　{t("Слои под курсором", "Overlapping layers")}</p>
                      <p>Ctrl　{t("Выбрать несколько", "Select multiple")}</p>
                    </>
                  )}
                  <p>Alt　{t("Перемещение кадра", "Pan image")}</p>
                  <p>Esc　{t("Сбросить или выйти", "Clear or exit")}</p>
                </div>
              )}
            </div>
          </ResizablePanel>,
          root.current,
        )}
    </>
  );
}
