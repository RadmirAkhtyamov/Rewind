import { useEffect, useState } from "react";
import { Star, Download, Maximize2, Columns2, Code2 } from "lucide-react";
import type { Frame } from "../../visual";
import type { T } from "../ui";
import { Thumbnail, fetchPng, save } from "./Images";
type Props = {
  t: T;
  items: Frame[];
  open: (b: Frame, a?: Frame, full?: boolean) => void;
  code: (frame: Frame) => void;
  fail: (e: unknown) => void;
};
export function Gallery({ t, items, open, code, fail }: Props) {
  const [width, resize] = useState(240);
  const [route, filter] = useState("");
  const [resolution, device] = useState("");
  const [stars, only] = useState(false);
  const [selected, pick] = useState<Frame[]>([]);
  const pair = selected.filter((frame) =>
    items.some((item) => item.id === frame.id),
  );
  const [menu, context] = useState<{ x: number; y: number; f: Frame }>();
  const key = (f: Frame) =>
    f.device + " · " + f.viewport + " @" + f.scale + "×" + (f.full ? " ↕" : "");
  const frames = items.filter(
    (f) =>
      (!route || f.route === route) &&
      (!resolution || key(f) === resolution) &&
      (!stars || f.fav),
  );
  const formatter = new Intl.DateTimeFormat(document.documentElement.lang, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const clock = new Intl.DateTimeFormat(document.documentElement.lang, {
    timeStyle: "medium",
    hourCycle: "h23",
  });
  const groups = new Map<string, Frame[]>();
  for (const f of frames) {
    const d = formatter.format(f.time);
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d)!.push(f);
  }
  useEffect(() => {
    const clear = () => context(undefined);
    window.addEventListener("click", clear);
    window.addEventListener("keydown", clear);
    return () => {
      window.removeEventListener("click", clear);
      window.removeEventListener("keydown", clear);
    };
  }, []);
  function favorite(f: Frame) {
    window.ark.run({ op: "favoriteFrame", id: f.id }).catch(fail);
  }
  function download(f: Frame) {
    fetchPng(f.hash).then(save).catch(fail);
  }
  function toggle(f: Frame) {
    pick((a) =>
      a.some((x) => x.id === f.id)
        ? a.filter((x) => x.id !== f.id)
        : [...a.slice(-1), f],
    );
  }
  return (
    <>
      <div className="vbar galTools">
        <select
          aria-label={t("Маршрут", "Route")}
          value={route}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">{t("Все маршруты", "All routes")}</option>
          {[...new Set(items.map((f) => f.route))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label={t("Разрешение", "Resolution")}
          value={resolution}
          onChange={(e) => device(e.target.value)}
        >
          <option value="">{t("Все профили", "All profiles")}</option>
          {[...new Set(items.map(key))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button
          title={t("Избранные кадры", "Favorite frames")}
          className={stars ? "current" : ""}
          onClick={() => only(!stars)}
        >
          <Star />
        </button>
        <input
          title={t("Размер карточек", "Card size")}
          type="range"
          min={155}
          max={450}
          value={width}
          onChange={(e) => resize(+e.target.value)}
        />
        <div className="spacer" />
        <span>{frames.length}</span>
        <button
          className="primary"
          disabled={pair.length !== 2}
          onClick={() => open(pair[1], pair[0])}
        >
          <Columns2 />
          {t("Сравнить", "Compare")} · {pair.length}/2
        </button>
      </div>
      <div
        className="gallery"
        onKeyDown={(e) => {
          if (
            !(e.target instanceof HTMLButtonElement) ||
            !e.target.matches(".photo")
          )
            return;
          const columns = getComputedStyle(
            e.target.closest(".photos")!,
          ).gridTemplateColumns.split(" ").length;
          const offset = (
            {
              ArrowLeft: -1,
              ArrowRight: 1,
              ArrowDown: columns,
              ArrowUp: -columns,
            } as Record<string, number>
          )[e.key];
          if (!offset) return;
          e.preventDefault();
          const cards = Array.from(
            e.currentTarget.querySelectorAll<HTMLButtonElement>(".photo"),
          );
          cards[cards.indexOf(e.target) + offset]?.focus();
        }}
      >
        {!frames.length && (
          <p>{t("Нет подходящих кадров", "No matching frames")}</p>
        )}
        {[...groups].map(([day, group]) => (
          <div key={day}>
            <h3>
              {day} <em>{group.length}</em>
            </h3>
            <div
              className="photos"
              style={{
                gridTemplateColumns:
                  "repeat(auto-fill,minmax(" + width + "px,1fr))",
              }}
            >
              {group.map((f) => {
                const index = pair.findIndex((g) => g.id === f.id);
                return (
                  <article
                    className={index >= 0 ? "chosen" : ""}
                    key={f.id}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      context({
                        x: Math.min(e.clientX, window.innerWidth - 275),
                        y: Math.min(e.clientY, window.innerHeight - 195),
                        f,
                      });
                    }}
                  >
                    <button
                      className="photo"
                      aria-label={"#" + f.shot + " " + f.route + " " + f.device}
                      onClick={() => open(f)}
                    >
                      <Thumbnail frame={f} />
                    </button>
                    <button
                      className="choose"
                      title={t("Выбрать для сравнения", "Select to compare")}
                      onClick={() => toggle(f)}
                    >
                      {index >= 0 ? "AB"[index] : <Columns2 />}
                    </button>
                    <button
                      className="heart"
                      title={t("В избранное", "Favorite")}
                      onClick={() => favorite(f)}
                    >
                      <Star fill={f.fav ? "#fbbf24" : "none"} />
                    </button>
                    <div>
                      <strong>
                        #{f.shot} · {clock.format(f.time)}
                      </strong>
                      <button
                        title={t("На весь экран", "Full screen")}
                        onClick={() => open(f, undefined, true)}
                      >
                        <Maximize2 />
                      </button>
                    </div>
                    <code>
                      {f.route} · {f.width}×{f.height}
                    </code>
                  </article>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {menu && (
        <div
          className="floating galleryMenu"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
        >
          <button onClick={() => open(menu.f, undefined, true)}>
            <Maximize2 />
            {t("На весь экран", "Full screen")}
          </button>
          <button onClick={() => code(menu.f)}>
            <Code2 />
            {t("Открыть точку", "Open snapshot")}
          </button>
          <button onClick={() => favorite(menu.f)}>
            <Star />
            {t("Избранное", "Favorite")}
          </button>
          <button onClick={() => download(menu.f)}>
            <Download />
            {t("Экспорт оригинала", "Export original")}
          </button>
        </div>
      )}
    </>
  );
}
