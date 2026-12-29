import { context } from "./ai/open";
import { Explorer } from "./ark/Explorer";
import { Inspector } from "./ark/Inspector";
import { Source, Tabs, type Tab } from "./ark/Tabs";
import {
  ResizablePanel,
  saveLocal,
  stored,
  useLocal,
  type View,
  type Options,
} from "./ark/layout";
import { DropdownMenu, Toast } from "./ark";
import type { Repository } from "../workspace";
import type { Frame } from "../visual";
import { useEffect, useState } from "react";
import { FileHistory } from "./SnapshotTools";
import { VisualHistory } from "./visual/VisualHistory";
import { Ellipsis, Undo2, RotateCcw } from "lucide-react";
import { Reel } from "./Reel";
import { Compare } from "./Compare";
import { FileTree } from "./FileTree";
import { RestoreDialog, type Intent } from "./RestoreDialog";
import type { Request, Project, Shot, Change } from "../shared";
import { problem, type T } from "./ui";
const api = window.ark;
type Props = {
  project: Project;
  initial?: number;
  capture: boolean;
  configured: () => void;
  view: View;
  switchTo: (v: View) => void;
  options: Options;
  t: T;
  rev: number;
  run: (r: Request) => void;
  report: (e: unknown) => void;
  error?: string;
};
export function Timeline({
  project: p,
  t,
  rev,
  run,
  report,
  error,
  initial,
  view,
  switchTo,
  options,
  capture,
  configured,
}: Props) {
  const visual = view !== "diff" && view !== "code";
  const [repo, repos] = useState<Repository>();
  const [frame, image] = useState<Frame>();
  const [gap, bridge] = useState(0),
    [gapFiles, setGapFiles] = useState<Change[]>([]);
  const [diskRev, changed] = useState(0);
  const [disk, live] = useState(
    () =>
      options.resume &&
      view === "code" &&
      stored<boolean>("disk." + p.id, false),
  );
  useEffect(() => {
    if (view === "code") saveLocal("disk." + p.id, disk);
    else if (disk) live(false);
  }, [disk, view]);
  useEffect(() => {
    if (disk)
      return api.watch((id) => {
        if (id === p.id) changed((n) => n + 1);
      });
  }, [disk, p.id]);
  const [name, read] = useLocal("file." + p.id, "");
  const [history, past] = useState(""),
    [request, ask] = useState("");
  useEffect(() => {
    let valid = true;
    if (options.git)
      api
        .run({ op: "repo", id: p.id, limit: 100 })
        .then((r) => {
          if (valid) repos(r);
        })
        .catch(() => {});
    else repos(undefined);
    return () => {
      valid = false;
    };
  }, [p.id, rev, options.git]);
  const [shots, set] = useState<Shot[]>([]);
  const [id, pick] = useState(initial || 0);
  const [base, compare] = useState(-1);
  const [files, list] = useState<Change[]>([]);
  const [path, choose] = useState("");
  const [codes, show] = useState<string[]>([]);
  const [loaded, mark] = useState(false);
  const [fetching, pending] = useState(false);
  const [message, warn] = useState("");
  const [filter, search] = useState("");
  const [limit, extend] = useState(200);
  const filtered = files.filter((f) =>
    f.path.toLowerCase().includes(filter.toLowerCase()),
  );
  const [checked, check] = useState<string[]>([]);
  const [left, side] = useState(false);
  const [intent, dialog] = useState<Intent>();
  function open(r: Intent) {
    play(false);
    dialog(r);
  }
  function restore(shot: number, paths?: string[]) {
    open({ op: "plan", id: p.id, shot, paths });
  }
  function toggle(name: string) {
    check((a) =>
      a.includes(name) ? a.filter((n) => n !== name) : [...a, name],
    );
  }
  const [playing, play] = useState(false);
  const [dest, output] = useState("");
  async function copy(only?: string) {
    try {
      const parent = await api.folder();
      if (parent) {
        wait(true);
        output(
          t("Копия сохранена", "Copy saved") +
            " · " +
            (await api.run({ op: "export", id: source, parent, only })),
        );
      }
    } catch (e) {
      report(e);
    } finally {
      wait(false);
    }
  }
  const [busy, wait] = useState(false);
  const index = Math.max(
    0,
    shots.findIndex((s) => s.id === id),
  );
  const shot = shots[index];
  const from = base === -1 ? shots[index + 1]?.id || 0 : base;
  const to = shot?.id || 0;
  const source = left && from && from !== to ? from : to;
  const file = filtered.find((f) => f.path === path) || filtered[0];
  useEffect(() => {
    let live = true;
    api
      .run({ op: "history", id: p.id })
      .then((a) => {
        if (live) {
          set(a);
          mark(true);
          if (base > 0 && !a.some((s) => s.id === base)) compare(-1);
        }
      })
      .catch((e) => {
        if (live) report(e);
      });
    return () => {
      live = false;
    };
  }, [rev]);
  useEffect(() => {
    let valid = true;
    pending(Boolean(to));
    if (to)
      api
        .run({ op: "changes", from, to })
        .then((a) => {
          if (valid) {
            list(a);
            if (path && a.findIndex((f) => f.path === path) >= limit)
              search(path);
          }
        })
        .catch((e) => {
          if (valid) report(e);
        })
        .finally(() => {
          if (valid) pending(false);
        });
    check([]);
    list([]);
    if (!from || from === to) side(false);
    return () => {
      valid = false;
    };
  }, [from, to]);
  useEffect(() => {
    let valid = true;
    show([]);
    warn("");
    if (file && view === "diff")
      Promise.all(
        [from, to].map((id) => api.run({ op: "read", id, path: file.path })),
      )
        .then((c) => {
          if (valid) show(c);
        })
        .catch((e) => {
          if (valid) warn(problem(e, t));
        });
    return () => {
      valid = false;
    };
  }, [from, to, file?.path, view]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (visual || document.querySelector("dialog[open]") || !e.ctrlKey)
        return;
      if (
        e.code === "KeyZ" &&
        p.restore &&
        !(e.target as HTMLElement).matches("input,textarea")
      ) {
        e.preventDefault();
        open({ op: "undo", id: p.id });
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [p, visual]);
  useEffect(() => {
    if (to) saveLocal("point." + p.id, to);
  }, [to]);
  useEffect(() => {
    play(false);
    if (!visual) {
      image(undefined);
      bridge(0);
    }
  }, [view]);
  function point(n: number) {
    pick(n);
    live(false);
  }
  function jump(n: number, path: string) {
    point(n);
    compare(-1);
    choose(path);
    read(path);
    search("");
    switchTo("diff");
  }
  function browse(path: string, a: "history" | "restore" | "code" | "diff") {
    play(false);
    if (a === "history" || a === "restore") {
      past(path);
      ask(a);
      return;
    }
    read(path);
    if (a === "code") {
      if (!shot) live(true);
      switchTo("code");
    } else if (files.some((f) => f.path === path)) {
      choose(path);
      search("");
      switchTo("diff");
    } else {
      past(path);
      ask("history");
    }
  }
  useEffect(() => {
    const latest = () => point(0);
    const file = (e: Event) => {
      live(true);
      browse((e as CustomEvent<string>).detail, "code");
    };
    const select = (e: Event) => point((e as CustomEvent<number>).detail);
    window.addEventListener("ark-latest", latest);
    window.addEventListener("ark-file", file);
    window.addEventListener("ark-point", select);
    return () => {
      window.removeEventListener("ark-latest", latest);
      window.removeEventListener("ark-file", file);
      window.removeEventListener("ark-point", select);
    };
  });
  const valid = file && file.kind !== (left && source !== to ? "+" : "-");
  // A file preview must never inherit the selection from a hidden diff.
  const paths =
    view === "code"
      ? name
        ? [name]
        : []
      : view === "diff"
        ? checked.length
          ? checked
          : valid
            ? [file.path]
            : []
        : [];

  useEffect(() => {
    check([]);
    side(false);
  }, [view]);
  const active: Tab = {
    view,
    name: view === "code" ? name : "",
    disk: view === "code" && disk,
    shot: to,
  };
  function tab(x: Tab) {
    pick(x.shot);
    live(x.disk);
    if (x.name) read(x.name);
    switchTo(x.view);
  }
  const actions = (
    <DropdownMenu
      className="restoreMenu"
      title={t("Восстановить версию", "Restore version")}
      icon={
        <>
          <RotateCcw />
          {t("Восстановить версию", "Restore version")}
        </>
      }
    >
      <select
        aria-label={t("Источник восстановления", "Restore source")}
        value={source}
        onChange={(e) => {
          side(+e.target.value !== to);
          check([]);
        }}
      >
        <option value={to}>
          {t("Из", "From")} #{to}
        </option>
        {!!from && from !== to && (
          <option value={from}>
            {t("Из", "From")} #{from}
          </option>
        )}
      </select>
      {!visual && (
        <button
          className="restoreAction"
          title={
            t(
              "Проверить изменения перед восстановлением из точки ",
              "Preview before restoring from snapshot ",
            ) +
            "#" +
            source
          }
          disabled={!paths.length || !!p.restore?.pending}
          onClick={() => restore(source, paths)}
        >
          <RotateCcw />
          {t("Восстановить", "Restore")} ·{" "}
          {view === "code" ? name : paths.length}
        </button>
      )}
      <button disabled={!!p.restore?.pending} onClick={() => restore(source)}>
        {t("Всю версию", "Full version")}
      </button>

      {!visual && (
        <button
          disabled={busy || !paths.length || paths.length > 1}
          onClick={() => copy(paths[0])}
        >
          {t("Файл в новую папку", "File to new folder")}
        </button>
      )}
      <button disabled={busy} onClick={() => copy()}>
        {t("Версия в новую папку", "Version to new folder")}
      </button>
    </DropdownMenu>
  );
  useEffect(() => {
    const send = () =>
      context({
        path: view === "code" ? name : view === "diff" ? file?.path : undefined,
        shot: disk ? 0 : to,
        from: gap || from,
        tab: view === "diff" ? 2 : 3,
      });
    window.addEventListener("ark-current", send);
    return () => window.removeEventListener("ark-current", send);
  }, [view, name, file?.path, disk, to, gap, from]);
  const tabs = <Tabs t={t} project={p.id} active={active} open={tab} />;
  return (
    <section className="timeline">
      {dest && <Toast text={dest} close={() => output("")} />}
      {error && <div className="error">{problem(error, t)}</div>}
      {p.restore && (
        <button
          className={p.restore.pending ? "minus" : ""}
          title="Ctrl+Z"
          onClick={() => open({ op: "undo", id: p.id })}
        >
          <Undo2 />
          {p.restore.pending
            ? t("Прервано · откатить", "Interrupted · roll back")
            : t("Отменить возврат", "Undo restore")}
        </button>
      )}

      <div
        className={
          "desk" +
          (options.mirror ? " mirror" : "") +
          (!options.bottom ? " noRail" : "")
        }
      >
        {options.left && (
          <ResizablePanel
            name="left"
            label={t("Проект", "Project")}
            min={176}
            max={530}
            reverse={options.mirror}
          >
            {view === "diff" && shot ? (
              <>
                <div className="treeHead">
                  <b>{t("Изменения", "Changes")}</b>
                  <button
                    title={t("Проект", "Project")}
                    onClick={() => switchTo("code")}
                  >
                    <Ellipsis />
                  </button>
                </div>{" "}
                <div className="files">
                  <div className="strip">
                    {t("Файлы", "Files")} · {files.length}{" "}
                    <span className="ok">
                      +{files.filter((f) => f.kind === "+").length}
                    </span>{" "}
                    ~{files.filter((f) => f.kind === "~").length}{" "}
                    <span className="minus">
                      −{files.filter((f) => f.kind === "-").length}
                    </span>
                  </div>
                  {(files.length > 12 || filter) && (
                    <input
                      className="fileSearch"
                      placeholder={t("Поиск файла", "Find file")}
                      value={filter}
                      onChange={(e) => {
                        search(e.target.value);
                        extend(200);
                      }}
                    />
                  )}
                  <FileTree
                    files={filtered.slice(0, limit)}
                    current={file}
                    choose={choose}
                    t={t}
                    checked={checked}
                    toggle={toggle}
                    left={left && source !== to}
                    restore={(path) => restore(source, [path])}
                  />
                  {filtered.length > limit && (
                    <button onClick={() => extend(limit + 200)}>
                      {t("Ещё", "More")} · {filtered.length - limit}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <Explorer
                p={p}
                t={t}
                shot={to}
                rev={rev + diskRev}
                path={view === "code" ? name : file?.path || ""}
                files={files}
                repo={repo}
                hidden={options.hidden}
                open={browse}
                report={report}
                disk={disk || !shot}
                live={(v) => {
                  live(v);
                  if (v && visual) switchTo("code");
                }}
              />
            )}
            <button
              className="tracking"
              onClick={() => run({ op: "active", id: p.id })}
              title={
                p.active
                  ? t("Приостановить", "Pause tracking")
                  : t("Продолжить", "Resume tracking")
              }
            >
              <i className={p.active ? "live" : ""} />
              {p.active
                ? t("Отслеживается", "Tracking")
                : t("Продолжить", "Resume tracking")}
            </button>
          </ResizablePanel>
        )}
        <div className={"deskRight mode-" + view}>
          {tabs}
          {visual ? (
            <VisualHistory
              openFile={(path) => browse(path, "code")}
              commits={repo?.commits}
              project={p.id}
              {...{
                rev,
                shots,
                shot,
                base,
                compare,
                files,
                t,
                view,
                capture,
                configured,
              }}
              change={switchTo}
              onFrame={image}
              gapFiles={setGapFiles}
              gapChanged={bridge}
              choose={point}
              code={() => switchTo("diff")}
              pin={(id) => run({ op: "pin", id })}
              restore={(n) => restore(n)}
              fail={report}
            />
          ) : (
            <>
              <div className="canvas">
                {view === "code" ? (
                  name ? (
                    <>
                      <div className="strip">
                        <button disabled={!shot} onClick={() => live(!disk)}>
                          {disk
                            ? t("К точке", "To snapshot") + " #" + to
                            : t("Рабочая папка", "Working tree")}
                        </button>
                        <FileHistory
                          id={p.id}
                          path={name}
                          t={t}
                          pause={() => play(false)}
                          jump={jump}
                        />
                        <button onClick={() => browse(name, "diff")}>
                          {t("Изменения", "Changes")}
                        </button>
                      </div>
                      <Source
                        id={p.id}
                        t={t}
                        shot={disk ? 0 : to}
                        path={name}
                        rev={rev + diskRev}
                      />
                    </>
                  ) : (
                    <div className="empty">
                      {t(
                        "Выберите файл в дереве или нажмите Ctrl+P",
                        "Select a file or press Ctrl+P",
                      )}
                    </div>
                  )
                ) : !shot ? (
                  <div className="empty">
                    {loaded
                      ? t("Нет контрольных точек", "No snapshots yet")
                      : "…"}
                  </div>
                ) : (
                  <div className="viewer">
                    <div className="strip">
                      <code title={file?.path}>{file?.path || "—"}</code>
                      <FileHistory
                        id={p.id}
                        path={file?.path}
                        t={t}
                        pause={() => play(false)}
                        jump={(id, path) => {
                          pick(id);
                          compare(-1);
                          choose(path);
                          search("");
                        }}
                      />
                    </div>
                    {message ? (
                      <p className="notice">{message}</p>
                    ) : !file ? (
                      <p className="notice">
                        {fetching
                          ? t("Сравниваем версии…", "Comparing versions…")
                          : filter
                            ? t("Поиск не дал результатов", "No matching files")
                            : t("Нет изменений", "No changes")}
                      </p>
                    ) : codes.length === 2 ? (
                      <Compare
                        pair={codes}
                        t={t}
                        path={file.path}
                        labels={[
                          from ? "#" + from : t("Пусто", "Empty"),
                          "#" + to,
                        ]}
                      />
                    ) : (
                      <p>…</p>
                    )}
                  </div>
                )}
              </div>
              {shot && (
                <Reel
                  commits={repo?.commits}
                  {...{ shots, base, compare, t, playing, play }}
                  id={to}
                  choose={point}
                  pin={(id) => run({ op: "pin", id })}
                  restore={(shot) => restore(shot)}
                />
              )}
            </>
          )}
          {options.right && shot && view !== "gallery" && (
            <ResizablePanel
              name="right"
              min={245}
              max={580}
              reverse
              label={t("Инспектор", "Inspector")}
            >
              <Inspector
                t={t}
                p={p}
                s={shot}
                from={gap || from}
                files={gap ? gapFiles : files}
                path={view === "code" ? name : ""}
                disk={disk}
                repo={repo}
                frame={visual && frame?.shot === to ? frame : undefined}
                restore={actions}
                history={(name) => browse(name, "history")}
                select={(path) => {
                  if (gap) compare(gap);
                  choose(path);
                  search("");
                  switchTo("diff");
                }}
                jump={(n) => jump(n, name)}
                pause={() => play(false)}
                fail={report}
              />
            </ResizablePanel>
          )}
        </div>
      </div>
      {history && (
        <FileHistory
          id={p.id}
          path={history}
          t={t}
          pause={() => play(false)}
          jump={(n, path) => {
            if (request === "restore") restore(n, [path]);
            else jump(n, path);
          }}
          autoClose={() => past("")}
          restore={request === "restore"}
        />
      )}
      {intent && (
        <RestoreDialog
          request={intent}
          target={p.name}
          t={t}
          close={() => dialog(undefined)}
          done={() => {
            dialog(undefined);
            output(t("Операция завершена", "Operation complete"));
            pick(0);
            compare(-1);
            search("");
            check([]);
            side(false);
          }}
        />
      )}
    </section>
  );
}
