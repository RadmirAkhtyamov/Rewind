import { ResizablePanel, useLocal } from "./ark/layout";
import { Clock3, ListOrdered, GitBranch, Maximize2 } from "lucide-react";
import { Thumbnail } from "./visual/Images";
import type { Frame } from "../visual";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Pause,
  Play,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Search,
} from "lucide-react";
import type { Shot, Change } from "../shared";
import { date, type T } from "./ui";

type Props = {
  commits?: import("../workspace").Commit[];
  film?: {
    linked?: number[];
    frames: Map<number, Frame>;
    start: number;
    end: number;
    loop: boolean;
    skip: boolean;
  };
  shots: Shot[];
  id: number;
  choose: (id: number) => void;
  base: number;
  compare: (id: number) => void;
  t: T;
  pin: (id: number) => void;
  restore: (shot: number) => void;
  playing: boolean;
  play: (b: boolean) => void;
};
type Float = { x: number; y: number; s: Shot };
function groups(shots: Shot[], t: T) {
  const formatter = new Intl.DateTimeFormat(document.documentElement.lang, {
    day: "numeric",
    month: "short",
  });
  const map = new Map<number, string>();
  let last = 0,
    n = 0;
  for (const s of shots.slice().reverse()) {
    const day = new Date(s.time);
    const start = day.toDateString() !== new Date(last).toDateString();
    if (start) n = 0;
    if (start || s.time - last > 30 * 60000) n++;
    map.set(s.id, formatter.format(day) + " · " + t("Сеанс ", "Session ") + n);
    last = s.time;
  }
  return map;
}
export function Reel({
  commits,
  shots,
  film,
  id,
  choose,
  base,
  compare,
  t,
  pin,
  restore,
  playing,
  play,
}: Props) {
  const [zoom, scale] = useLocal("railScale", 0);
  const [chrono, timing] = useLocal("chronological", false);
  const [width, measure] = useState(900);
  const scrubbing = useRef(false);
  useLayoutEffect(() => {
    const el = track.current!;
    const resize = new ResizeObserver(() => measure(el.clientWidth));
    resize.observe(el);
    measure(el.clientWidth);
    return () => resize.disconnect();
  }, []);
  const [query, search] = useState("");
  const [filter, only] = useState("all");
  const [speed, rate] = useState(1);
  const [tip, hover] = useState<Float>();
  const [paths, preview] = useState<Change[]>([]);
  const [menu, context] = useState<Float>();
  const track = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; left: number; active: boolean } | null>(
    null,
  );
  const labels = useMemo(() => groups(shots, t), [shots]);
  const title = (s: Shot) => s.label || t("Автосохранение", "Autosave");
  const visible = useMemo(
    () =>
      shots
        .filter(
          (s) =>
            (filter === "all" ||
              (filter === "pins"
                ? s.pinned
                : filter === "manual"
                  ? !s.automatic
                  : s.automatic)) &&
            (!query ||
              [title(s), s.note, "#" + s.id, date(s.time), labels.get(s.id)]
                .join(" ")
                .toLowerCase()
                .includes(query.trim().toLowerCase())),
        )
        .reverse(),
    [query, filter, shots],
  );
  const index = visible.findIndex((s) => s.id === id);
  const active = visible[index];
  const marked = shots.find((s) => s.id === id);
  const playbackLabel = playing
    ? t("Пауза", "Pause")
    : t("Воспроизвести", "Play");
  function pick(n: number) {
    if (visible[n]) choose(visible[n].id);
  }
  const sequence = useMemo(() => {
    if (!film) return visible;
    let prev = "";
    return visible.filter((s) => {
      if (s.id < film.start || (film.end && s.id > film.end)) return false;
      const f = film.frames.get(s.id);
      if (!f || (film.skip && f.hash === prev)) return false;
      prev = f.hash;
      return true;
    });
  }, [visible, film?.frames, film?.start, film?.end, film?.skip]);
  const cursor = sequence.findIndex((s) => s.id === id);
  function toggle() {
    if (sequence.length < 2) return;
    if (!playing && (cursor < 0 || cursor === sequence.length - 1))
      choose(sequence[0].id);
    play(!playing);
  }
  useEffect(() => {
    if (!playing) return;
    if (
      cursor < 0 ||
      sequence.length < 2 ||
      (cursor === sequence.length - 1 && !film?.loop)
    ) {
      play(false);
      return;
    }
    const timer = setTimeout(
      () => choose(sequence[(cursor + 1) % sequence.length].id),
      1200 / speed,
    );
    return () => clearTimeout(timer);
  }, [playing, speed, sequence, cursor, film?.loop]);
  const [offset, scroll] = useState(0);
  const stride = Math.max(128, Math.min(392, Math.floor(width / 6) + zoom));
  const first = visible[0]?.time || 0,
    span = (visible.at(-1)?.time || 0) - first;
  const positions = useMemo(
    () =>
      visible.map(
        (s, i) =>
          stride *
          (0.5 +
            (chrono && span
              ? ((s.time - first) * (visible.length - 1)) / span
              : i)),
      ),
    [chrono, stride, visible],
  );
  function lower(x: number) {
    let a = 0,
      b = positions.length;
    while (a < b) {
      const m = Math.floor((a + b) / 2);
      if (positions[m] < x) a = m + 1;
      else b = m;
    }
    return a;
  }
  const start = Math.max(0, lower(offset - stride * 2) - 1),
    end = Math.min(visible.length, lower(offset + width + stride * 2) + 1);
  const cards: number[] = [];
  for (let i = start; i < end;) {
    if (
      index >= 0 &&
      i !== index &&
      Math.abs(positions[i] - positions[index]) < stride - 1
    ) {
      i++;
      continue;
    }
    cards.push(i);
    i = Math.max(i + 1, lower(positions[i] + stride - 1));
  }
  useLayoutEffect(() => {
    const el = track.current!;
    if (scrubbing.current || index < 0) return;
    const x = positions[index];
    if (
      x < el.scrollLeft + stride / 2 ||
      x > el.scrollLeft + el.clientWidth - stride / 2
    )
      el.scrollLeft = Math.max(0, x - el.clientWidth / 2);
    scroll(el.scrollLeft);
  }, [index, chrono, filter, query, width]);
  const clock = (ts: number) =>
    new Date(ts).toLocaleTimeString(document.documentElement.lang, {
      hourCycle: "h23",
    });
  const tick = (ts: number, j: number) => {
    const d = new Date(ts),
      lang = document.documentElement.lang;
    const delta = span / Math.max(1, visible.length - 1);
    if (span >= 86400000)
      return (
        d.toLocaleDateString(lang, {
          weekday: stride > 160 ? "short" : undefined,
          month: "short",
          day: "numeric",
        }) + (delta < 86400000 ? " " + clock(ts).slice(0, 5) : "")
      );
    if (delta < 1000 && stride >= 192 && visible.length > 1)
      return clock(ts) + "." + String(d.getMilliseconds()).padStart(3, "0");
    return delta >= 60000 && j >= 0 ? clock(ts).slice(0, 5) : clock(ts);
  };
  const cursorX = positions[index];
  function seek(el: HTMLElement, x: number) {
    const pos = x - el.getBoundingClientRect().left;
    const i = lower(pos);
    const n =
      i > 0 &&
      (i === positions.length || pos - positions[i - 1] < positions[i] - pos)
        ? i - 1
        : i;
    if (n !== index) pick(n);
  }
  const [expanded, expand] = useState(false);
  const options = useMemo(
    () =>
      (expanded || shots.length < 400
        ? shots
        : shots.filter(
            (s, i) => i === 0 || i === shots.length - 1 || s.id === base,
          )
      ).map((s) => (
        <option key={s.id} value={s.id}>
          #{s.id} · {date(s.time)} · {title(s)}
        </option>
      )),
    [shots, expanded, base],
  );
  useEffect(() => {
    if (!tip) return;
    let valid = true;
    preview([]);
    const timer = setTimeout(() => {
      const prev =
        shots[shots.findIndex((s) => s.id === tip.s.id) + 1]?.id || 0;
      window.ark
        .run({ op: "changes", from: prev, to: tip.s.id })
        .then((a) => {
          if (valid) preview(a.slice(0, 4));
        })
        .catch(() => preview([]));
    }, 170);
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [tip]);
  useEffect(() => {
    const clear = () => context(undefined);
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") clear();
      if (e.ctrlKey && e.code === "KeyF") {
        e.preventDefault();
        field.current?.focus();
        return;
      }
      if (
        (e.target as HTMLElement).closest(
          "input,textarea,select,[contenteditable=true]",
        ) ||
        e.altKey
      )
        return;
      if (e.code === "ArrowLeft") pick(index - 1);
      else if (e.code === "ArrowRight") pick(index + 1);
      else if (e.ctrlKey && e.shiftKey && e.code === "KeyB") pin(id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("click", clear);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("click", clear);
    };
  });
  function zoomBy(step: number, x?: number) {
    const el = track.current!;
    const next = Math.min(392, Math.max(128, stride + step));
    const pos = x ?? el.clientWidth / 2;
    const left = ((el.scrollLeft + pos) * next) / stride - pos;
    scale(next - Math.floor(width / 6));
    hover(undefined);
    requestAnimationFrame(() => (el.scrollLeft = left));
  }
  const position = (el: HTMLElement, s: Shot) => {
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(8, Math.min(window.innerWidth - 275, rect.left)),
      y: rect.top - 8,
      s,
    };
  };
  return (
    <ResizablePanel
      name="bottom"
      min={155}
      max={640}
      axis="y"
      reverse
      label={t("Высота ленты", "Rail height")}
      className={film ? "filmPanel" : "codePanel"}
    >
      <div className={film ? "reel film" : "reel"}>
        <div className="transport">
          <button
            disabled={index <= 0}
            title={t("Раньше", "Earlier")}
            onClick={() => pick(index - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            className="arkPlay"
            disabled={sequence.length < 2}
            title={playbackLabel}
            aria-label={playbackLabel}
            onClick={toggle}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <button
            disabled={index === visible.length - 1}
            title={t("Позже", "Later")}
            onClick={() => pick(index + 1)}
          >
            <ChevronRight />
          </button>
          <select
            aria-label={t("Скорость", "Speed")}
            value={speed}
            onChange={(e) => rate(+e.target.value)}
          >
            {[0.5, 1, 2, 4, 8].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
          <b className="readTime">
            {index >= 0 ? clock(visible[index].time) : "—"}
          </b>
          <button
            title={t("Закладка", "Bookmark")}
            aria-pressed={!!marked?.pinned}
            disabled={!marked}
            onClick={() => pin(id)}
          >
            <Bookmark fill={marked?.pinned ? "currentColor" : "none"} />
          </button>
          <label className="search">
            <Search />
            <input
              ref={field}
              placeholder={t("История · Ctrl+F", "History · Ctrl+F")}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select
            aria-label={t("Фильтр", "Filter")}
            value={filter}
            onChange={(e) => only(e.target.value)}
          >
            <option value="all">{t("Все точки", "All snapshots")}</option>
            <option value="pins">{t("Закладки", "Bookmarks")}</option>
            <option value="manual">{t("Вручную", "Manual")}</option>
            <option value="auto">{t("Авто", "Auto")}</option>
          </select>
          <select
            aria-label={t("Сравнить с", "Compare with")}
            value={base}
            onFocus={() => expand(true)}
            onPointerDown={() => expand(true)}
            onChange={(e) => compare(+e.target.value)}
          >
            <option value="-1">
              {t("С предыдущей", "Compare with previous")}
            </option>
            {!film && <option value="0">{t("Все файлы", "All files")}</option>}
            {options}
          </select>
          <button
            title={t("По времени / по порядку", "Chronological / sequential")}
            aria-pressed={chrono}
            onClick={() => timing(!chrono)}
          >
            {chrono ? <Clock3 /> : <ListOrdered />}
          </button>
          <button
            disabled={stride <= 128}
            title={t("Уменьшить шкалу", "Zoom out")}
            onClick={() => zoomBy(-32)}
          >
            <ZoomOut />
          </button>
          <button
            disabled={stride >= 392}
            title={t("Увеличить шкалу", "Zoom in")}
            onClick={() => zoomBy(32)}
          >
            <ZoomIn />
          </button>
          <button
            title={t("На весь экран", "Full screen")}
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : document.querySelector(".deskRight")?.requestFullscreen()
            }
          >
            <Maximize2 />
          </button>
        </div>
        <div
          className="track"
          ref={track}
          onWheel={(e) => {
            if (e.deltaY)
              zoomBy(
                e.deltaY < 0 ? 22 : -22,
                e.clientX - e.currentTarget.getBoundingClientRect().left,
              );
          }}
          onPointerDown={(e) => {
            if (e.button === 0)
              drag.current = {
                x: e.clientX,
                left: e.currentTarget.scrollLeft,
                active: false,
              };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || !e.buttons) return;
            if (Math.abs(e.clientX - d.x) > 4) {
              d.active = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              hover(undefined);
            }
            if (d.active) e.currentTarget.scrollLeft = d.left + d.x - e.clientX;
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => (drag.current = null)}
          onScroll={(e) => {
            hover(undefined);
            scroll(e.currentTarget.scrollLeft);
          }}
        >
          {!visible.length && (
            <p>{t("Нет подходящих точек", "No matching snapshots")}</p>
          )}
          <div className="spool" style={{ width: stride * visible.length }}>
            <div
              className="ruler"
              role="slider"
              aria-label={t("Шкала времени", "Timeline")}
              tabIndex={visible.length ? 0 : -1}
              aria-disabled={!visible.length}
              aria-valuenow={Math.max(0, index)}
              aria-valuemin={0}
              aria-valuemax={Math.max(0, visible.length - 1)}
              aria-valuetext={
                active
                  ? `${t("Точка", "Snapshot")} #${active.id} · ${title(active)} · ${date(active.time)}`
                  : t("Точка не выбрана", "No snapshot selected")
              }
              onKeyDown={(e) => {
                if (e.altKey || e.ctrlKey || e.metaKey || !visible.length)
                  return;
                let next: number;
                switch (e.key) {
                  case "Home":
                    next = 0;
                    break;
                  case "End":
                    next = visible.length - 1;
                    break;
                  case "ArrowLeft":
                  case "ArrowDown":
                    next = Math.max(0, index - 1);
                    break;
                  case "ArrowRight":
                  case "ArrowUp":
                    next = Math.min(visible.length - 1, index + 1);
                    break;
                  case " ":
                    e.preventDefault();
                    if (!e.repeat) toggle();
                    return;
                  default:
                    return;
                }
                e.preventDefault();
                play(false);
                pick(next);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (e.button) return;
                play(false);
                scrubbing.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                seek(e.currentTarget, e.clientX);
              }}
              onPointerMove={(e) => {
                if (scrubbing.current) seek(e.currentTarget, e.clientX);
              }}
              onLostPointerCapture={() => {
                scrubbing.current = false;
              }}
            >
              {Array.from(
                { length: Math.min(100, Math.ceil(width / stride) + 4) },
                (_, j) => j + Math.max(0, Math.floor(offset / stride) - 1),
              )
                .filter((j) => j < visible.length)
                .map((j) => {
                  const ts =
                    chrono && span
                      ? first + (span * j) / (visible.length - 1)
                      : visible[j].time;
                  return (
                    <span
                      key={j}
                      className={
                        (Math.abs(cursorX - (j + 0.5) * stride) < 80
                          ? "activeTime "
                          : "") +
                        (labels.get(visible[j].id) !==
                        labels.get(visible[j - 1]?.id)
                          ? "sessionStart"
                          : "")
                      }
                      style={{ left: j * stride, width: stride }}
                    >
                      {tick(ts, j)}
                    </span>
                  );
                })}
              {cards.map((i) => {
                const s = visible[i];
                return (
                  <i
                    key={i}
                    style={{ left: positions[i] }}
                    title={[
                      date(s.time),
                      s.gitBranch,
                      labels.get(s.id),
                      t("Изменено файлов", "Changed files") + " Δ " + s.changes,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  >
                    {s.pinned ? (
                      <Bookmark />
                    ) : s.gitHead && s.gitHead !== visible[i - 1]?.gitHead ? (
                      <GitBranch />
                    ) : null}
                  </i>
                );
              })}
              {commits
                ?.filter((c) => c.time >= first && c.time <= first + span)
                .map((c) => {
                  let i = 0,
                    hi = visible.length;
                  while (i < hi) {
                    const m = (i + hi) >> 1;
                    if (visible[m].time < c.time) i = m + 1;
                    else hi = m;
                  }
                  if (i === visible.length) return null;
                  const before = visible[i - 1];
                  const x =
                    chrono && span
                      ? stride *
                        (0.5 + ((c.time - first) * (visible.length - 1)) / span)
                      : positions[i] -
                        (before
                          ? (stride * (visible[i].time - c.time)) /
                            Math.max(1, visible[i].time - before.time)
                          : 0);
                  if (x < offset - 30 || x > offset + width + 30) return null;
                  return (
                    <i
                      className="commitTick"
                      key={c.hash}
                      title={
                        c.hash.slice(0, 7) +
                        " · " +
                        clock(c.time) +
                        " · " +
                        c.message
                      }
                      style={{ left: x }}
                    >
                      <GitBranch />
                    </i>
                  );
                })}
              {index >= 0 && (
                <div className="needle" style={{ left: cursorX }}>
                  <b>
                    {clock(visible[index].time)}　#{id}
                  </b>
                </div>
              )}
            </div>
            {cards.map((k) => {
              const s = visible[k],
                i = k - start;
              return (
                <button
                  key={s.id}
                  style={{
                    left: positions[k] - stride / 2 + 4,
                    width: stride - 8,
                  }}
                  className={
                    (film?.linked?.includes(s.id) ? "pickLinked " : "") +
                    (id === s.id ? "selected " : "") +
                    (base === s.id ? "baseline " : "") +
                    (!s.automatic ? "manual " : "") +
                    (labels.get(s.id) !== labels.get(visible[start + i - 1]?.id)
                      ? "groupStart"
                      : "")
                  }
                  onClick={() => choose(s.id)}
                  onMouseEnter={(e) => {
                    if (!drag.current && !menu)
                      hover(position(e.currentTarget, s));
                  }}
                  onMouseLeave={() => hover(undefined)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    hover(undefined);
                    context(position(e.currentTarget, s));
                  }}
                >
                  {film &&
                    (film.frames.has(s.id) ? (
                      <Thumbnail eager frame={film.frames.get(s.id)!} />
                    ) : (
                      <span className="thumb missing">
                        {t("Без кадра", "No frame")}
                      </span>
                    ))}
                  <small>{labels.get(s.id)}</small>
                  <span title={s.note}>
                    {!!s.pinned && <Bookmark />}
                    <span>{title(s)}</span> <b>#{s.id}</b>
                  </span>
                  <code>
                    #{s.id} ·{" "}
                    {new Date(s.time).toLocaleTimeString(
                      document.documentElement.lang,
                      { hourCycle: "h23" },
                    )}{" "}
                    · Δ {s.changes}
                  </code>
                </button>
              );
            })}
          </div>
        </div>
        {tip && !menu && (
          <div className="floating tip" style={{ left: tip.x, top: tip.y }}>
            {film?.frames.has(tip.s.id) && (
              <Thumbnail frame={film.frames.get(tip.s.id)!} />
            )}
            <strong>{title(tip.s)}</strong>
            <p>
              {date(tip.s.time)} · Δ {tip.s.changes}
            </p>
            {tip.s.note && <p>{tip.s.note}</p>}
            {paths.map((f) => (
              <code key={f.path}>
                {f.kind} {f.path}
              </code>
            ))}
          </div>
        )}
        {menu && (
          <div
            className="floating"
            role="menu"
            style={{ left: menu.x, top: menu.y }}
          >
            <button onClick={() => compare(menu.s.id)}>
              {t("Сравнить с этой точкой", "Compare with this snapshot")}
            </button>
            <button onClick={() => pin(menu.s.id)}>
              {menu.s.pinned
                ? t("Снять закладку", "Unbookmark")
                : t("Закрепить", "Bookmark")}
            </button>
            <button onClick={() => restore(menu.s.id)}>
              {t("Восстановить версию…", "Restore version…")}
            </button>
          </div>
        )}
      </div>
    </ResizablePanel>
  );
}
