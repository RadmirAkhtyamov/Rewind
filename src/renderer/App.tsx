import { Context } from "./ai/Context";
import { RestoreContext } from "./ai/RestoreContext";
import type { Jump } from "../ai/model";
import { CommandPalette, Quick } from "./ark/Commands";
function relative(time: number) {
  const secs = Math.round((time - Date.now()) / 1000);
  const [unit, n] =
    Math.abs(secs) < 60
      ? (["second", 1] as const)
      : Math.abs(secs) < 3600
        ? (["minute", 60] as const)
        : Math.abs(secs) < 86400
          ? (["hour", 3600] as const)
          : (["day", 86400] as const);
  return new Intl.RelativeTimeFormat(document.documentElement.lang, {
    numeric: "auto",
  }).format(Math.round(secs / n), unit);
}
import { useEffect, useState } from "react";
import {
  CircleHelp,
  FolderKanban,
  Star,
  History,
  HardDrive,
  Settings2,
  Plus,
  Search,
  LayoutGrid,
  List,
  Folder,
  ShieldCheck,
  Check,
  ChevronRight,
  Clock3,
  X,
  Layers3,
} from "lucide-react";
import type { Request, State, Settings } from "../shared";
import { Artwork, Mark, Preferences, problem, size, date, type T } from "./ui";
import { Maintenance } from "./SnapshotTools";
import { Studio } from "./studio/Studio";
import { BackgroundExport } from "./studio/Export";
import { Bar, SnapshotDialog } from "./ark/Bar";
import { useOptions, stored, saveLocal, type View } from "./ark/layout";
import { GitHistory } from "./branches/GitHistory";
import { Manager } from "./branches/Manager";
import "./branches/branches.css";
import { Timeline } from "./Timeline";
import { Regression } from "./regression/Regression";
import { Overview, Tour } from "./Overview";
import { Thumbnail } from "./visual/Images";
const api = window.ark;
export function App() {
  const [menu, context] = useState<{ id: number; x: number; y: number }>(),
    [capture, configure] = useState(0);
  const [help, guide] = useState(false);
  const [state, set] = useState<State>();
  const [page, go] = useState(0);
  const [id, select] = useState(0);
  const [area, setArea] = useState(0),
    [view, setView] = useState<View>("diff");
  const { options, patch } = useOptions(state?.settings.theme);
  const [zen, focusMode] = useState(false),
    [force, showPanel] = useState(false);
  const [saving, shot] = useState<import("../shared").Project>(),
    [command, palette] = useState("");
  const [target, aim] = useState<Jump>({});
  useEffect(() => {
    function receive(event: Event) {
      const data = (event as CustomEvent<Jump & { project?: number }>).detail;
      if (data.project && data.project !== id) openProject(data.project);
      aim(data);
      setArea(6);
    }
    window.addEventListener("ark-analysis", receive);
    return () => window.removeEventListener("ark-analysis", receive);
  }, [id, options.resume]);
  function switchTo(v: View) {
    setArea(0);
    setView(v);
  }
  function section(n: number) {
    if (!n || n === 5) switchTo(n ? "timeline" : "diff");
    else {
      if (n === 6) aim({});
      setArea(n);
    }
  }
  function toggle(k: "left" | "right" | "bottom" | "focus") {
    if (k === "focus") return focusMode((v) => !v);
    focusMode(false);
    if (k === "right" && innerWidth < (view === "compare" ? 1480 : 1120)) {
      showPanel(!force);
      patch({ right: true });
      return;
    }
    patch({ [k]: !options[k] });
  }
  useEffect(() => {
    if (id) {
      saveLocal("last", id);
      saveLocal("view." + id, { area, view });
    }
  }, [id, area, view]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        if (document.fullscreenElement) void document.exitFullscreen();
        else if (zen) focusMode(false);
        else showPanel(false);
        return;
      }
      if (e.key === "F11") {
        e.preventDefault();
        void (document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen());
        return;
      }
      if (!e.ctrlKey) return;
      const p = state?.projects.find((p) => p.id === id);
      if (e.code === "KeyK" || (e.code === "KeyP" && p))
        palette(e.code === "KeyK" ? "all" : "files");
      else if (
        ["Equal", "Minus", "Digit0", "NumpadAdd", "NumpadSubtract"].includes(
          e.code,
        )
      )
        patch({
          zoom:
            e.code === "Digit0"
              ? 100
              : Math.max(
                  75,
                  Math.min(
                    150,
                    options.zoom + (/Equal|Add/.test(e.code) ? 5 : -5),
                  ),
                ),
        });
      else if (!p) return;
      else if (e.code === "KeyS" && (e.shiftKey || !area)) shot(p);
      else if (!area && e.code === "KeyB" && !e.shiftKey)
        toggle(e.altKey ? "right" : "left");
      else if (!area && e.code === "KeyJ") toggle("bottom");
      else if (!area && e.code === "KeyF" && e.shiftKey) toggle("focus");
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  });
  useEffect(() => {
    if (state && options.resume) {
      const last = stored("last", 0);
      if (state.projects.some((p) => !p.archived && p.id === last))
        openProject(last);
    }
  }, [!!state]);
  const [jump, focus] = useState(0);
  function openProject(key: number, shot = 0) {
    aim({});
    select(key);
    const prior = stored("view." + key, { area: 0, view: "diff" as View });
    focus(shot || (options.resume ? stored("point." + key, 0) : 0));
    setArea(!shot && options.resume ? prior.area : 0);
    setView(
      shot
        ? "diff"
        : options.resume
          ? prior.view
          : api.isDemo
            ? "timeline"
            : "diff",
    );
    focusMode(false);
    showPanel(false);
    fail("");
    void api.run({ op: "open", id: key }).catch(report);
  }
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!id || !event.altKey || document.querySelector("dialog[open]"))
        return;
      const i = [
        "Digit1",
        "Digit2",
        "Digit3",
        "Digit4",
        "Digit5",
        "Digit6",
      ].indexOf(event.code);
      if (i >= 0) {
        event.preventDefault();
        section(i === 5 ? 6 : i);
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [id]);
  const [q, query] = useState("");
  const [sort, order] = useState("recent");
  const [error, fail] = useState("");
  const [saved, flash] = useState(false);
  const [drag, hover] = useState(false);
  const [rev, refresh] = useState(0);
  const t: T = (a, b) => (state?.settings.lang === "en" ? b : a);
  useEffect(() => {
    const load = () =>
      api
        .run({ op: "list" })
        .then((data) => {
          set(data);
          refresh((n) => n + 1);
          document.documentElement.lang = data.settings.lang;
          if (api.isDemo) document.title = "Rewind · Demo";
          document.documentElement.dataset.theme = data.settings.theme;
        })
        .catch((e) => fail(String(e)));
    load();
    return api.updated(load);
  }, []);
  function report(e: unknown) {
    fail(problem(e, t));
  }
  if (!state) return <div className="empty">{error || "Rewind …"}</div>;
  const { projects, settings: s } = state;
  const project = projects.find((p) => p.id === id);
  const nav = [
    t("Проекты", "Projects"),
    t("Избранное", "Favorites"),
    t("Недавние", "Recent"),
    t("Хранилище", "Storage"),
    t("Настройки", "Settings"),
  ];
  const icons = [FolderKanban, Star, History, HardDrive, Settings2];
  function route(i: number) {
    go(i);
    select(0);
    section(0);
    focus(0);
    query("");
    order("recent");
    fail("");
  }
  function run(r: Request) {
    fail("");
    void api.run(r).catch(report);
  }
  async function add(path?: string) {
    if (api.isDemo) {
      fail(
        t(
          "Откройте основное окно для добавления проектов.",
          "Use the main window to add projects.",
        ),
      );
      return;
    }
    try {
      const dir = path || (await api.folder());
      if (dir) {
        const key = await api.run({ op: "add", path: dir });
        route(0);
        select(key);
      }
    } catch (e) {
      report(e);
    }
  }
  function save(value: Settings) {
    set((prev) => (prev ? { ...prev, settings: value } : prev));
    api
      .run({ op: "settings", value })
      .then(() => {
        flash(true);
        setTimeout(() => flash(false), 1600);
      })
      .catch(async (e) => {
        report(e);
        try {
          set(await api.run({ op: "list" }));
        } catch (err) {
          report(err);
        }
      });
  }
  const catalog = projects.filter((p) => !p.archived);
  const items = (page === 2 ? catalog.slice(0, 8) : catalog).filter(
    (p) =>
      !p.archived &&
      (page !== 1 || p.fav) &&
      [p.name, p.path, p.stack]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  if (sort === "name") items.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "time") items.sort((a, b) => (b.latest || 0) - (a.latest || 0));
  const addButton = (
    <button className="primary" onClick={() => add()}>
      <Plus />
      {t("Добавить проект", "Add project")}
    </button>
  );
  return (
    <div
      className={
        "shell" +
        (project ? " inProject" : "") +
        (zen && !area ? " zen" : "") +
        (force ? " forceRight" : "")
      }
      onDragOver={(e) => {
        e.preventDefault();
        hover(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) hover(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        hover(false);
        const file = e.dataTransfer.files[0];
        if (file) void add(api.path(file));
      }}
    >
      <aside>
        <div className="brand" title={api.isDemo ? "Rewind · Demo" : "Rewind"}>
          <Mark />
          <span>Rewind</span>
        </div>
        <small>{t("Рабочая область", "Workspace")}</small>
        {icons.map((Icon, i) => (
          <button
            key={i}
            title={nav[i]}
            aria-label={nav[i]}
            className={page === i ? "current" : ""}
            onClick={() => route(i)}
          >
            <Icon />
            <span>{nav[i]}</span>
            {i < 2 && (
              <em>
                {i === 0 ? catalog.length : catalog.filter((p) => p.fav).length}
              </em>
            )}
          </button>
        ))}
        <footer>
          <ShieldCheck />
          <span>
            {api.isDemo ? "Demo" : t("Локальное хранилище", "Local storage")}
          </span>
        </footer>
      </aside>
      <main>
        <header className={project ? "projectBar" : ""}>
          {project ? (
            <Bar
              {...{
                project,
                catalog,
                t,
                area,
                view,
                section,
                switchTo,
                openProject,
                route,
                options,
                patch,
                toggle,
                shot,
                palette,
              }}
            />
          ) : (
            <span>{nav[page]}</span>
          )}
          {(!project || area !== 3) && <BackgroundExport t={t} />}
          {saved && (
            <span className="ok">
              <Check />
              {t("Сохранено", "Saved")}
            </span>
          )}
          {page < 3 &&
            !project &&
            projects.length > 0 &&
            !api.isDemo &&
            addButton}
          {!project && (
            <button
              className="guide"
              title={t("Знакомство с приложением", "Quick tour")}
              onClick={() => guide(true)}
            >
              <CircleHelp />
            </button>
          )}
        </header>
        {saving && (
          <SnapshotDialog
            p={saving}
            t={t}
            close={() => shot(undefined)}
            report={report}
            done={() => {
              shot(undefined);
              window.dispatchEvent(new Event("ark-latest"));
              flash(true);
              setTimeout(() => flash(false), 1600);
            }}
          />
        )}
        {command && (
          <CommandPalette
            mode={command}
            {...{
              project,
              catalog,
              t,
              area,
              view,
              section,
              switchTo,
              openProject,
              route,
              options,
              patch,
              toggle,
              shot,
              palette,
              add,
              report,
              save,
              s,
            }}
          />
        )}
        {help && <Tour t={t} close={() => guide(false)} report={report} />}

        {error && (
          <button className="error" onClick={() => fail("")}>
            {error}
            <X />
          </button>
        )}
        {project && area === 7 ? (
          <Regression
            key={project.id}
            id={project.id}
            lang={s.lang}
            t={t}
            configure={() => {
              configure(project.id);
              switchTo("timeline");
            }}
          />
        ) : project && area === 6 ? (
          target.restore ? (
            <RestoreContext
              key={JSON.stringify(target.restore.origin)}
              initial={target.restore}
              projects={catalog}
              t={t}
              back={() => {
                openProject(project.id, target.restore!.origin.shot);
                switchTo("timeline");
              }}
            />
          ) : (
            <Context
              key={project.id}
              project={project}
              projects={catalog}
              initial={target}
              t={t}
              timeline={(n) => {
                openProject(project.id, n);
                switchTo("timeline");
              }}
            />
          )
        ) : project && area === 4 ? (
          <Overview
            p={project}
            t={t}
            select={section}
            open={openProject}
            report={report}
          />
        ) : project && area === 3 ? (
          <Studio key={id} id={id} projects={catalog} t={t} rev={rev} />
        ) : project && area === 1 ? (
          <GitHistory
            key={id}
            id={id}
            {...{ rev, t }}
            open={openProject}
            manager={() => section(2)}
          />
        ) : project && area === 2 ? (
          <Manager key={id} id={id} {...{ rev, t }} open={openProject} />
        ) : project ? (
          <Timeline
            initial={jump}
            capture={capture === id}
            configured={() => configure(0)}
            {...{ view, switchTo, options }}
            key={id + "-" + area}
            {...{ project, t, rev, run, report }}
            error={state.errors[id]}
          />
        ) : page === 4 ? (
          <Preferences
            projects={catalog}
            {...{ s, t, save, options, patch }}
            has={!!catalog.length}
            link={(i) => {
              if (i === -1) return route(3);
              openProject(catalog[0].id);
              section(i);
              if (i === 5) configure(catalog[0].id);
            }}
          />
        ) : page === 3 ? (
          <section className="prefs">
            <h3>{t("Использовано по лимиту", "Quota used")}</h3>
            <div className="quota">
              <span>
                {size(state.used)} / {size(s.quota * 1048576)}
              </span>
              <progress value={state.used} max={s.quota * 1048576} />
            </div>
            <p>
              {t(
                "База SQLite и журналы на диске",
                "SQLite and journals on disk",
              )}{" "}
              · {size(state.bytes)}
            </p>
            <code>{state.location}</code>
            <Maintenance projects={projects} t={t} />
            <h3>
              {t(
                "Уникальные данные внутри каждого проекта",
                "Unique content within each project",
              )}
            </h3>
            {projects.map((p) => (
              <label key={p.id} title={p.path}>
                {p.name}
                <code>{size(p.size)}</code>
              </label>
            ))}
          </section>
        ) : !projects.length && page === 0 ? (
          <div className="empty welcome">
            <Artwork />
            <h1>{t("Добавьте первый проект", "Add your first project")}</h1>
            <p>
              {t(
                "Перетащите папку сюда. Rewind сохранит историю кода на компьютере. Сравнивайте версии и возвращайте отдельные изменения.",
                "Drop a folder here. Rewind keeps your code history on this computer. Compare versions and restore individual changes.",
              )}
            </p>
            <div className="actions">
              {addButton}
              <button onClick={() => guide(true)}>
                {t("Как это работает", "How it works")} <ChevronRight />
              </button>
            </div>
            <div className="hint">
              {t("Git не требуется", "No Git required")}
            </div>
          </div>
        ) : (
          <section className="catalog">
            <div className="tools">
              <label className="search">
                <Search />
                <input
                  placeholder={t("Поиск проектов…", "Search projects…")}
                  value={q}
                  onChange={(e) => query(e.target.value)}
                />
              </label>
              <select value={sort} onChange={(e) => order(e.target.value)}>
                <option value="recent">
                  {t("По открытию", "Last opened")}
                </option>
                <option value="time">
                  {t("По изменению", "Last snapshot")}
                </option>
                <option value="name">{t("По имени", "Name")}</option>
              </select>
              <button
                title={t("Карточки", "Grid")}
                className={s.grid ? "current" : ""}
                onClick={() => save({ ...s, grid: true })}
              >
                <LayoutGrid />
              </button>
              <button
                title={t("Список", "List")}
                className={!s.grid ? "current" : ""}
                onClick={() => save({ ...s, grid: false })}
              >
                <List />
              </button>
            </div>
            {!items.length && (
              <p>{t("Нет подходящих проектов", "No matching projects")}</p>
            )}
            <div className={s.grid ? "grid" : "rows"}>
              {items.map((p) => (
                <article
                  key={p.id}
                  title={p.path}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    context({ id: p.id, x: e.clientX, y: e.clientY });
                  }}
                >
                  <Quick
                    p={p}
                    t={t}
                    go={(i) => {
                      openProject(p.id);
                      if (i >= 0) section(i);
                    }}
                    settings={() => {
                      openProject(p.id);
                      section(5);
                      configure(p.id);
                    }}
                    report={report}
                    shot={() => shot(p)}
                    at={menu?.id === p.id ? menu : undefined}
                    close={() => context(undefined)}
                  />
                  <button
                    className="card"
                    onClick={() => {
                      openProject(p.id);
                    }}
                  >
                    {s.grid && p.cover && <Thumbnail frame={p.cover} />}
                    <span className="title">
                      <Folder />
                      <b className="crumb" title={p.name}>
                        {p.name}
                      </b>
                    </span>
                    {!s.grid && <code title={p.path}>{p.path}</code>}
                    <span>
                      {p.stack || t("Локальная папка", "Local folder")}
                    </span>
                    <span className="stats">
                      <Layers3 />
                      {p.count}
                      <Clock3 />
                      <span title={p.latest ? date(p.latest) : ""}>
                        {p.latest ? relative(p.latest) : "—"}
                      </span>
                      {p.branch && (
                        <code
                          title={t(
                            "Ветка последней точки",
                            "Last snapshot branch",
                          )}
                        >
                          {p.branch}
                        </code>
                      )}
                    </span>
                    <span className="stats">
                      <i
                        className={
                          p.restore?.pending || state.errors[p.id]
                            ? "bad"
                            : p.active
                              ? "live"
                              : ""
                        }
                      />
                      {p.restore?.pending
                        ? t("Прервано восстановление", "Restore interrupted")
                        : state.errors[p.id]
                          ? t("Ошибка", "Error")
                          : p.active
                            ? t("Отслеживается", "Tracking")
                            : t("Пауза", "Paused")}
                      <em>{size(p.size)}</em>
                    </span>
                  </button>
                  <button
                    className="star"
                    title={nav[1]}
                    onClick={() => run({ op: "fav", id: p.id })}
                  >
                    <Star fill={p.fav ? "#fbbf24" : "none"} />
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
      {drag && (
        <div className="drop">
          <Folder />
          {t("Отпустите папку проекта", "Drop project folder")}
        </div>
      )}
    </div>
  );
}
