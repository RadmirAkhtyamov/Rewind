import { useEffect, useSyncExternalStore, useState } from "react";
import { ArrowUpFromLine, FolderOpen } from "lucide-react";
import { estimate, validate } from "../../movie";
import { output, type Film } from "./model";
import type { T } from "../ui";
import { Renderer, enrich } from "./render";
import { save } from "../visual/Images";
const movie = window.ark.movie;
// The job belongs to the window. Navigating away from the editor leaves
// the frozen film and its renderer running until finish or explicit cancel.
const running: { current: Renderer | null } = { current: null };
let state = { progress: "", file: "", error: "" };
const observers = new Set<() => void>();
function subscribe(fn: () => void) {
  observers.add(fn);
  return () => {
    observers.delete(fn);
  };
}
function notify(change: Partial<typeof state>) {
  state = { ...state, ...change };
  observers.forEach((fn) => fn());
}
function tick(progress: string) {
  notify({ progress });
}
function done(file: string) {
  notify({ file, error: "" });
}
function cancel() {
  if (!running.current) return;
  running.current.close();
  running.current = null;
  void movie({ op: "cancel" }).catch((e) => notify({ error: String(e) }));
}
export function BackgroundExport({ t }: { t: T }) {
  const { progress } = useSyncExternalStore(subscribe, () => state);
  return progress ? (
    <button onClick={cancel}>
      Studio · {progress} · {t("Отмена", "Cancel")}
    </button>
  ) : null;
}
export function Export({
  usePng,
  film,
  time,
  t,
  fail,
}: {
  usePng: () => void;
  film: Film;
  time: number;
  t: T;
  fail: (e: unknown) => void;
}) {
  const [available, found] = useState(false);
  const { progress, file, error } = useSyncExternalStore(
    subscribe,
    () => state,
  );
  useEffect(() => {
    movie({ op: "available" })
      .then((x) => found(!!x))
      .catch(fail);
  }, []);
  const o = output(film),
    png = o.format === "png";
  async function start() {
    const r = new Renderer();
    running.current = r;
    done("");
    tick("…");
    const stop = () => r !== running.current;
    try {
      validate({ ...o, format: png ? "mp4" : o.format });
      if (!png && !(await movie({ op: "start", output: o }))) return;
      if (stop()) {
        await movie({ op: "cancel" });
        return;
      }
      const copy = structuredClone(film);
      await enrich(copy, stop);
      const begin = performance.now();
      if (png) {
        const { image } = await r.draw(
          Math.min(o.count - 1, Math.floor(time * o.fps)) / o.fps,
          copy,
        );
        const c = new OffscreenCanvas(o.width, o.height);
        c.getContext("bitmaprenderer")!.transferFromImageBitmap(image);
        await save(await c.convertToBlob());
        return;
      }
      for (let n = 0; n < o.count; n++) {
        if (stop()) return;
        const { bytes } = await r.draw(n / o.fps, n ? undefined : copy, true);
        await movie({ op: "frame", data: new Uint8Array(bytes) });
        if (n % 3 === 0)
          tick(
            Math.floor((100 * (n + 1)) / o.count) +
              "% · ~" +
              Math.ceil(
                (((performance.now() - begin) / 1000) * (o.count - n - 1)) /
                  (n + 1),
              ) +
              "s",
          );
      }
      if (!stop()) done(await movie({ op: "finish" }));
    } catch (err) {
      if (!stop()) {
        notify({
          error: String(err).includes("SPACE")
            ? t("Мало места на диске", "Low disk space")
            : String(err),
        });
        await movie({ op: "cancel" });
      }
    } finally {
      r.close();
      running.current = null;
      tick("");
    }
  }
  return progress ? (
    <>
      <code>{progress}</code>
      <button id="cancel6" onClick={cancel}>
        {t("Отмена", "Cancel")}
      </button>
    </>
  ) : (
    <>
      {error && (
        <button className="error" onClick={() => notify({ error: "" })}>
          {error}
        </button>
      )}
      {file && (
        <>
          <button
            id="ready6"
            title={file}
            onClick={() => movie({ op: "open" }).catch(fail)}
          >
            {t("Открыть", "Open")}
          </button>
          <button
            title={t("Открыть папку", "Open folder")}
            onClick={() => movie({ op: "folder" }).catch(fail)}
          >
            <FolderOpen />
          </button>
        </>
      )}
      {!available && !png ? (
        <button
          onClick={usePng}
          title={t(
            "Для видео добавьте FFmpeg в PATH и перезапустите приложение. Выбрать формат PNG.",
            "Add FFmpeg to PATH and restart for video. Switch to PNG.",
          )}
        >
          {t("Нет FFmpeg · выбрать PNG", "No FFmpeg · switch to PNG")}
        </button>
      ) : (
        <button
          className="primary"
          id="export6"
          disabled={
            !film.clips.length || (!!film.style.mode && film.clips.length < 2)
          }
          onClick={start}
        >
          <ArrowUpFromLine />
          {t("Экспорт", "Export")} {o.format.toUpperCase()}{" "}
          {!png && "≈ " + (estimate(o) / 1048576).toFixed(1) + " MB"}
        </button>
      )}
    </>
  );
}
