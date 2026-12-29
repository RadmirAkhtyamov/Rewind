import { context as aiOpen } from "../ai/open";
import { Network } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  FileCode2,
  Image,
  Hash,
  Braces,
  FileText,
  CodeXml,
  Ellipsis,
  Search,
  RefreshCw,
  ChevronsDownUp,
  History,
  Copy,
  FolderSearch,
  RotateCcw,
  Columns2,
  Monitor,
  Clock3,
} from "lucide-react";
import type { Project, Entry, Change } from "../../shared";
import type { Repository } from "../../workspace";
import { type T, problem } from "../ui";
import { useLocal } from "./layout";
import { ContextMenu, DropdownMenu, type Point } from "./index";
export function Glyph({ path }: { path: string }) {
  const ext = path.split(".").at(-1)?.toLowerCase() || "";
  const Icon = /^(png|svg|jpe?g|gif|webp)$/.test(ext)
    ? Image
    : /^(css|scss|less)$/.test(ext)
      ? Hash
      : /^(json|js|ts)$/.test(ext)
        ? Braces
        : /^(tsx|jsx|html|vue)$/.test(ext)
          ? CodeXml
          : /^(md|txt)$/.test(ext)
            ? FileText
            : FileCode2;
  return <Icon className={"fileGlyph ext-" + ext.replace(/[^a-z]/g, "")} />;
}
type Action = "code" | "diff" | "history" | "restore";
type Props = {
  p: Project;
  shot: number;
  rev: number;
  path: string;
  t: T;
  files: Change[];
  repo?: Repository;
  hidden: boolean;
  open: (name: string, action: Action) => void;
  report: (e: unknown) => void;
  disk: boolean;
  live: (v: boolean) => void;
};
type Row = Entry & { depth: number };
const api = window.ark;
export function Explorer({
  p,
  shot,
  rev,
  path,
  t,
  files,
  repo,
  hidden,
  open,
  report,
  disk,
  live,
}: Props) {
  const [expanded, expand] = useLocal<string[]>("folders." + p.id, [
    "",
    "src",
    "src/styles",
    "assets",
    "assets/images",
  ]);
  const [dirs, fill] = useState<Record<string, Entry[]>>({}),
    [query, find] = useState(""),
    [filter, only] = useState(false),
    [show, include] = useState(!hidden);
  const [count, refresh] = useState(0),
    [error, fail] = useState(""),
    [search, bar] = useState(false);
  const [at, menu] = useState<Point & { name: string }>(),
    [selected, select] = useState(-1);
  const tree = useRef<HTMLDivElement>(null),
    [size, resize] = useState([0, 800, 29]);
  const version = disk ? 0 : shot,
    deep = !!query;
  const key =
    p.id +
    "-" +
    version +
    "-" +
    (disk ? rev : 0) +
    "-" +
    count +
    "-" +
    show +
    "-" +
    deep;
  useEffect(() => {
    fill({});
    fail("");
    select(-1);
  }, [key]);
  useEffect(() => {
    let valid = true;
    const timer = setTimeout(
      async () => {
        try {
          const next: Record<string, Entry[]> = {};
          const paths = deep
            ? [""]
            : expanded.filter(
                (dir) =>
                  !dir ||
                  (expanded.includes("") &&
                    dir
                      .split("/")
                      .every(
                        (_, i, a) =>
                          !i || expanded.includes(a.slice(0, i).join("/")),
                      )),
              );
          for (const dir of paths.sort((a, b) => a.length - b.length)) {
            if (!valid) return;
            const parent = dir.split("/").slice(0, -1).join("/");
            if (
              dir &&
              !(next[parent] || dirs[parent])?.some(
                (x) => x.folder && !x.excluded && x.path === dir,
              )
            )
              continue;
            if (!dirs[dir])
              next[dir] = await api.run({
                op: "tree",
                id: p.id,
                shot: version,
                dir,
                show,
                deep,
              });
          }
          if (valid && Object.keys(next).length)
            fill((d) => ({ ...d, ...next }));
        } catch (e) {
          if (valid) fail(problem(e, t));
        }
      },
      deep ? 140 : 25,
    );
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [key, expanded, dirs]);
  useEffect(() => {
    if (!disk) return;
    const refreshDisk = () => refresh((n) => n + 1);
    window.addEventListener("focus", refreshDisk);

    return () => {
      window.removeEventListener("focus", refreshDisk);
    };
  }, [disk, deep]);
  const statuses = useMemo(
    () =>
      new Map(
        disk && repo?.state === "repo"
          ? repo.files.map(
              (f) =>
                [f.path, f.conflict ? "!" : (f.index + f.work).trim()] as const,
            )
          : files.map((f) => [f.path, f.kind] as const),
      ),
    [repo, files, disk],
  );
  const rows = useMemo(() => {
    const result: Row[] = [];
    function walk(dir: string, depth: number) {
      for (const x of dirs[dir] || []) {
        if (query && !x.path.toLowerCase().includes(query.toLowerCase()))
          continue;
        if (filter && !x.folder && !statuses.has(x.path)) continue;
        result.push({ ...x, depth });
        if (x.folder && expanded.includes(x.path)) walk(x.path, depth + 1);
      }
    }
    if (!deep) result.push({ path: "", folder: true, depth: 0 });
    if (deep || expanded.includes("")) walk("", deep ? 0 : 1);
    return result;
  }, [dirs, expanded, query, statuses, filter]);
  useLayoutEffect(() => {
    const el = tree.current!;
    const measure = () =>
      resize([
        el.scrollTop,
        el.clientHeight,
        parseFloat(getComputedStyle(el).getPropertyValue("--row")),
      ]);
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    measure();
    return () => obs.disconnect();
  }, []);
  const [top, height, row] = size;
  const start = Math.max(0, Math.floor(top / row) - 4);
  const toggle = (s: string) =>
    expand((a) => (a.includes(s) ? a.filter((x) => x !== s) : [...a, s]));
  const activate = (x: Row) => {
    if (!x.excluded) x.folder ? toggle(x.path) : open(x.path, "code");
  };
  const reveal = (i: number) => {
    const el = tree.current;
    if (
      el &&
      i >= 0 &&
      (i * row < el.scrollTop || (i + 1) * row > el.scrollTop + height)
    )
      el.scrollTop = Math.max(0, (i - 2) * row);
  };
  useEffect(() => {
    if (path && !deep) {
      const parts = path.split("/");
      expand((a) =>
        Array.from(
          new Set([...a, ...parts.map((_, i) => parts.slice(0, i).join("/"))]),
        ),
      );
    }
  }, [path]);
  const target = rows.findIndex((x) => x.path === path);
  useEffect(() => {
    select(target);
    reveal(target);
  }, [target, path]);
  const title = t("Проект", "Project");
  return (
    <>
      <div className="treeHead">
        <b>{title}</b>
        <button
          title={t("Поиск", "Search") + " · Ctrl+P"}
          onClick={() => {
            bar(!search);
            find("");
          }}
        >
          <Search />
        </button>
        <DropdownMenu title={title} icon={<Ellipsis />}>
          <button onClick={() => live(!disk)}>
            {disk ? <Clock3 /> : <Monitor />}
            {disk
              ? t("К точке", "Snapshot") + " #" + shot
              : t("Рабочая папка", "Working directory")}
          </button>
          <button
            onClick={() => {
              expand([]);
              find("");
            }}
          >
            <ChevronsDownUp />
            {t("Свернуть всё", "Collapse all")}
          </button>
          <button onClick={() => refresh((n) => n + 1)}>
            <RefreshCw />
            {t("Обновить", "Refresh")}
          </button>
          <button onClick={() => only(!filter)}>
            {filter ? "✓ " : ""}
            {t("Только изменения", "Changes only")}
          </button>
          {disk && (
            <button onClick={() => include(!show)}>
              {show ? "✓ " : ""}
              {t("Показать исключённые", "Show excluded")}
            </button>
          )}
        </DropdownMenu>
      </div>
      {search && (
        <input
          autoFocus
          className="fileSearch"
          value={query}
          onChange={(e) => find(e.target.value)}
          placeholder={t("Поиск файла", "Find file")}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              find("");
              bar(false);
            }
            if (e.key === "Enter" && rows[0]) activate(rows[0]);
          }}
        />
      )}
      {error && <p className="minus">{error}</p>}
      <div
        className="treeView"
        role="tree"
        ref={tree}
        tabIndex={0}
        aria-label={title}
        aria-activedescendant={selected >= 0 ? "node" + selected : undefined}
        onScroll={(e) => resize([e.currentTarget.scrollTop, height, row])}
        onKeyDown={(e) => {
          const x = rows[selected];
          if (
            ![
              "ArrowUp",
              "ArrowDown",
              "ArrowLeft",
              "ArrowRight",
              "Enter",
              "Home",
              "End",
              "ContextMenu",
            ].includes(e.key)
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          let i = selected;
          if (e.key === "Enter" && x) activate(x);
          if (e.key === "ContextMenu" && x && !x.folder && !x.excluded) {
            const r = tree.current!.getBoundingClientRect();
            menu({
              x: r.left + 24,
              y: r.top + selected * row - top,
              name: x.path,
            });
          }
          if (e.key === "ArrowLeft" && x) {
            if (x.folder && expanded.includes(x.path)) toggle(x.path);
            else while (i > 0 && rows[i].depth >= x.depth) i--;
          }
          if (e.key === "ArrowRight" && x?.folder) {
            if (!expanded.includes(x.path)) toggle(x.path);
            else i++;
          }
          if (e.key === "ArrowDown") i++;
          if (e.key === "ArrowUp") i--;
          if (e.key === "Home") i = 0;
          if (e.key === "End") i = rows.length - 1;
          i = Math.max(0, Math.min(rows.length - 1, i));
          select(i);
          reveal(i);
        }}
      >
        <div style={{ height: rows.length * row, position: "relative" }}>
          {rows
            .slice(start, start + Math.ceil(height / row) + 9)
            .map((x, n) => {
              const i = start + n,
                active = expanded.includes(x.path),
                Arrow = active ? ChevronDown : ChevronRight,
                F = active ? FolderOpen : Folder;
              return (
                <button
                  id={"node" + i}
                  key={x.path}
                  disabled={x.excluded}
                  role="treeitem"
                  aria-level={x.depth + 1}
                  aria-expanded={x.folder ? active : undefined}
                  aria-selected={!!path && x.path === path}
                  className={selected === i ? "cursor" : ""}
                  title={x.path || p.path}
                  tabIndex={-1}
                  style={{
                    top: i * row,
                    paddingLeft: 6 + x.depth * 18 + (x.folder ? 0 : 18),
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    tree.current?.focus();
                  }}
                  onClick={() => {
                    select(i);
                    activate(x);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (!x.folder && !x.excluded)
                      menu({ x: e.clientX, y: e.clientY, name: x.path });
                  }}
                >
                  {!!x.depth && <i style={{ width: 18 * x.depth }} />}
                  {x.folder ? (
                    <>
                      <Arrow className="twisty" />
                      <F />
                    </>
                  ) : (
                    <Glyph path={x.path} />
                  )}
                  <span>
                    {x.path
                      ? deep
                        ? x.path
                        : x.path.split("/").at(-1)
                      : p.name}
                  </span>
                  {!x.path ? (
                    <em>{disk ? t("Диск", "Live") : "#" + version}</em>
                  ) : (
                    !x.folder &&
                    statuses.has(x.path) && <em>{statuses.get(x.path)}</em>
                  )}
                </button>
              );
            })}
        </div>
      </div>
      {at && (
        <ContextMenu at={at} close={() => menu(undefined)}>
          <button onClick={() => open(at.name, "code")}>
            <FileCode2 />
            {t("Открыть", "Open")}
          </button>
          {disk && (
            <button
              onClick={() =>
                api
                  .run({
                    op: "launch",
                    id: p.id,
                    tool: "editor",
                    path: at.name,
                  })
                  .catch(report)
              }
            >
              <CodeXml />
              {t("Открыть в редакторе", "Open in editor")}
            </button>
          )}
          <button onClick={() => open(at.name, "history")}>
            <History />
            {t("История файла", "File history")}
          </button>
          <button onClick={() => open(at.name, "diff")}>
            <Columns2 />
            {t("Сравнить версии", "Compare versions")}
          </button>
          {[
            t("Добавить в AI Context", "Add to AI Context"),
            t("История компонента", "Component history"),
            t("Сравнить реализации", "Compare implementations"),
            t("Показать зависимости", "Show dependencies"),
          ].map((x, i) => (
            <button
              key={i}
              onClick={() =>
                aiOpen({ path: at.name, shot: disk ? 0 : version, tab: i })
              }
            >
              <Network />
              {x}
            </button>
          ))}
          <button onClick={() => open(at.name, "restore")}>
            <RotateCcw />
            {t("Восстановить из точки…", "Restore from snapshot…")}
          </button>
          {disk && (
            <button
              onClick={() =>
                api
                  .run({
                    op: "launch",
                    id: p.id,
                    tool: "reveal",
                    path: at.name,
                  })
                  .catch(report)
              }
            >
              <FolderSearch />
              {t("Показать в проводнике", "Show in Explorer")}
            </button>
          )}
          <button
            onClick={() =>
              navigator.clipboard
                .writeText(p.path + "\\" + at.name.replaceAll("/", "\\"))
                .catch(report)
            }
          >
            <Copy />
            {t("Скопировать путь", "Copy path")}
          </button>
          <button
            onClick={() => navigator.clipboard.writeText(at.name).catch(report)}
          >
            <Copy />
            {t("Относительный путь", "Relative path")}
          </button>
        </ContextMenu>
      )}
    </>
  );
}
export const TreeView = Explorer;
