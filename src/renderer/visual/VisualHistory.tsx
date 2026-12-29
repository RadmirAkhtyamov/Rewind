import { Picker, type Props as PickerProps } from "../picker/Picker";
import { MousePointer2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Settings2,
  LayoutGrid,
  Maximize2,
  Code2,
  ImageOff,
  PanelRight,
  Repeat,
  FastForward,
  SlidersHorizontal,
} from "lucide-react";
import type { Frame, Visual } from "../../visual";
import { useLocal } from "../ark/layout";
import type { Change, Shot } from "../../shared";
import { date, type T } from "../ui";
import { Settings, status } from "./Settings";
import { Stage } from "./Stage";
import { Gallery } from "./Gallery";
import { Reel } from "../Reel";
import { fetchPng } from "./Images";
type Props = {
  openFile: (path: string) => void;
  capture: boolean;
  configured: () => void;
  view: "timeline" | "compare" | "gallery";
  change: (v: "timeline" | "compare" | "gallery") => void;
  onFrame: (f?: Frame) => void;
  gapChanged: (n: number) => void;
  gapFiles: (f: Change[]) => void;
  project: number;
  commits?: import("../../workspace").Commit[];
  rev: number;
  shots: Shot[];
  shot?: Shot;
  base: number;
  compare: (id: number) => void;
  choose: (id: number) => void;
  code: () => void;
  files: Change[];
  pin: (id: number) => void;
  restore: (id: number) => void;
  t: T;
  fail: (e: unknown) => void;
};
const key = (f: Frame) =>
  f.device + " · " + f.viewport + " @" + f.scale + "×" + (f.full ? " ↕" : "");
