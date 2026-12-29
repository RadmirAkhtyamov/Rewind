import { context } from "../ai/open";
import { useEffect, useLayoutEffect, useState, useRef, useMemo } from "react";
import {
  Command,
  Folder,
  FileCode,
  History,
  FileSearch,
  Columns2,
  Images,
  Aperture,
  MousePointer2,
  GitBranch,
  Boxes,
  Clapperboard,
  LayoutDashboard,
  Scan,
  FolderPlus,
  Folders,
  SunMoon,
  Network,
  Workflow,
} from "lucide-react";
import type { Shot, Settings, Project } from "../../shared";
import type { Navigation } from "./Bar";
import {
  Dialog,
  SearchInput,
  ContextMenu,
  DropdownMenu,
  type Point,
} from "./index";
import {
  Ellipsis,
  FolderOpen,
  Film,
  Camera,
  Settings2,
  CodeXml,
  ArrowUpRight,
} from "lucide-react";
import { type T, date } from "../ui";
import { saveLocal, useLocal } from "./layout";
const icons: Record<string, typeof Command> = {
  save: Camera,
  find: FileSearch,
  timeline: Film,
  diff: Columns2,
  gallery: Images,
  capture: Aperture,
  picker: MousePointer2,
  git: GitBranch,
  variant: Boxes,
  studio: Clapperboard,
  overview: LayoutDashboard,
  zen: Scan,
  add: FolderPlus,
  projects: Folders,
  settings: Settings2,
  theme: SunMoon,
  ai: Network,
  impact: Workflow,
};
type Item = {
  key: string;
  label: string;
  action: () => void;
  hint?: string;
  kind?: string;
};
function score(text: string, q: string) {
  if (!q) return 0;
  text = text.toLowerCase();
  if (text.includes(q)) return text.indexOf(q);
  let at = -1;
  for (const c of q) {
    at = text.indexOf(c, at + 1);
    if (at === -1) return Infinity;
  }
  return 100 + at;
}
export function CommandPalette({
  t,
  catalog,
  project,
  section,
  area,
  route,
  switchTo,
  openProject,
  shot,
  palette,
  toggle,
  mode,
  s,
  save,
  report,
  add,
}: Navigation & {
  mode: string;
  s: Settings;
  save: (s: Settings) => void;
  report: (e: unknown) => void;
  add: () => void;
}) {
  const [q, query] = useState(""),
    [index, select] = useState(0),
    [only, filesOnly] = useState(mode === "files");
  const [recent, remember] = useLocal<string[]>("commands", []);
  const [files, list] = useState<string[]>([]),
    [shots, set] = useState<Shot[]>([]),
    [loading, wait] = useState(!!project);
  const ref = useRef<HTMLButtonElement>(null);
  const id = project?.id;
  useEffect(() => {
    if (!id) return;
    let valid = true;
    window.ark
      .run({ op: "history", id })
      .then((r) => {
        if (valid) set(r);
      })
      .catch(report);
    window.ark
      .run({ op: "tree", id, shot: 0, dir: "", deep: true })
      .then((r) => {
        if (valid) list(r.map((f) => f.path));
      })
      .catch(report)
      .finally(() => {
        if (valid) wait(false);
      });
    return () => {
      valid = false;
    };
  }, [id]);
  function after(selector: string, fn: (el: HTMLElement) => void) {
    let tries = 0;
    const tick = () => {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) fn(el);
      else if (++tries < 160) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  const items = useMemo(() => {
    const all: Item[] = [];
    const cmd = (
      key: string,
      label: string,
      action: () => void,
      hint?: string,
    ) => all.push({ key, label, action, hint });
    if (!only) {
      if (project) {
        cmd(
          "save",
          t("Сохранить точку", "Save snapshot"),
          () => shot(project),
          "Ctrl+Shift+S",
        );
        cmd(
          "find",
          t("Найти файл", "Find file"),
          () => filesOnly(true),
          "Ctrl+P",
        );
        cmd("timeline", t("Открыть ленту", "Open timeline"), () =>
          switchTo("timeline"),
        );
        cmd(
          "diff",
          t("Сравнить версии кода", "Compare code"),
          () => switchTo("diff"),
          "Alt+1",
        );
        cmd("gallery", t("Галерея", "Gallery"), () => switchTo("gallery"));
        cmd(
          "picker",
          t("Выбрать элемент", "Select Element"),
          () => {
            switchTo("timeline");
            after(".pickToggle", (el) => {
              if (el.getAttribute("aria-pressed") !== "true") el.click();
            });
          },
          "Ctrl+Shift+C",
        );
        cmd("capture", t("Настройки захвата", "Capture settings"), () => {
          switchTo("timeline");
          after(".vnav .capturePrefs", (el) => el.click());
        });
        cmd(
          "ai",
          "AI Context",
          () =>
            area ? section(6) : window.dispatchEvent(new Event("ark-current")),
          "Alt+6",
        );
        cmd("impact", t("Анализ влияния", "Impact analysis"), () =>
          context({ tab: 4 }),
        );
        cmd("git", "Git", () => section(1), "Alt+2");
        cmd(
          "variant",
          t("Создать вариант", "Create variant"),
          () => {
            section(2);
            after(".createVariant", (el) => el.click());
          },
          "Ctrl+Shift+N",
        );
        cmd("studio", "Timelapse Studio", () => section(3), "Alt+4");
        cmd(
          "overview",
          t("Обзор проекта", "Project overview"),
          () => section(4),
          "Alt+5",
        );
        cmd(
          "zen",
          t("Режим фокусировки", "Focus mode"),
          () => {
            if (area) section(0);
            toggle("focus");
          },
          "Ctrl+Shift+F",
        );
      }
      if (!window.ark.isDemo)
        cmd("add", t("Добавить проект", "Add project"), add);
      cmd("projects", t("Все проекты", "Projects"), () => route(0));
      cmd("settings", t("Настройки", "Settings"), () => route(4));
      cmd("theme", t("Переключить тему", "Toggle theme"), () =>
        save({
          ...s,
          theme:
            document.documentElement.dataset.ark === "light" ? "dark" : "light",
        }),
      );
      for (const p of catalog)
        all.push({
          key: "p" + p.id,
          label: p.name,
          action: () => openProject(p.id),
          kind: "p",
        });
      for (const a of shots)
        all.push({
          key: "s" + a.id,
          label: "#" + a.id + " · " + (a.label || date(a.time)),
          kind: "s",
          action: () => {
            switchTo("timeline");
            after(".desk", () =>
              window.dispatchEvent(
                new CustomEvent("ark-point", { detail: a.id }),
              ),
            );
          },
        });
    }
    for (const name of files)
      all.push({
        key: "f" + id + name,
        label: name,
        kind: "f",
        action: () => {
          switchTo("code");
          after(".desk", () =>
            window.dispatchEvent(new CustomEvent("ark-file", { detail: name })),
          );
        },
      });
    return all;
  }, [files, shots, only]);
  const result = useMemo(() => {
    const term = q.trim().toLowerCase();
    return items
      .map((x) => ({
        x,
        n: term
          ? score(x.label, term)
          : recent.includes(x.key)
            ? recent.indexOf(x.key) - 20
            : 0,
      }))
      .filter((a) => a.n < Infinity)
      .sort((a, b) => a.n - b.n)
      .slice(0, 100)
      .map((a) => a.x);
  }, [items, q, recent]);
  useLayoutEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [index, result]);
  const close = () => palette("");
  const run = (item?: Item) => {
    if (!item) return;
    if (item.key === "find") {
      query("");
      select(0);
      filesOnly(true);
      return;
    }
    const history = [item.key, ...recent.filter((k) => k !== item.key)].slice(
      0,
      10,
    );
    remember(history);
    saveLocal("commands", history);
    close();
    item.action();
  };
  return (
    <Dialog
      t={t}
      close={close}
      heading={only ? t("Найти файл", "Find file") : t("Команды", "Commands")}
    >
      <div className="commands">
        <SearchInput
          autoFocus
          placeholder={
            only
              ? t("Файлы на диске", "Working files")
              : t(
                  "Команда, проект, файл или точка…",
                  "Command, project, file or snapshot…",
                )
          }
          value={q}
          onChange={(e) => {
            query(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") run(result[index]);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              select(
                (index + (e.key === "ArrowDown" ? 1 : -1) + result.length) %
                  (result.length || 1),
              );
            }
          }}
        />
        <div>
          {result.map((item, i) => {
            const Icon =
              item.kind === "p"
                ? Folder
                : item.kind === "f"
                  ? FileCode
                  : item.kind === "s"
                    ? History
                    : (icons[item.key] ?? Command);
            return (
              <button
                key={item.key}
                ref={i === index ? ref : null}
                className={index === i ? "current" : ""}
                onClick={() => run(item)}
              >
                <Icon />
                <span>{item.label}</span>
                {item.hint && (
                  <span className="keys">
                    {item.hint.split("+").map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </span>
                )}
              </button>
            );
          })}
          {!result.length && (
            <p>{loading ? "…" : t("Ничего не найдено", "No matches")}</p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
export function Quick({
  p,
  t,
  go,
  shot,
  settings,
  report,
  at,
  close,
}: {
  p: Project;
  t: T;
  go: (area: number) => void;
  shot: () => void;
  settings: () => void;
  report: (e: unknown) => void;
  at?: Point;
  close: () => void;
}) {
  const items = (
    <>
      <button onClick={() => go(-1)}>
        <ArrowUpRight />
        {t("Продолжить работу", "Continue")}
      </button>
      <button onClick={() => go(5)}>
        <Film />
        {t("Открыть ленту", "Timeline")}
      </button>
      <button onClick={shot}>
        <Camera />
        {t("Сохранить точку", "Save snapshot")}
      </button>
      <button
        onClick={() =>
          window.ark
            .run({ op: "launch", id: p.id, tool: "folder" })
            .catch(report)
        }
      >
        <FolderOpen />
        {t("Открыть папку", "Open folder")}
      </button>
      <button
        onClick={() =>
          window.ark
            .run({ op: "launch", id: p.id, tool: "editor" })
            .catch(report)
        }
      >
        <CodeXml />
        {t("Открыть в редакторе", "Open in editor")}
      </button>
      <button onClick={settings}>
        <Settings2 />
        {t("Настройки захвата", "Capture settings")}
      </button>
    </>
  );
  return (
    <>
      <DropdownMenu
        title={t("Действия проекта", "Project actions")}
        icon={<Ellipsis />}
        className="cardMenu"
      >
        {items}
      </DropdownMenu>
      {at && (
        <ContextMenu at={at} close={close}>
          {items}
        </ContextMenu>
      )}
    </>
  );
}
