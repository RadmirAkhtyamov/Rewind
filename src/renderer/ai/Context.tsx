import { FileList } from "./Files";
import { useEffect, useState, useMemo, useRef } from "react";
import {
  PanelLeft,
  PanelRight,
  PanelBottom,
  RefreshCw,
  ShieldCheck,
  Maximize2,
  Minimize2,
  Network,
  Boxes,
  FileCode,
  History,
  Columns2,
  Workflow,
  FileText,
  ChartPie,
  Plus,
  Check,
  Save,
  Folder,
  LockKeyhole,
} from "lucide-react";
import type { Project, Shot } from "../../shared";
import {
  empty,
  unique,
  type Index,
  type Report,
  type Output,
  type Jump,
} from "../../ai/model";
import { scenarios } from "../../ai/scenarios";
import { Dialog, SearchInput, Switch } from "../ark";
import { useLocal, ResizablePanel } from "../ark/layout";
import { date, type T } from "../ui";
import { Library, Drafts, type Task } from "./Library";
import { Graph } from "./Graph";
import { Insights, HistoryView } from "./Insights";
import { Preview } from "./Preview";
import { Builder } from "./Builder";
const api = window.ark;
export function Context({
  project: p,
  projects,
  t,
  initial,
  timeline,
}: {
  project: Project;
  projects: Project[];
  t: T;
  initial: Jump;
  timeline: (n: number) => void;
}) {
  const en = t("ru", "en") === "en";
  const [task, set] = useState<Task>({
    from: { id: p.id, shot: initial.from || 0 },
    to: { id: p.id, shot: initial.shot || 0, commit: initial.commit },
    oldPath: initial.oldPath,
    files: initial.files || (initial.path ? [initial.path] : []),
    symbol: initial.symbol || "",
    depth: 1,
    omit: [],
    mode: "smart",
    budget: 32768,
    scenario: initial.scenario || 0,
    template: scenarios[initial.scenario || 0][en ? 3 : 2],
    instructions: initial.instructions || "",
    profile: "Codex",
    en,
  });
  const [tab, view] = useState(initial.tab ?? 3),
    [modal, show] = useState(""),
    [query, search] = useState(""),
    [all, files] = useState(false),
    [filter, kind] = useState(""),
    [limit, more] = useState(180);
  const [index, display] = useState<Index>(),
    [data, report] = useState<Report>(),
    [out, result] = useState<Output>(),
    [shots, list] = useState<Shot[]>([]),
    [custom, save] = useLocal<string[][]>("ai.templates", []);
  const [reload, retry] = useState(0),
    [busy, wait] = useState(true),
    [loading, working] = useState(false),
    [error, warn] = useState(""),
    [progress, tick] = useState([0, 0]),
    [options, configure] = useState(empty),
    [prefs, edit] = useState(empty);
  const [left, tree] = useState(innerWidth >= 1060),
    [right, builder] = useState(true),
    [bottom, rail] = useState(innerWidth >= 1060),
    [full, expand] = useState(false);
  const main = useRef<HTMLDivElement>(null),
    generation = useRef(0),
    rebuild = useRef(false),
    init = useRef(true);
  const path = task.files[0] || "",
    symbol = task.symbol;
  const map = useMemo(
      () => new Map(index?.units.map((x) => [x.path, x])),
      [index],
    ),
    unit = map.get(path);
  function patch(v: Partial<Task>) {
    warn("");
    generation.current++;
    result(undefined);
    set((x) => ({ ...x, ...v }));
    if (tab > 4) view(3);
  }
  function fail(e: unknown) {
    warn(
      String(e).includes("CANCEL")
        ? t("Индексация остановлена", "Indexing cancelled")
        : String(e).includes("OFF")
          ? t("Анализ проекта отключён", "Analysis disabled")
          : String(e).includes("LIMIT")
            ? t(
                "Превышено ограничение. Сократите выбор.",
                "Limit exceeded. Reduce selection.",
              )
            : t(
                "Данные недоступны или изменились. Обновите индекс.",
                "Data unavailable or changed. Refresh index.",
              ),
    );
  }
  useEffect(() => {
    const compact = matchMedia("(max-width:1059px)");
    const size = () => {
      tree(!compact.matches);
      rail(!compact.matches);
    };
    compact.addEventListener("change", size);
    const stop = api.progressAI((d, n) => tick([d, n]));
    let timer: ReturnType<typeof setTimeout>;
    const watch = api.watch((id) => {
      if (id === p.id) {
        clearTimeout(timer);
        timer = setTimeout(() => retry((n) => n + 1), 1100);
      }
    });
    const fs = () => expand(document.fullscreenElement === main.current);
    document.addEventListener("fullscreenchange", fs);
    return () => {
      compact.removeEventListener("change", size);
      stop();
      watch();
      clearTimeout(timer);
      document.removeEventListener("fullscreenchange", fs);
      void api.cancelAI();
    };
  }, [p.id]);
  useEffect(() => {
    if (initial.tab !== undefined) view(initial.tab);
  }, [initial]);
  useEffect(() => {
    let valid = true;
    wait(true);
    warn("");
    generation.current++;
    result(undefined);
    display(undefined);
    report(undefined);
    if (tab > 4) view(3);
    async function run() {
      const o = await api.ai({ op: "options", id: p.id });
      if (!valid) return;
      configure(o);
      edit(o);
      if (o.off) return;
      const h = await api.run({ op: "history", id: p.id });
      if (!valid) return;
      list(h);
      const idx = await api.ai({
        op: "index",
        ref: task.to,
        priority: path,
        force: rebuild.current,
      });
      if (!valid) return;
      rebuild.current = false;
      const u =
        idx.units.find((v) => v.path === path) ||
        idx.units.find((v) => v.entry && v.symbols.length) ||
        idx.units.find((v) => v.symbols.length) ||
        idx.units.find((v) => v.kind !== "asset");
      if (path && !idx.units.some((v) => v.path === path))
        warn(
          t(
            "Выбранный файл отсутствует или исключён. Показан другой файл.",
            "Selection missing or excluded. Showing another file.",
          ),
        );
      const first = init.current;
      init.current = false;
      set((prev) => ({
        ...prev,
        from:
          first && !initial.from
            ? { id: p.id, shot: h.at(-1)?.id || 0 }
            : prev.from,
        files: u
          ? [u.path, ...prev.files.slice(1).filter((n) => n !== u.path)]
          : [],
        symbol:
          u?.symbols.find((x) => x.name === prev.symbol)?.name ||
          u?.symbols[0]?.name ||
          "",
      }));
      display(idx);
    }
    run()
      .catch((e) => {
        if (valid) fail(e);
      })
      .finally(() => {
        if (valid) wait(false);
      });
    return () => {
      valid = false;
    };
  }, [p.id, task.to.shot, task.to.commit, reload]);
  useEffect(() => {
    if (!unit) return;
    let valid = true;
    report(undefined);
    const timer = setTimeout(() => {
      api
        .ai({ op: "report", selection: task })
        .then((v) => {
          if (valid) report(v);
        })
        .catch((e) => {
          if (valid) fail(e);
        });
    }, 100);
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [unit, symbol, task.from.id, task.from.shot, task.oldPath]);
  const select = (scenario: number) => {
    const template = [...scenarios, ...custom][scenario];
    patch({ scenario, template: template[task.en ? 3 : 2] });
    show("");
  };
  const add = (n: string) =>
    patch({
      files: unique([...task.files, n]),
      omit: task.omit.filter((x) => x !== n),
    });
  const go = (n: string, i: number, sym?: string) => {
    patch({
      files: unique([n, ...task.files.slice(1)]),
      symbol: sym ?? map.get(n)?.symbols[0]?.name ?? "",
      oldPath: undefined,
    });
    view(i);
  };
  const build = async () => {
    working(true);
    warn("");
    const n = ++generation.current;
    try {
      const output = await api.ai({ op: "build", selection: task });
      if (n === generation.current) {
        result(output);
        view(5);
      }
    } catch (e) {
      fail(e);
    } finally {
      working(false);
    }
  };
  const rows = useMemo(
    () =>
      [...map.values()]
        .filter(
          (x) =>
            !filter ||
            (filter === "issue" && (x.error || x.missing.length || x.cycle)) ||
            (filter === "entry" && x.entry) ||
            filter === x.kind,
        )
        .flatMap((u) =>
          (all ? [""] : u.symbols.map((x) => x.name)).map((name) => ({
            u,
            name,
          })),
        )
        .filter(({ u, name }) =>
          (u.path + " " + name).toLowerCase().includes(query.toLowerCase()),
        ),
    [map, filter, all, query],
  );
  const privacy = t("Конфиденциальность", "Privacy"),
    drafts = t("Черновики", "Drafts"),
    library = t("Библиотека сценариев", "Scenario library");
  function saveOptions() {
    api
      .ai({ op: "options", id: p.id, set: prefs })
      .then(() => {
        show("");
        retry((n) => n + 1);
      })
      .catch(fail);
  }
  const titles = [
    t("Код", "Code"),
    t("История", "History"),
    t("Сравнение", "Compare"),
    t("Связи", "Graph"),
    t("Влияние", "Impact"),
    t("Контекст", "Preview"),
    t("Бюджет", "Budget"),
  ];
  return (
    <div className="aiDesk">
      <div className="aiTop aiRow">
        <Network />
        <h2>AI Context</h2>
        <button
          title={t("Компоненты", "Components")}
          className={left ? "current" : ""}
          onClick={() => {
            tree(!left);
            if (!left && innerWidth < 1060) builder(false);
          }}
        >
          <PanelLeft />
        </button>
        <button
          title={t("Лента", "Timeline")}
          className={bottom ? "current" : ""}
          onClick={() => rail(!bottom)}
        >
          <PanelBottom />
        </button>
        <button
          title={t("Конструктор", "Builder")}
          className={right ? "current" : ""}
          onClick={() => {
            builder(!right);
            if (!right && innerWidth < 1060) tree(false);
          }}
        >
          <PanelRight />
        </button>
        <div className="spacer" />
        {busy ? (
          <button onClick={() => api.cancelAI()}>
            {t("Отмена", "Cancel")} {progress[0]}/{progress[1]}
          </button>
        ) : (
          !options.off && (
            <button
              className="aiReload"
              title={t("Перестроить индекс", "Rebuild index")}
              onClick={() => {
                rebuild.current = true;
                retry((n) => n + 1);
              }}
            >
              <RefreshCw />
              {index?.units.length} {t("файлов", "files")}
            </button>
          )
        )}
        <button
          title={privacy}
          className="aiPrivacy"
          onClick={() => {
            edit(options);
            show("privacy");
          }}
        >
          <ShieldCheck />
          {t("Локально", "Local")}
        </button>
        <button disabled={!unit} onClick={() => show("drafts")}>
          <Save />
          {drafts}
        </button>
      </div>
      {error && (
        <button className="error" onClick={() => warn("")}>
          {error}
        </button>
      )}
      {options.off ? (
        <div className="empty">
          <LockKeyhole />
          <h2>{t("Анализ отключён", "Analysis is off")}</h2>
          <button onClick={() => show("privacy")}>{privacy}</button>
        </div>
      ) : (
        <div className="aiBody">
          {left && (
            <ResizablePanel
              name="components"
              min={174}
              max={430}
              label={t("Индекс", "Index")}
            >
              <div className="aiRow aiHeading">
                <button
                  className={!all ? "current" : ""}
                  onClick={() => files(false)}
                >
                  {t("Компоненты", "Components")}
                </button>
                <button
                  className={all ? "current" : ""}
                  onClick={() => files(true)}
                >
                  {t("Файлы", "Files")}
                </button>
              </div>
              <SearchInput
                placeholder={t("Найти в проекте", "Search project")}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <select value={filter} onChange={(e) => kind(e.target.value)}>
                <option value="">
                  {t("Все", "All")} · {rows.length}
                </option>
                <option value="entry">
                  {t("Точки входа", "Entry points")}
                </option>
                <option value="issue">{t("Диагностика", "Diagnostics")}</option>
                {all &&
                  [
                    "component",
                    "style",
                    "type",
                    "asset",
                    "config",
                    "module",
                  ].map((k, i) => (
                    <option value={k} key={k}>
                      {
                        [
                          t("Компоненты", "Components"),
                          t("Стили", "Styles"),
                          t("Типы", "Types"),
                          t("Ресурсы", "Assets"),
                          t("Настройки", "Configs"),
                          t("Модули", "Modules"),
                        ][i]
                      }
                    </option>
                  ))}
              </select>
              <div className="aiScroll aiTree">
                {all ? (
                  <FileList
                    items={rows.slice(0, limit).map((x) => x.u)}
                    t={t}
                    choose={(n) => go(n, tab > 4 ? 0 : tab, "")}
                    selected={path}
                    pins={task.files}
                    pin={add}
                  />
                ) : (
                  rows.slice(0, limit).map(({ u, name }, i) => (
                    <div
                      key={i}
                      className={
                        "aiRow " +
                        (path === u.path && (!name || name === symbol)
                          ? "selected"
                          : "")
                      }
                    >
                      <button
                        title={u.path}
                        onClick={() => go(u.path, tab > 4 ? 3 : tab, name)}
                      >
                        {name ? <Boxes /> : <FileCode />}
                        <span>
                          <b>{name || u.path.split("/").at(-1)}</b>
                          <small>{u.error || u.path}</small>
                        </span>
                      </button>
                      <button
                        title={t("Закрепить", "Pin")}
                        disabled={task.files.includes(u.path)}
                        onClick={() => add(u.path)}
                      >
                        {task.files.includes(u.path) ? <Check /> : <Plus />}
                      </button>
                    </div>
                  ))
                )}
                {rows.length > limit && (
                  <button onClick={() => more(limit + 180)}>
                    + {t("Ещё", "More")}
                  </button>
                )}
                {!busy && !rows.length && (
                  <button
                    onClick={() => {
                      files(true);
                      kind("");
                      search("");
                    }}
                  >
                    <Folder />
                    {t("Все файлы", "All files")}
                  </button>
                )}
              </div>
              <div className="aiFoot">
                <small>
                  {busy
                    ? t("Индексация…", "Indexing…")
                    : index
                      ? t("Индекс готов", "Index ready")
                      : t("Нет индекса", "No index")}{" "}
                  · {index?.units.reduce((a, x) => a + x.symbols.length, 0)}
                </small>
                <small>{index?.stack.join(" · ")}</small>
              </div>
            </ResizablePanel>
          )}
          <div className="aiCenter">
            <div className="aiMain" ref={main}>
              <div className="aiRow aiModes">
                {[
                  FileCode,
                  History,
                  Columns2,
                  Network,
                  Workflow,
                  FileText,
                  ChartPie,
                ].map(
                  (Icon, i) =>
                    (i < 5 || out) && (
                      <button
                        key={i}
                        data-tab={i}
                        title={titles[i]}
                        className={tab === i ? "current" : ""}
                        onClick={() => view(i)}
                      >
                        <Icon />
                        <span>{titles[i]}</span>
                      </button>
                    ),
                )}
                <div className="spacer" />
                <button
                  title={t("Развернуть", "Expand")}
                  onClick={() =>
                    full
                      ? document.exitFullscreen()
                      : main.current?.requestFullscreen()
                  }
                >
                  {full ? <Minimize2 /> : <Maximize2 />}
                </button>
              </div>
              {unit ? (
                <>
                  <div className="aiRow aiPath">
                    <strong title={path}>{path}</strong>
                    <small>
                      {unit.lang.toUpperCase()} ·{" "}
                      {unit.error || unit.hash.slice(0, 8)}
                    </small>
                  </div>
                  {tab === 3 ? (
                    <Graph key={path} {...{ map, path, t, go, add, symbol }} />
                  ) : tab >= 5 && out ? (
                    <Preview
                      projects={projects}
                      selection={task}
                      t={t}
                      out={out}
                      limit={task.budget}
                      budget={tab === 6}
                    />
                  ) : data ? (
                    tab === 4 ? (
                      <Insights
                        {...{ unit, map, symbol, t, data }}
                        go={(n) => go(n, 3)}
                      />
                    ) : tab === 1 ? (
                      <HistoryView
                        {...{ t, data, timeline }}
                        assign={(shot, target, n, name) =>
                          patch(
                            target
                              ? {
                                  to: { id: p.id, shot },
                                  files: [n, ...task.files.slice(1)],
                                  symbol: name,
                                }
                              : { from: { id: p.id, shot }, oldPath: n },
                          )
                        }
                        match={(oldPath, shot) => {
                          patch({ oldPath, from: { id: p.id, shot } });
                          view(2);
                        }}
                      />
                    ) : (
                      <pre className="aiCode">
                        {(tab === 2 ? data.patch : data.b)
                          .split("\n")
                          .map((l, i) => (
                            <div
                              className={
                                tab === 2
                                  ? l.startsWith("+")
                                    ? "plusLine"
                                    : l.startsWith("-")
                                      ? "minusLine"
                                      : ""
                                  : ""
                              }
                              key={i}
                            >
                              <span className="aiLine">{i + 1}</span>
                              {l}
                            </div>
                          ))}
                      </pre>
                    )
                  ) : (
                    <div className="empty">…</div>
                  )}
                </>
              ) : (
                <div className="empty">
                  <Network />
                  <p>
                    {busy
                      ? t("Анализ проекта…", "Analyzing…")
                      : t("Нет доступного кода", "No available source")}
                  </p>
                </div>
              )}
            </div>
            {bottom && (
              <ResizablePanel
                name="versions"
                axis="y"
                reverse
                min={80}
                max={230}
                label={titles[1]}
              >
                <div className="aiRow">
                  <History />
                  <b>{t("История компонента", "Component history")}</b>
                  <small>{data?.history.length}</small>
                </div>
                <div className="aiRibbon">
                  {data?.history.map((v) => (
                    <button
                      key={v.shot}
                      className={v.shot === task.to.shot ? "current" : ""}
                      onClick={() => {
                        if (!v.path) {
                          view(1);
                          return;
                        }
                        patch({
                          to: { id: p.id, shot: v.shot },
                          files: [v.path, ...task.files.slice(1)],
                          symbol: v.name,
                        });
                      }}
                    >
                      <b>
                        #{v.shot} · {v.label || v.name}
                      </b>
                      <small>
                        {date(v.time)}　+{v.added} −{v.removed}
                      </small>
                    </button>
                  ))}
                </div>
              </ResizablePanel>
            )}
          </div>
          {right && (
            <ResizablePanel
              name="builder"
              min={240}
              max={490}
              reverse
              label="AI Context"
            >
              <Builder
                sourceLinks={
                  data?.sourceLinks
                    .filter(([, d]) => d <= task.depth)
                    .map(([n]) => n) ?? []
                }
                {...{
                  task,
                  patch,
                  t,
                  projects,
                  shots,
                  map,
                  build,
                  out,
                  custom,
                  select,
                }}
                modal={show}
                busy={loading || busy}
              />
            </ResizablePanel>
          )}
        </div>
      )}
      {modal && (
        <Dialog
          heading={
            modal === "library"
              ? library
              : modal === "privacy"
                ? privacy
                : drafts
          }
          t={t}
          close={() => show("")}
        >
          {modal === "privacy" ? (
            <div className="aiForm">
              <h3>{p.name}</h3>
              <div className="aiRow">
                <Switch
                  value={!prefs.off}
                  set={(v) => edit({ ...prefs, off: !v })}
                  label="AI Context"
                />
                AI Context
              </div>
              <p>
                {t(
                  "Анализ выполняется на устройстве. Файлы .env, ключи и служебные папки исключаются. Перед экспортом проверьте текст вручную.",
                  "Analysis runs on device. Environment files, keys and internal folders are excluded. Review text before export.",
                )}
              </p>
              <label>
                {t(
                  "Дополнительные исключения · по одному правилу .gitignore в строке",
                  "Extra exclusions · one .gitignore pattern per line",
                )}
              </label>
              <textarea
                rows={5}
                value={prefs.exclude}
                maxLength={8192}
                placeholder="private/**"
                onChange={(e) => edit({ ...prefs, exclude: e.target.value })}
              />
              <button className="primary" onClick={saveOptions}>
                {t("Сохранить", "Save")}
              </button>
            </div>
          ) : modal === "library" ? (
            <Library {...{ t, custom }} set={save} choose={select} />
          ) : (
            <Drafts
              id={p.id}
              t={t}
              task={task}
              load={(v) => {
                patch(v);
                show("");
                retry((n) => n + 1);
              }}
            />
          )}
        </Dialog>
      )}
    </div>
  );
}