export function VisualHistory({
  openFile,
  commits,
  capture,
  configured,
  view,
  change,
  onFrame,
  gapChanged,
  gapFiles,
  project,
  rev,
  shots,
  shot,
  base,
  compare,
  choose,
  code,
  files,
  pin,
  restore,
  t,
  fail,
}: Props) {
  const [data, set] = useState<Visual>();
  const [settings, configure] = useState(capture);
  useEffect(() => {
    if (capture) {
      configure(true);
      configured();
    }
  }, [capture]);
  const [route, go] = useLocal("route." + project, "");
  const [profile, device] = useLocal("profile." + project, "");
  const [override, overrideA] = useState<number>();
  const [play, playing] = useState(false);
  const [loop, repeat] = useState(false);
  const [skip, omit] = useState(true);
  const [range, expand] = useState(false);
  const [start, begin] = useState(0);
  const [end, stop] = useState(0);
  const [info, inspect] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = shot?.id || 0;
  useEffect(() => {
    let valid = true;
    window.ark
      .run({ op: "visual", id: project })
      .then((d) => {
        if (valid) set(d);
      })
      .catch(fail);
    return () => {
      valid = false;
    };
  }, [rev, project]);
  const items = data?.frames || [];
  const routes = [...new Set(items.map((f) => f.route))];
  const currentRoute = routes.includes(route)
    ? route
    : routes.includes("/")
      ? "/"
      : routes[0];
  const options = items.filter((f) => f.route === currentRoute);
  const keys = [...new Set(options.map(key))];
  const active = keys.includes(profile)
    ? profile
    : keys.find((k) => k.startsWith("Laptop")) || keys[0];
  const frames = useMemo(
    () =>
      new Map(
        items
          .filter((f) => f.route === currentRoute && key(f) === active)
          .map((f) => [f.shot, f]),
      ),
    [data, currentRoute, active],
  );
  const b = frames.get(id);
  const [picking, toggle] = useState(false);
  const [linked, mark] = useState<number[]>([]);
  const [track, follow] = useState<PickerProps["track"]>();
  const pickingNow = picking && !!b && view === "timeline";
  useEffect(() => {
    if (!pickingNow) {
      follow(undefined);
      mark([]);
    }
  }, [pickingNow]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.ctrlKey &&
        e.shiftKey &&
        e.code === "KeyC" &&
        b &&
        view === "timeline" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        playing(false);
        toggle((v) => !v);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [b, view]);

  const a =
    items.find((f) => f.id === override) ||
    (base > 0
      ? frames.get(base)
      : [...frames.values()].find((f) => f.shot < id));
  const previous = shots[shots.findIndex((s) => s.id === id) + 1]?.id;
  // A previous frame can be several code snapshots away.
  const gap =
    view === "compare" && b && a && base <= 0 && a.shot !== previous
      ? a.shot
      : 0;
  useEffect(() => {
    onFrame(b);
    gapChanged(gap);
  }, [b, gap]);
  const [acrossGap, setAcrossGap] = useState<Change[]>([]);
  useEffect(() => {
    if (!gap) return;
    let valid = true;
    setAcrossGap([]);
    window.ark
      .run({ op: "changes", from: gap, to: id })
      .then((list) => {
        if (valid) setAcrossGap(list);
      })
      .catch(fail);
    return () => {
      valid = false;
    };
  }, [gap, id]);
  useEffect(() => {
    if (gap) gapFiles(acrossGap);
  }, [acrossGap, gap]);
  const changes = gap ? acrossGap : files;
  useEffect(() => {
    const n = shots.findIndex((s) => s.id === id);
    for (const i of [n - 1, n + 1, n - 2]) {
      const frame = frames.get(shots[i]?.id);
      if (frame) void fetchPng(frame.hash).catch(() => {});
    }
  }, [frames, id, shots]);
  function full() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen().catch(fail);
  }
  function open(f: Frame, other?: Frame, wide = false) {
    choose(f.shot);
    go(f.route);
    device(key(f));
    overrideA(other?.id);
    compare(other?.shot ?? -1);
    change(other ? "compare" : "timeline");
    if (wide && !document.fullscreenElement) full();
  }
  function manual() {
    if (!data?.config.origin) {
      configure(true);
      return;
    }
    playing(false);
    choose(0);
    window.ark.run({ op: "shoot", id: project }).catch(fail);
  }
  function viewCode(f?: Frame) {
    if (f) {
      choose(f.shot);
      compare(-1);
    } else if (gap) compare(gap);
    if (document.fullscreenElement) void document.exitFullscreen();
    code();
  }
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.code === "KeyF" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !document.querySelector("dialog[open]") &&
        !(e.target as HTMLElement).matches("input,textarea,select")
      )
        full();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  if (!data)
    return (
      <button onClick={code}>
        <Code2 />
        {t("Назад к коду", "Back to code")}
      </button>
    );
  return (
    <div ref={root} className={pickingNow ? "visual isPicking" : "visual"}>
      <div className="visualPane">
        <div className="vbar vnav">
          <button
            title={t("Сравнить код", "Compare code")}
            onClick={() => viewCode()}
          >
            <Code2 />
          </button>
          <button
            title={t("Галерея", "Gallery")}
            onClick={() => {
              playing(false);
              change("gallery");
            }}
          >
            <LayoutGrid />
          </button>
          <span
            role="status"
            className={
              data.status === "ready"
                ? "ok"
                : data.status === "queued"
                  ? ""
                  : "minus"
            }
          >
            {status(data.status, t)}
          </span>
          <button
            className="capturePrefs"
            title={t("Настройки захвата", "Capture settings")}
            onClick={() => {
              playing(false);
              configure(true);
            }}
          >
            <Settings2 />
          </button>
          <button
            title={t("Снять", "Capture")}
            disabled={data.status === "queued"}
            onClick={manual}
          >
            <Camera />
          </button>
          <button
            title={t("На весь экран · F", "Full screen · F")}
            onClick={full}
          >
            <Maximize2 />
          </button>
        </div>
        {!items.length ? (
          <div className="empty visualEmpty">
            <ImageOff />
            <h2>{t("Первый кадр проекта", "First project frame")}</h2>
            <p>
              {t(
                "Запустите локальный сервер, укажите его адрес и выберите устройства для захвата.",
                "Start a local server, set its URL and choose capture devices.",
              )}
            </p>
            <button className="primary" onClick={() => configure(true)}>
              {t("Настроить захват", "Configure capture")}
            </button>
          </div>
        ) : view === "gallery" ? (
          <Gallery {...{ items, t, open, fail }} code={viewCode} />
        ) : (
          <>
            <div className="vbar profileBar">
              <select
                aria-label={t("Маршрут", "Route")}
                title={currentRoute}
                value={currentRoute}
                onChange={(e) => {
                  go(e.target.value);
                  overrideA(undefined);
                }}
              >
                {routes.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
              <select
                aria-label={t("Профиль", "Profile")}
                title={active}
                value={active}
                onChange={(e) => {
                  device(e.target.value);
                  overrideA(undefined);
                }}
              >
                {keys.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              {view === "timeline" && b && (
                <button
                  className={"pickToggle " + (picking ? "current" : "")}
                  title={
                    t("Выбрать элемент", "Select Element") + " · Ctrl+Shift+C"
                  }
                  aria-pressed={picking}
                  onClick={() => {
                    playing(false);
                    toggle(!picking);
                  }}
                >
                  <MousePointer2 />
                </button>
              )}
              <span>
                {frames.size} / {shots.length}
              </span>
              <div className="spacer" />
              {shot && (
                <code>
                  #{id} · {date(shot.time)}
                </code>
              )}
              <button
                title={t("Изменённые файлы", "Changed files")}
                className={info ? "current" : ""}
                onClick={() => inspect(!info)}
              >
                <PanelRight /> Δ {changes.length}
              </button>
              <button
                title={t("Диапазон", "Playback range")}
                className={range ? "current" : ""}
                onClick={() => expand(!range)}
              >
                <SlidersHorizontal />
              </button>
            </div>
            {range && (
              <div className="vbar rangeBar">
                <label>
                  {t("От", "From")}
                  <select
                    value={start}
                    onChange={(e) => begin(+e.target.value)}
                  >
                    <option value="0">{t("Начало", "Start")}</option>
                    {shots
                      .slice()
                      .reverse()
                      .filter((s) => !end || s.id <= end)
                      .map((s) => (
                        <option value={s.id} key={s.id}>
                          #{s.id}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  {t("До", "To")}
                  <select value={end} onChange={(e) => stop(+e.target.value)}>
                    <option value="0">{t("Конец", "End")}</option>
                    {shots
                      .filter((s) => s.id >= start)
                      .map((s) => (
                        <option value={s.id} key={s.id}>
                          #{s.id}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  className={loop ? "current" : ""}
                  onClick={() => repeat(!loop)}
                >
                  <Repeat />
                  {t("Повтор", "Loop")}
                </button>
                <button
                  className={skip ? "current" : ""}
                  onClick={() => omit(!skip)}
                >
                  <FastForward />
                  {t("Пропуск повторов", "Skip duplicates")}
                </button>
              </div>
            )}
            <div className="visualWork">
              {info && (
                <div className="inspector">
                  <h3>{t("Изменения", "Changes")}</h3>
                  {changes.map((f) => (
                    <code key={f.path}>
                      {f.kind} {f.path}
                    </code>
                  ))}
                  <button onClick={() => viewCode()}>
                    <Code2 />
                    {t("К коду", "View code")}
                  </button>
                </div>
              )}
              {!b || (view === "compare" && !a) ? (
                <div className="empty">
                  <ImageOff />
                  <p>
                    {!b
                      ? t(
                          "У этой точки нет кадра для выбранного профиля.",
                          "No frame for this snapshot and profile.",
                        )
                      : t(
                          "Выберите вторую точку или два кадра в галерее.",
                          "Pick another snapshot or select two frames in the gallery.",
                        )}
                  </p>
                  <button onClick={() => open([...frames.values()][0])}>
                    {t("К последнему кадру", "Latest frame")}
                  </button>
                </div>
              ) : pickingNow ? (
                <Picker
                  key={b.id}
                  {...{
                    project,
                    b,
                    frames,
                    root,
                    fail,
                    t,
                    openFile,
                    choose,
                    mark,
                    track,
                    follow,
                  }}
                  exit={() => toggle(false)}
                />
              ) : (
                <Stage
                  a={view === "compare" ? a : undefined}
                  {...{ b, t, fail }}
                />
              )}
            </div>
          </>
        )}
      </div>
      {!!items.length && view !== "gallery" && (
        <Reel
          commits={commits}
          shots={shots}
          id={id}
          choose={choose}
          base={base || -1}
          compare={(n) => {
            overrideA(undefined);
            compare(n);
            change("compare");
          }}
          t={t}
          pin={pin}
          restore={(n) => {
            viewCode();
            restore(n);
          }}
          playing={play}
          play={playing}
          film={{ linked, frames, start, end, loop, skip }}
        />
      )}
      {settings && (
        <Settings
          {...{ data, t }}
          id={project}
          close={() => configure(false)}
        />
      )}
    </div>
  );
}
