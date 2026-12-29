import type { Rect } from "../../picker/model";
import { useLocal } from "../ark/layout";
import { useReducedMotion } from "../ark/motion";
import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  Minus,
  Plus,
  Scan,
  Eye,
} from "lucide-react";
import type { Frame } from "../../visual";
import type { T } from "../ui";
import { fetchPng, save, useImage } from "./Images";
const modes = ["split", "slider", "overlay", "blink", "pixels"] as const;
type Mode = (typeof modes)[number];
const directions = [
  {
    key: "ArrowLeft",
    x: -1,
    y: 0,
    Icon: ArrowLeft,
    ru: "Сдвинуть кадр влево",
    en: "Pan frame left",
  },
  {
    key: "ArrowRight",
    x: 1,
    y: 0,
    Icon: ArrowRight,
    ru: "Сдвинуть кадр вправо",
    en: "Pan frame right",
  },
  {
    key: "ArrowUp",
    x: 0,
    y: -1,
    Icon: ArrowUp,
    ru: "Сдвинуть кадр вверх",
    en: "Pan frame up",
  },
  {
    key: "ArrowDown",
    x: 0,
    y: 1,
    Icon: ArrowDown,
    ru: "Сдвинуть кадр вниз",
    en: "Pan frame down",
  },
];
type Props = {
  regions?: [Rect, Rect];
  overlay?: (view: { zoom: number; x: number; y: number }) => React.ReactNode;
  a?: Frame;
  b: Frame;
  t: T;
  fail: (e: unknown) => void;
};
function usePixels(a: Frame | undefined, b: Frame, threshold: number) {
  const [result, set] = useState<{
    url: string;
    blob: Blob;
    percent: number;
    count: number;
    key: string;
  }>();
  const key = a?.hash + ":" + b.hash + ":" + threshold;
  useEffect(() => {
    if (!a) return;
    let valid = true,
      url = "";
    const worker = new Worker(new URL("./diff.worker.ts", import.meta.url), {
      type: "module",
    });
    const error = () => {
      if (valid)
        set({ url: "error", key, percent: 0, count: 0, blob: new Blob() });
    };
    worker.onerror = error;
    worker.onmessage = ({ data }) => {
      if (!valid) return;
      if (data.error) return error();
      url = URL.createObjectURL(data.image);
      set({ ...data, url, key, blob: data.image });
      worker.terminate();
    };
    const timer = setTimeout(
      () =>
        Promise.all([fetchPng(a.hash), fetchPng(b.hash)])
          .then(([left, right]) => {
            if (valid)
              worker.postMessage({ left, right, tolerance: threshold });
          })
          .catch(error),
      110,
    );
    return () => {
      valid = false;
      clearTimeout(timer);
      worker.terminate();
      if (url) setTimeout(() => URL.revokeObjectURL(url), 500);
    };
  }, [key]);
  return result?.key === key ? result : undefined;
}
export function Stage({ regions, overlay, a, b, t, fail }: Props) {
  const [mode, choose] = useState<Mode>("slider");
  const [ratio, adjust] = useState(50);
  const [threshold, sensitivity] = useState(8);
  const [original, peek] = useState(false);
  const [blink, flip] = useState(false);
  const [alternate, setAlternate] = useState<boolean>();
  const reduced = useReducedMotion();
  const alternating = alternate ?? !reduced;
  const panHint = useId();
  const [view, set] = useLocal((regions ? "component." : "stage.") + b.id, {
    zoom: 1,
    x: 0,
    y: 0,
  });
  const pan = useRef<{ x: number; y: number } | undefined>(undefined);
  const divider = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  const srcA = useImage(a),
    srcB = useImage(b);
  const equal =
    !!regions ||
    (!!a &&
      a.width === b.width &&
      a.height === b.height &&
      a.scale === b.scale &&
      a.viewport === b.viewport &&
      a.full === b.full);
  const diff = usePixels(equal && !regions ? a : undefined, b, threshold);
  const layout = !a ? "single" : !equal && mode !== "split" ? "split" : mode;
  const labels = {
    split: t("Рядом", "Split"),
    slider: t("Шторка", "Slider"),
    overlay: t("Наложение", "Overlay"),
    blink: t("Мигание", "Blink"),
    pixels: "Pixel Diff",
  };
  useEffect(() => {
    if (layout !== "blink" || original || !alternating) return;
    const timer = setInterval(() => flip((v) => !v), 600);
    return () => clearInterval(timer);
  }, [layout, original, alternating]);
  useEffect(() => {
    setAlternate(undefined);
    flip(false);
  }, [layout, reduced]);
  useEffect(() => {
    peek(false);
  }, [layout, a?.id, b.id]);
  function zoom(factor: number) {
    set((v) => ({ ...v, zoom: Math.min(8, Math.max(0.25, v.zoom * factor)) }));
  }
  function panBy(x: number, y: number, step = 24) {
    set((v) => ({ ...v, x: v.x + x * step, y: v.y + y * step }));
  }
  const transform = {
    transform:
      "translate(" + view.x + "px," + view.y + "px) scale(" + view.zoom + ")",
  };
  function move(clientX: number) {
    const rect = ref.current!.getBoundingClientRect();
    adjust(
      Math.max(
        0,
        Math.min(100, Math.round((100 * (clientX - rect.x)) / rect.width)),
      ),
    );
  }
  const alpha =
    layout === "overlay" ? ratio / 100 : layout === "blink" ? Number(blink) : 1;
  async function download() {
    if (!a) return save(await fetchPng(b.hash));
    if (layout === "pixels" && !original && diff) return save(diff.blob);
    if (original) return save(await fetchPng(a.hash));
    const canvas = document.createElement("canvas");
    const split = layout === "split";
    canvas.width = split ? a.width + b.width : b.width;
    canvas.height = Math.max(a.height, b.height);
    if (canvas.width * canvas.height > 32000000) throw Error("DIMENSIONS");
    const ctx = canvas.getContext("2d")!;
    const left = await createImageBitmap(await fetchPng(a.hash)),
      right = await createImageBitmap(await fetchPng(b.hash));
    ctx.drawImage(left, 0, 0);
    if (layout === "slider") {
      ctx.beginPath();
      const rect = ref.current!.getBoundingClientRect();
      const factor =
        Math.min(rect.width / canvas.width, rect.height / canvas.height) *
        view.zoom;
      const edge =
        (rect.width * (ratio / 100 - 0.5) - view.x) / factor + canvas.width / 2;
      ctx.rect(0, 0, Math.max(0, Math.min(canvas.width, edge)), canvas.height);
      ctx.clip();
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(right, split ? a.width : 0, 0);
    left.close();
    right.close();
    const blob = await new Promise<Blob>((ok, no) =>
      canvas.toBlob((v) => (v ? ok(v) : no(Error("PNG")))),
    );
    return save(blob);
  }
  const showDiff = layout === "pixels" && !original;
  const unavailable =
    srcA === "error" || srcB === "error" || (showDiff && diff?.url === "error");
  function caption(frame: Frame, side?: string) {
    return `${t("Кадр точки", "Frame at snapshot")} #${frame.shot}${side ? " · " + side : ""}`;
  }
  function picture(url: string | undefined, i: number, hidden = false) {
    const alt = i === 0 && a ? caption(a, "A") : caption(b, "B");
    if (!regions || !a)
      return <img src={url} alt={alt} style={transform} aria-hidden={hidden} />;
    const r = regions[i],
      f = i === 0 ? a : b;
    const w = Math.max(regions[0].width, regions[1].width),
      h = Math.max(regions[0].height, regions[1].height);
    return (
      <div className="cropSpace" aria-hidden={hidden}>
        <div
          style={{
            ...transform,
            position: "relative",
            width: "min(100cqw," + (100 * w) / h + "cqh)",
            aspectRatio: w + "/" + h,
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: 0,
              width: (100 * r.width) / w + "%",
              height: (100 * r.height) / h + "%",
              overflow: "hidden",
            }}
          >
            <img
              src={url}
              alt={alt}
              style={{
                position: "absolute",
                width: (100 * f.width) / f.scale / r.width + "%",
                height: (100 * f.height) / f.scale / r.height + "%",
                left: (-100 * r.x) / r.width + "%",
                top: (-100 * r.y) / r.height + "%",
              }}
            />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      className="stage"
      key={b.id}
      onKeyDown={(e) => {
        if (directions.some(({ key }) => key === e.key)) e.stopPropagation();
      }}
    >
      <div className="vbar stagebar">
        {a &&
          modes
            .filter((m) => !regions || m !== "pixels")
            .map((m) => (
              <button
                key={m}
                data-mode={m}
                disabled={!equal && m !== "split"}
                className={layout === m ? "current" : ""}
                aria-pressed={layout === m}
                onClick={() => choose(m)}
              >
                {labels[m]}
              </button>
            ))}
        {!a && (
          <code>
            #{b.shot} · {b.width} × {b.height}
          </code>
        )}
        <div className="spacer" />
        <button title={t("Уменьшить", "Zoom out")} onClick={() => zoom(0.8)}>
          <Minus />
        </button>
        <button
          title={t("По размеру окна", "Fit to window")}
          onClick={() => set({ zoom: 1, x: 0, y: 0 })}
        >
          <Scan />
          {Math.round(view.zoom * 100)}%
        </button>
        <button title={t("Увеличить", "Zoom in")} onClick={() => zoom(1.25)}>
          <Plus />
        </button>
        {view.zoom > 1 && (
          <div
            className="stageDirections"
            role="group"
            aria-label={t("Сдвиг кадра", "Pan frame")}
          >
            {directions.map(({ key, x, y, Icon, ru, en }) => (
              <button
                key={key}
                title={t(ru, en)}
                aria-label={t(ru, en)}
                onClick={() => panBy(x, y)}
              >
                <Icon />
              </button>
            ))}
          </div>
        )}
        {a && (
          <button
            title={t("Оригинал A", "Original A")}
            className={original ? "current" : ""}
            onClick={() => peek(!original)}
          >
            <Eye /> A
          </button>
        )}
        {!regions && (
          <button
            title={t("Экспорт PNG", "Export PNG")}
            disabled={unavailable || (showDiff && !diff)}
            onClick={() => download().catch(fail)}
          >
            <Download />
            PNG
          </button>
        )}
      </div>
      {a && (
        <div className="vbar meter">
          <code>
            A #{a.shot} · {a.width}×{a.height} &nbsp; B #{b.shot} · {b.width}×
            {b.height}
          </code>
          {!equal ? (
            <span className="minus">
              {t(
                "Размеры или масштабы различаются. Только просмотр рядом.",
                "Incompatible sizes or scales. Side by side only.",
              )}
            </span>
          ) : (
            <>
              {(layout === "overlay" || layout === "slider") && (
                <label>
                  {layout === "overlay"
                    ? t("Видимость B", "Opacity B")
                    : t("Шторка", "Divider")}
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={ratio}
                    onChange={(e) => adjust(+e.target.value)}
                  />
                  {ratio}%
                </label>
              )}
              {layout === "blink" && !original && (
                <div
                  className="stageDirections"
                  role="group"
                  aria-label={t("Чередование кадров", "Frame alternation")}
                >
                  <button onClick={() => setAlternate(!alternating)}>
                    {alternating
                      ? t("Приостановить чередование", "Pause alternation")
                      : t("Запустить чередование", "Start alternation")}
                  </button>
                  {[false, true].map((side) => (
                    <button
                      key={String(side)}
                      aria-pressed={!alternating && blink === side}
                      onClick={() => {
                        setAlternate(false);
                        flip(side);
                      }}
                    >
                      {side
                        ? t("Показать B", "Show B")
                        : t("Показать A", "Show A")}
                    </button>
                  ))}
                </div>
              )}
              <div className="spacer" />
              {!regions && (
                <>
                  <label>
                    {t("Порог", "Threshold")}
                    <input
                      aria-label={t("Допуск", "Tolerance")}
                      type="range"
                      min="0"
                      max="255"
                      value={threshold}
                      onChange={(e) => sensitivity(+e.target.value)}
                    />
                    {threshold}
                  </label>
                  <strong
                    data-testid="percent"
                    title={String(diff?.count ?? "")}
                  >
                    {diff && diff.url !== "error"
                      ? diff.percent.toFixed(3) + "%"
                      : "…"}
                  </strong>
                </>
              )}
            </>
          )}
        </div>
      )}
      <span className="stageHint" id={panHint}>
        {t(
          "Для увеличенного кадра стрелки сдвигают изображение на 24 пикселя, Shift со стрелками — на 96.",
          "On a zoomed frame, arrows pan by 24 pixels and Shift plus arrows pan by 96.",
        )}
      </span>
      <div
        ref={ref}
        className="viewport"
        role="group"
        tabIndex={0}
        aria-label={t("Просмотр кадра", "Frame view")}
        aria-describedby={panHint}
        onKeyDown={(e) => {
          if (
            e.target !== e.currentTarget ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey
          )
            return;
          const direction = directions.find(({ key }) => key === e.key);
          if (!direction) return;
          e.preventDefault();
          if (view.zoom > 1)
            panBy(direction.x, direction.y, e.shiftKey ? 96 : 24);
        }}
        onWheel={(e) => zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12)}
        onPointerDown={(e) => {
          divider.current = (e.target as HTMLElement).classList.contains(
            "divider",
          );
          pan.current = { x: e.clientX - view.x, y: e.clientY - view.y };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!pan.current || !e.buttons) return;
          if (divider.current) move(e.clientX);
          else
            set({
              ...view,
              x: e.clientX - pan.current.x,
              y: e.clientY - pan.current.y,
            });
        }}
        onPointerUp={() => (pan.current = undefined)}
        onPointerCancel={() => (pan.current = undefined)}
      >
        {unavailable ? (
          <p>{t("Ошибка загрузки кадра", "Frame unavailable")}</p>
        ) : !srcB || (a && !srcA) || (showDiff && !diff) ? (
          <p>…</p>
        ) : original ? (
          picture(srcA, 0)
        ) : layout === "single" || showDiff ? (
          <>
            <img
              src={showDiff ? diff?.url : srcB}
              alt={
                showDiff && a
                  ? t("Разница кадров точек", "Frame difference at snapshots") +
                    ` #${a.shot} / #${b.shot}`
                  : caption(b)
              }
              style={transform}
            />
            {overlay?.(view)}
          </>
        ) : layout === "split" ? (
          [srcA, srcB].map((src, i) => (
            <div className="half" key={i}>
              {picture(src, i)}
            </div>
          ))
        ) : (
          <>
            {picture(srcA, 0, layout === "blink" && blink)}
            <div
              className="above"
              aria-hidden={layout === "blink" && !blink}
              style={{
                clipPath:
                  layout === "slider"
                    ? "inset(0 " + (100 - ratio) + "% 0 0)"
                    : undefined,
                opacity: alpha,
              }}
            >
              {picture(srcB, 1)}
            </div>
            {layout === "slider" && (
              <div className="divider" style={{ left: ratio + "%" }} />
            )}
          </>
        )}
      </div>
    </div>
  );
}
