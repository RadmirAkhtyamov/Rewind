import { useEffect, useState } from "react";
import type { Project } from "../../shared";
import type { T } from "../ui";
import { Thumbnail } from "../visual/Images";
import { templates, preset, type Film, type Clip } from "./model";
export function Sources({
  id,
  projects,
  t,
  rev,
  film,
  set,
  fail,
}: {
  id: number;
  projects: Project[];
  t: T;
  rev: number;
  film: Film;
  set: (f: Film) => void;
  fail: (e: unknown) => void;
}) {
  const [src, pick] = useState(id),
    [frames, list] = useState<Clip[]>([]),
    [route, path] = useState(""),
    [device, profile] = useState(""),
    [tab, show] = useState(false),
    [missing, count] = useState(0),
    [start, from] = useState(""),
    [end, to] = useState("");
  const key = (f: Clip) => f.device + " " + f.width + "×" + f.height;
  useEffect(() => {
    let valid = true;
    Promise.all([
      window.ark.run({ op: "visual", id: src }),
      window.ark.run({ op: "history", id: src }),
    ])
      .then(([v, history]) => {
        if (!valid) return;
        const map = new Map(history.map((h) => [h.id, h]));
        const clips = v.frames.reverse().map((f) => {
          const h = map.get(f.shot)!;
          return {
            ...f,
            project: src,
            name: projects
              .find((p) => p.id === src)!
              .name.replace(/\S+@\S+|[A-Za-z]:[\\/].*/g, "…"),
            version: h.label?.match(/\bv?\d+\.\d+\.\d+\b/i)?.[0],
            date: h.time,
            day: Math.floor((h.time - history.at(-1)!.time) / 86400000) + 1,
            changes: h.changes,
            branch: h.gitBranch?.includes("@") ? "" : h.gitBranch || "",
            length: 0.6,
          };
        });
        list(clips);
        count(history.length - new Set(clips.map((c) => c.shot)).size);
      })
      .catch(fail);
    return () => {
      valid = false;
    };
  }, [src, rev]);
  const devices = [...new Set(frames.map(key))],
    routes = [...new Set(frames.map((c) => c.route))];
  const view = frames.filter(
    (c) =>
      c.route === (route || routes[0]) &&
      key(c) === (device || devices[0]) &&
      (!start || c.date >= Date.parse(start + "T00:00")) &&
      (!end || c.date <= Date.parse(end + "T23:59:59.999")),
  );
  return (
    <div className="source6">
      <div className="row6">
        {[t("Кадры", "Frames"), t("Шаблоны", "Templates")].map((x, i) => (
          <button
            key={i}
            className={+tab === i ? "current" : ""}
            onClick={() => show(!!i)}
          >
            {x}
          </button>
        ))}
      </div>
      {tab ? (
        templates.map((n, i) => {
          const s = preset(i);
          return (
            <button
              key={n}
              className={
                "preset6 " + (film.style.template === n ? "current" : "")
              }
              onClick={() => set({ ...film, style: s })}
            >
              <span
                style={{
                  background: s.bg
                    ? "linear-gradient(130deg," + s.color + "," + s.end + ")"
                    : s.color,
                }}
              >
                {film.clips[0] && <Thumbnail frame={film.clips[0]} />}
              </span>
              {n}
            </button>
          );
        })
      ) : (
        <>
          <select
            value={src}
            onChange={(e) => {
              pick(+e.target.value);
              list([]);
              path("");
              profile("");
            }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.family ? "↳ " : ""}
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={route || routes[0] || ""}
            onChange={(e) => path(e.target.value)}
          >
            {routes.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            id="device6"
            value={device || devices[0] || ""}
            onChange={(e) => profile(e.target.value)}
          >
            {devices.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <label>
            {t("С", "From")}
            <input
              type="date"
              value={start}
              onChange={(e) => from(e.target.value)}
            />
          </label>
          <label>
            {t("По", "To")}
            <input
              type="date"
              value={end}
              onChange={(e) => to(e.target.value)}
            />
          </label>
          {missing > 0 && (
            <small>
              {t("Точек без кадра", "Missing images")} · {missing}
            </small>
          )}
          <button
            id="assemble"
            disabled={!view.length}
            className="primary"
            onClick={() => set({ ...film, clips: view })}
          >
            {t("Собрать", "Assemble")} · {view.length}
          </button>
          {view.map((c) => (
            <button
              key={c.id}
              className="sourceClip"
              onClick={() => set({ ...film, clips: [...film.clips, c] })}
            >
              <Thumbnail frame={c} />
              <span>
                #{c.shot}
                <br />
                {new Date(c.date).toLocaleTimeString()}
              </span>
              ＋
            </button>
          ))}
        </>
      )}
    </div>
  );
}
