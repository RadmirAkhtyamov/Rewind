import { PanelLeft, PanelRight } from "lucide-react";
import { useLocal, ResizablePanel } from "../ark/layout";
import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Maximize2,
  Undo2,
  Redo2,
  Save,
  Star,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Clapperboard,
  Scissors,
} from "lucide-react";
import type { Project } from "../../shared";
import type { T } from "../ui";
import { Thumbnail } from "../visual/Images";
import {
  duration,
  locate,
  preset,
  persist,
  names,
  output,
  type Film,
  type Style,
  type Clip,
} from "./model";
import { validate } from "../../movie";
import { Renderer, enrich, simplify } from "./render";
import { Modal } from "../Modal";
import { Inspector } from "./Inspector";
import { Sources } from "./Sources";
import { Export } from "./Export";
import "./studio.css";
const blank = (): Film => ({ clips: [], style: preset(6) });
export function Studio({
  id,
  t,
  rev,
  projects,
}: {
  id: number;
  t: T;
  rev: number;
  projects: Project[];
}) {
  const [left, showLeft] = useLocal("studioSources", true),
    [right, showRight] = useLocal("studioInspector", true);
  const [replace, ask] = useState<boolean>();
  const [film, put] = useState(blank),
    [clock, seek] = useState(0),
    [playing, play] = useState(false),
    [zoom, scale] = useState(96),
    [err, warn] = useState(""),
    [title, name] = useState(""),
    [keys, list] = useState<string[]>([]),
    [loaded, ready] = useState(false),
    [threshold, level] = useState(0),
    [busy, wait] = useState(false),
    [saved, mark] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    stage = useRef<HTMLDivElement>(null),
    undo = useRef<Film[]>([]),
    redo = useRef<Film[]>([]),
    stop = useRef(false);
  const { clips, style: s } = film,
    total = duration(clips),
    time = Math.min(total, clock),
    { index, start } = locate(clips, time),
    clip = clips[index],
    auto = "auto:" + id;
  const fail = (e: unknown) => warn(String(e));
  function set(f: Film, reset = true) {
    stop.current = true;
    if (reset) {
      undo.current = [...undo.current.slice(-24), film];
      redo.current = [];
    }
    play(false);
    put(f);
    warn("");
    mark(false);
    seek(Math.min(clock, duration(f.clips)));
  }
  function update(p: Partial<Style>) {
    set({ ...film, style: { ...s, ...p } });
  }
  function back(forward = false) {
    const a = forward ? redo : undo,
      b = forward ? undo : redo,
      v = a.current.pop();
    if (v) {
      b.current.push(film);
      set(v, false);
    }
  }
  function change(c: Clip[], i = index) {
    set({ ...film, clips: c });
    seek(duration(c.slice(0, Math.min(i, c.length - 1))));
  }
  function move(step: number) {
    const a = clips.slice();
    a.splice(index, 1);
    a.splice(index + step, 0, clip);
    change(a, index + step);
  }
  function step(n: number) {
    play(false);
    seek(Math.min(total, Math.max(0, time + n / s.fps)));
  }
  function toggle() {
    if (time >= total) seek(0);
    play(!playing);
  }
  function full() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.current?.requestFullscreen().catch(fail);
  }
  useEffect(() => {
    name(projects.find((x) => x.id === id)?.name || "Studio");
    names().then(list).catch(fail);
    persist(auto)
      .then((f) => {
        if (f) put(f);
      })
      .catch(fail)
      .finally(() => ready(true));
    return () => {
      stop.current = true;
    };
  }, []);
  useEffect(() => {
    if (loaded) void persist(auto, film).catch(fail);
  }, [loaded, film]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const now = performance.now();
    function run() {
      const n = time + (performance.now() - now) / 1000;
      if (!s.loop && n >= total) {
        seek(total);
        play(false);
        return;
      }
      seek(n % total);
      raf = requestAnimationFrame(run);
    }
    raf = requestAnimationFrame(run);
    return () => cancelAnimationFrame(raf);
  }, [playing, film]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        document.querySelector("dialog[open]") ||
        (e.target as HTMLElement).matches("input,textarea,select") ||
        !clip
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        toggle();
      }
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
      if (e.ctrlKey && ["KeyZ", "KeyY"].includes(e.code)) {
        e.preventDefault();
        back(e.code === "KeyY" || e.shiftKey);
      }
      if (e.code === "KeyF" && !e.ctrlKey) full();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const now = useRef(0);
  now.current = Math.min(Math.floor(time * s.fps), output(film).count - 1);
  useEffect(() => {
    if (!clips.length) return;
    try {
      validate({ ...output(film), format: "mp4" });
    } catch {
      warn(
        t(
          "Проверьте размер, чётность сторон и длительность",
          "Check dimensions, even sides and duration",
        ),
      );
      return;
    }
    const r = new Renderer(),
      copy = structuredClone(film);
    let dead = false,
      raf = 0,
      previous = -1;
    async function render() {
      if (dead) return;
      if (now.current !== previous) {
        const frame = now.current;
        try {
          const { image } = await r.draw(
            frame / s.fps,
            previous < 0 ? copy : undefined,
          );
          if (dead) {
            image.close();
            return;
          }
          canvas.current
            ?.getContext("bitmaprenderer")
            ?.transferFromImageBitmap(image);
          previous = frame;
        } catch (e) {
          if (!dead)
            fail(t("Кадр недоступен · ", "Frame unavailable · ") + String(e));
          return;
        }
      }
      raf = requestAnimationFrame(render);
    }
    enrich(copy, () => dead)
      .then(render)
      .catch(fail);
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      r.close();
    };
  }, [film]);
  useEffect(() => {
    document
      .querySelector(".strip6 .current")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [index]);
  async function save(template = false, confirmed = false) {
    if (!title.trim() || /^(auto:|★ )/.test(title.trim()))
      return warn(t("Укажите другое название", "Choose a different name"));
    const key = (template ? "★ " : "") + title.trim();
    if (!confirmed && (await names()).includes(key)) {
      play(false);
      ask(template);
      return;
    }
    await persist(key, template ? { clips: [], style: s } : film);
    list(await names());
    mark(true);
  }
  async function filter() {
    stop.current = false;
    wait(true);
    try {
      const result = await simplify(film, threshold, () => stop.current);
      if (!stop.current) change(result, 0);
    } catch (e) {
      if (!stop.current) fail(e);
    } finally {
      wait(false);
    }
  }
  if (!loaded) return <div className="empty">…</div>;
  return (
    <section className="studio">
      {replace !== undefined && (
        <Modal
          t={t}
          close={() => ask(undefined)}
          heading={
            replace
              ? t("Заменить шаблон?", "Replace template?")
              : t("Заменить черновик?", "Replace draft?")
          }
        >
          <p className="wrapName">{title.trim()}</p>
          <p>
            {t(
              "Чтобы сохранить обе версии, отмените замену и измените название.",
              "To keep both versions, cancel and use a different name.",
            )}
          </p>
          <div className="actions">
            <button autoFocus onClick={() => ask(undefined)}>
              {t("Отмена", "Cancel")}
            </button>
            <button
              className="danger"
              onClick={() => {
                ask(undefined);
                void save(replace, true).catch(fail);
              }}
            >
              {t("Заменить", "Replace")}
            </button>
          </div>
        </Modal>
      )}
      <div className="row6 top6">
        <Clapperboard />
        <strong>Timelapse Studio</strong>
        <button
          title={t("Источники", "Sources")}
          aria-pressed={left}
          onClick={() => showLeft(!left)}
        >
          <PanelLeft />
        </button>
        <button
          title={t("Инспектор", "Inspector")}
          aria-pressed={right}
          onClick={() => showRight(!right)}
        >
          <PanelRight />
        </button>
        <input
          aria-label={t("Черновик", "Draft")}
          value={title}
          onChange={(e) => {
            name(e.target.value);
            mark(false);
          }}
        />
        <button
          id="save6"
          title={t("Сохранить", "Save")}
          onClick={() => save().catch(fail)}
        >
          <Save />
          {saved ? "✓" : ""}
        </button>
        <select
          value=""
          onChange={async (e) => {
            const key = e.target.value;
            try {
              const f = await persist(key);
              if (f) {
                name(key.replace(/^★ /, ""));
                set(key.startsWith("★ ") ? { ...film, style: f.style } : f);
                seek(0);
              }
            } catch (err) {
              fail(err);
            }
          }}
        >
          <option disabled value="">
            {t("Черновики", "Drafts")}
          </option>
          {keys
            .filter((k) => !k.startsWith("auto:"))
            .map((k) => (
              <option key={k}>{k}</option>
            ))}
        </select>
        <button
          title={t("Сохранить стиль", "Save template")}
          onClick={() => save(true).catch(fail)}
        >
          <Star />
        </button>
        <button
          disabled={!undo.current.length}
          title="Ctrl+Z"
          onClick={() => back()}
        >
          <Undo2 />
        </button>
        <button
          disabled={!redo.current.length}
          title="Ctrl+Y"
          onClick={() => back(true)}
        >
          <Redo2 />
        </button>
        <div className="spacer" />
        <Export
          {...{ film, time, t, fail }}
          usePng={() => update({ format: "png" })}
        />
      </div>
      {err && (
        <button className="error" onClick={() => warn("")}>
          {err}
        </button>
      )}
      <div className="desk6">
        <ResizablePanel
          name="studioLeft"
          min={174}
          max={440}
          className={left ? "" : "fold"}
          label={t("Источники", "Sources")}
        >
          <Sources {...{ id, projects, t, rev, film, set, fail }} />
        </ResizablePanel>
        <div className="stage6" ref={stage}>
          <div className="row6 meta6">
            <strong>{s.template}</strong>
            <div className="spacer" />
            {s.width} × {s.height} · {s.fps} FPS
          </div>
          <div className="screen6" onDoubleClick={full}>
            {clips.length ? (
              <canvas
                ref={canvas}
                width={Math.min(4096, Math.max(1, s.width))}
                height={Math.min(4096, Math.max(1, s.height))}
              />
            ) : (
              <div className="empty">
                <Clapperboard />
                <h3>{t("Начните с кадров", "Start with frames")}</h3>
                {t(
                  "Снимите интерфейс проекта и нажмите «Собрать»",
                  "Capture visual history, then click Assemble",
                )}
              </div>
            )}
          </div>
          <div className="row6 transport6">
            <code>
              {time.toFixed(2)} / {total.toFixed(2)} s
            </code>
            <div className="spacer" />
            <button
              title={t("Предыдущий кадр · ←", "Previous frame · ←")}
              disabled={!clip}
              onClick={() => step(-1)}
            >
              <SkipBack />
            </button>
            <button
              className="primary"
              id="play6"
              title={t("Воспроизведение · Пробел", "Playback · Space")}
              disabled={!clip}
              onClick={toggle}
            >
              {playing ? <Pause /> : <Play />}
            </button>
            <button
              title={t("Следующий кадр · →", "Next frame · →")}
              disabled={!clip}
              onClick={() => step(1)}
            >
              <SkipForward />
            </button>
            <div className="spacer" />
            <button
              className={s.loop ? "current" : ""}
              title={t("Повтор", "Loop")}
              onClick={() => update({ loop: !s.loop })}
            >
              <Repeat />
            </button>
            <button
              title={t("На весь экран · F", "Fullscreen · F")}
              onClick={full}
            >
              <Maximize2 />
            </button>
          </div>
          <input
            className="seek6"
            type="range"
            min="0"
            max={total}
            step={1 / s.fps}
            value={time}
            onChange={(e) => {
              play(false);
              seek(+e.target.value);
            }}
          />
        </div>
        <ResizablePanel
          name="studioRight"
          reverse
          min={210}
          max={480}
          className={right ? "" : "fold"}
          label={t("Инспектор", "Inspector")}
        >
          <Inspector {...{ s, t, update, fail }} />
        </ResizablePanel>
      </div>
      <div className="row6 edits6">
        <strong>
          {t("Монтаж", "Sequence")} · {clips.length}
        </strong>
        {clip && (
          <>
            <button
              title={t("Влево", "Left")}
              disabled={!index}
              onClick={() => move(-1)}
            >
              <ArrowLeft />
            </button>
            <button
              title={t("Вправо", "Right")}
              disabled={index === clips.length - 1}
              onClick={() => move(1)}
            >
              <ArrowRight />
            </button>
            <button
              title={t("Исключить", "Exclude")}
              onClick={() => change(clips.filter((_, i) => i !== index))}
            >
              <Trash2 />
            </button>
            <button
              title={t("Оставить от курсора", "Trim start")}
              onClick={() =>
                change(
                  [
                    {
                      ...clip,
                      length: Math.max(1 / s.fps, start + clip.length - time),
                    },
                    ...clips.slice(index + 1),
                  ],
                  0,
                )
              }
            >
              <Scissors />←
            </button>
            <button
              title={t("Оставить до курсора", "Trim end")}
              onClick={() =>
                change([
                  ...clips.slice(0, index),
                  { ...clip, length: Math.max(1 / s.fps, time - start) },
                ])
              }
            >
              →<Scissors />
            </button>
            <label title={t("Длительность кадра", "Clip duration")}>
              #{clip.shot}
              <input
                type="number"
                step=".1"
                value={+clip.length.toFixed(3)}
                onChange={(e) =>
                  change(
                    clips.map((v, i) =>
                      i === index
                        ? { ...v, length: Math.max(1 / s.fps, +e.target.value) }
                        : v,
                    ),
                  )
                }
              />
              s
            </label>
            <label title={t("Длительность ролика", "Total duration")}>
              Σ
              <input
                key={total}
                id="length6"
                type="number"
                step=".1"
                defaultValue={+total.toFixed(3)}
                onBlur={(e) => {
                  const n = +e.target.value;
                  if (n < clips.length / s.fps || n * s.fps > 216000) {
                    e.target.value = String(+total.toFixed(3));
                    warn(
                      t(
                        "Проверьте длительность ролика",
                        "Check total duration",
                      ),
                    );
                    return;
                  }
                  if (Math.abs(n - total) > 0.001)
                    change(
                      clips.map((c) => ({
                        ...c,
                        length: (c.length * n) / total,
                      })),
                      0,
                    );
                }}
              />
              s
            </label>
            <code
              title={t("Исходных кадров в секунду", "Source images per second")}
            >
              {(clips.length / total).toFixed(1)} {t("к/с", "img/s")}
            </code>
            <label
              title={t(
                "Минимум изменённых пикселей миниатюры",
                "Minimum changed pixels in thumbnail",
              )}
            >
              Δ
              <input
                type="number"
                min={0}
                max={100}
                value={threshold}
                onChange={(e) =>
                  level(Math.min(100, Math.max(0, +e.target.value)))
                }
              />
              %
            </label>
            <button onClick={() => (busy ? (stop.current = true) : filter())}>
              {busy ? t("Стоп", "Stop") : t("Без дублей", "Deduplicate")}
            </button>
          </>
        )}
        <div className="spacer" />
        <input
          type="range"
          min="48"
          max="220"
          value={zoom}
          onChange={(e) => scale(+e.target.value)}
        />
      </div>
      <div
        className="strip6"
        onPointerMove={(e) => {
          if (e.buttons !== 1) return;
          const item = document
            .elementFromPoint(e.clientX, e.clientY)
            ?.closest<HTMLButtonElement>(".strip6 button");
          if (!item) return;
          const i = Number(item.dataset.clip),
            rect = item.getBoundingClientRect();
          play(false);
          seek(
            duration(clips.slice(0, i)) +
              (clips[i].length * (e.clientX - rect.left)) / rect.width,
          );
        }}
        onWheel={(e) => {
          if (e.ctrlKey)
            scale(Math.min(220, Math.max(48, zoom - Math.sign(e.deltaY) * 10)));
          else e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {clips.map((v, i) => (
          <button
            key={i}
            data-clip={i}
            style={{
              width: Math.max(
                44,
                Math.min(1500, (zoom * v.length * clips.length) / total),
              ),
            }}
            className={index === i ? "current" : ""}
            onClick={() => {
              play(false);
              seek(duration(clips.slice(0, i)));
            }}
          >
            <Thumbnail frame={v} />
            <code>
              #{v.shot} · {+v.length.toFixed(2)}s
            </code>
            {index === i && (
              <i style={{ left: ((time - start) / v.length) * 100 + "%" }} />
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
