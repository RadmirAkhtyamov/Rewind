import { context as aiOpen } from "../ai/open";
import { useLocal, ResizablePanel } from "../ark/layout";
import { useReducedMotion } from "../ark/motion";
import { useEffect, useRef, useState } from "react";
import {
  GitCommitHorizontal,
  GitBranch,
  Camera,
  Copy,
  ExternalLink,
  ArrowRight,
  Plus,
  RefreshCw,
  FolderGit2,
  Clock3,
  PanelLeft,
  Image,
  ArrowDownToLine,
} from "lucide-react";
import type { Repository, Ref } from "../../workspace";
import { label, combine, type Event } from "./events";
import { BranchPanel } from "./BranchPanel";
import type { Frame } from "../../visual";
import { date, problem, type T } from "../ui";
import { Thumbnail } from "../visual/Images";
import { Stage } from "../visual/Stage";
import { WorkspaceDiff } from "./WorkspaceDiff";
import { VariantDialog, type Form } from "./VariantDialog";

type Props = {
  id: number;
  t: T;
  rev: number;
  open: (id: number, shot: number) => void;
  manager: () => void;
};
export function GitHistory({ id, t, rev, open, manager }: Props) {
  const reduced = useReducedMotion();
  const [repo, set] = useState<Repository>();
  const [events, list] = useState<Event[]>([]);
  const [error, warn] = useState("");
  const [refresh, load] = useState(0);
  const [limit, more] = useState(250);
  const [key, pick] = useState("disk");
  const [base, pin] = useState<Ref>();
  const [query, search] = useState("");
  const [type, filter] = useState("all");
  const [path, file] = useState("");
  const [preview, show] = useState(false);
  const [pictures, frames] = useState<Frame[]>([]);
  const [selected, selectFrame] = useState(0);
  const [busy, wait] = useState(true);
  const [side, panel] = useLocal("branches", true);
  const [menu, context] = useState<{ x: number; y: number; event: Event }>();
  const [form, edit] = useState<Form>();
  const [copied, mark] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const fail = (e: unknown) => warn(problem(e, t));
  useEffect(() => {
    let valid = true;
    wait(true);
    Promise.all([
      window.ark.run({ op: "repo", id, limit }),
      window.ark.run({ op: "history", id }),
      window.ark.run({ op: "visual", id }).catch(() => ({ frames: [] })),
    ])
      .then(([r, shots, data]) => {
        if (valid) {
          set(r);
          frames(data.frames);
          list(combine(id, r, shots, data.frames, t));
        }
      })
      .catch(fail)
      .finally(() => {
        if (valid) wait(false);
      });
    return () => {
      valid = false;
    };
  }, [id, rev, refresh, limit]);
  const visible = events.filter(
    (v) =>
      (type === "all" || v.ref.kind === type) &&
      [v.key, v.title, v.subtitle, v.branch]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const event = events.find((v) => v.key === key) || events.at(-1);
  function choose(s: string, p = "") {
    pick(s);
    file(p);
    show(false);
    context(undefined);
    mark(false);
  }
  function jump(s: string, p = "") {
    filter("all");
    search("");
    choose(s, p);
    pin(undefined);
  }
  function reload() {
    warn("");
    load((n) => n + 1);
  }
  function copy(s: string) {
    navigator.clipboard
      .writeText(s)
      .then(() => {
        mark(true);
        setTimeout(() => mark(false), 1400);
      })
      .catch(fail);
  }
  useEffect(() => {
    strip.current?.querySelector(".current")?.scrollIntoView({
      block: "nearest",
      inline: "center",
      behavior: reduced ? "instant" : "smooth",
    });
  }, [key, events, type, query, reduced]);
  useEffect(() => {
    const clear = () => context(undefined);
    const keys = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      clear();
      if (e.key === "F5") {
        e.preventDefault();
        reload();
      }
      if (e.ctrlKey && e.code === "KeyF") {
        e.preventDefault();
        field.current?.focus();
      }
      if ((e.target as HTMLElement).matches("input,textarea,select")) return;
      const i = visible.findIndex((v) => v.key === key);
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const step = e.key === "ArrowLeft" ? -1 : 1;
        const next =
          visible[i === -1 ? (step === 1 ? 0 : visible.length - 1) : i + step];
        if (next) {
          e.preventDefault();
          choose(next.key);
        }
      }
    };
    window.addEventListener("keydown", keys);
    window.addEventListener("click", clear);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("click", clear);
    };
  });
  if (!event || !repo)
    return (
      <div className="empty">
        <FolderGit2 />
        <p>{error || t("Читаем историю…", "Reading history…")}</p>
        {error && <button onClick={reload}>F5</button>}
      </div>
    );
  const a = base || event.previous,
    b = event.ref;
  const related =
    b.kind === "shot" ? pictures.filter((f) => f.shot === b.shot) : [];
  const chosen = related.find((f) => f.id === selected) || event.frame;
  const fork = (s: Event) => edit({ id, name: s.title, source: s.ref });
  return (
    <section className="branches gitHistory">
      <div className="vbar branchBar">
        <button
          className={side ? "current" : ""}
          title={t("Ветки и статус", "Branches and status")}
          onClick={() => panel(!side)}
        >
          <PanelLeft />
        </button>
        <GitBranch />
        <strong>
          {repo.branch || t("Локальная история", "Local history")}
        </strong>
        {repo.head && <code>{repo.head.slice(0, 8)}</code>}
        <span>{repo.version && "Git " + repo.version}</span>
        {repo.github && (
          <button
            title={repo.github}
            onClick={() =>
              window.ark.run({ op: "launch", id, tool: "github" }).catch(fail)
            }
          >
            <ExternalLink />
            GitHub
          </button>
        )}
        <div className="spacer" />
        <button disabled={busy} title="F5" onClick={reload}>
          <RefreshCw className={busy ? "turning" : ""} />
        </button>
        <button className="primary createVariant" onClick={() => fork(event)}>
          <Plus />
          {t("Создать вариант", "Create variant")}
        </button>
      </div>
      {error && (
        <button className="error" onClick={() => warn("")}>
          {error}
        </button>
      )}
      {repo.state !== "repo" || !repo.head ? (
        <div className="repoMessage">
          {repo.state === "plain"
            ? t(
                "Папка без Git. Доступны контрольные точки и варианты.",
                "No repository. Snapshots and variants are available.",
              )
            : repo.state === "missing"
              ? t(
                  "Git не найден. История Rewind доступна.",
                  "Git not found. Rewind history is available.",
                )
              : repo.state === "error"
                ? t(
                    "Не удалось прочитать Git. Проверьте репозиторий.",
                    "Unable to read Git. Check the repository.",
                  )
                : t(
                    "В этой ветке ещё нет коммитов.",
                    "This branch has no commits yet.",
                  )}
        </div>
      ) : null}
      <div className="gitCenter">
        {side && (
          <ResizablePanel
            name="git"
            label={t("Ветки", "Branches")}
            min={155}
            max={490}
          >
            <BranchPanel repo={repo} selected={key} t={t} jump={jump} />
          </ResizablePanel>
        )}
        <div className="gitDetail">
          <div className="eventInfo">
            <div className="vbar">
              {b.kind === "commit" ? (
                <GitCommitHorizontal className="gitColor" />
              ) : b.kind === "shot" ? (
                <Camera className="ok" />
              ) : (
                <FolderGit2 />
              )}
              <strong title={event.title}>{event.title.split("\n")[0]}</strong>
              {b.kind === "commit" && (
                <button
                  className="hashCopy"
                  title={b.hash}
                  onClick={() => copy(b.hash)}
                >
                  <Copy />
                  {copied ? t("Скопировано", "Copied") : b.hash.slice(0, 9)}
                </button>
              )}
              {b.kind === "shot" && (
                <button onClick={() => open(id, b.shot)}>
                  <Clock3 />#{b.shot}
                </button>
              )}
              {event.frame && (
                <button onClick={() => show(!preview)}>
                  <Image />
                  {preview ? t("Код", "Code") : t("Кадр", "Frame")}
                </button>
              )}
            </div>
            <div className="vbar eventMeta">
              {event.time > 0 && (
                <span
                  title={new Date(event.time).toLocaleString(
                    document.documentElement.lang,
                  )}
                >
                  {date(event.time)}
                </span>
              )}
              <span>{event.subtitle}</span>
              <span>{event.branch}</span>
              <div className="spacer" />
              <select
                aria-label={t("База", "Base")}
                value={
                  base
                    ? events.find(
                        (v) => JSON.stringify(v.ref) === JSON.stringify(base),
                      )?.key || ""
                    : ""
                }
                onChange={(e) =>
                  pin(events.find((v) => v.key === e.target.value)?.ref)
                }
              >
                <option value="">
                  {t("База", "Base")} · {label(event.previous, t)}
                </option>
                {events.map((s) => (
                  <option key={s.key} value={s.key}>
                    {label(s.ref, t)} · {s.title.slice(0, 65)}
                  </option>
                ))}
              </select>
              <ArrowRight />
              <code>{label(b, t)}</code>
            </div>
            {b.kind === "commit" && event.title.includes("\n") && (
              <details>
                <summary>{t("Сообщение", "Message")}</summary>
                <p>{event.title}</p>
              </details>
            )}
          </div>
          {preview && chosen ? (
            <>
              {related.length > 1 && (
                <select
                  value={chosen.id}
                  onChange={(e) => selectFrame(+e.target.value)}
                >
                  {related.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.route} · {f.device} · {f.width}×{f.height}
                    </option>
                  ))}
                </select>
              )}
              <Stage b={chosen} t={t} fail={fail} />
            </>
          ) : (
            <WorkspaceDiff
              {...{ a, b, t, path }}
              rev={rev + refresh}
              labels={[label(a, t), label(b, t)]}
            />
          )}
        </div>
      </div>
      <div className="vbar eventTools">
        <input
          ref={field}
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder={t(
            "Поиск по истории · Ctrl+F",
            "Search history · Ctrl+F",
          )}
        />
        {(["all", "commit", "shot"] as const).map((s, i) => (
          <button
            key={s}
            onClick={() => filter(s)}
            className={s === type ? "current" : ""}
          >
            {
              [
                t("Все", "All"),
                t("Коммиты", "Commits"),
                t("Точки", "Snapshots"),
              ][i]
            }
          </button>
        ))}
        <span>{visible.length}</span>
        <div className="spacer" />
        {repo.more && limit < 50000 && (
          <button onClick={() => more(Math.min(50000, limit + 500))}>
            {t("Загрузить ещё", "Load more")}
          </button>
        )}
        <button onClick={() => pin(event.ref)}>
          {t("Выбрать базой", "Set as base")}
        </button>
        <button
          onClick={() => {
            choose("disk");
            pin(event.ref);
            search("");
            filter("all");
          }}
          disabled={b.kind === "disk"}
        >
          <ArrowDownToLine />
          {t("С текущим", "With disk")}
        </button>
      </div>
      <div
        className="eventStrip"
        ref={strip}
        onWheel={(e) => {
          e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {!visible.length && <p>{t("Нет событий", "No events")}</p>}
        {visible.map((s) => (
          <button
            key={s.key}
            data-key={s.key}
            className={s.ref.kind + (key === s.key ? " current" : "")}
            onClick={() => choose(s.key)}
            onContextMenu={(e) => {
              e.preventDefault();
              context({
                x: Math.min(e.clientX, window.innerWidth - 240),
                y: Math.max(4, e.clientY - 155),
                event: s,
              });
            }}
            title={s.title + " · " + s.subtitle}
          >
            <div>
              {s.ref.kind === "commit" ? (
                <GitCommitHorizontal />
              ) : s.ref.kind === "shot" ? (
                <Camera />
              ) : (
                <FolderGit2 />
              )}
              <code>{label(s.ref, t)}</code>
              {s.branch && <span>{s.branch}</span>}
            </div>
            <strong>{s.title}</strong>
            <div>
              {s.time ? date(s.time) : t("Сейчас", "Now")}
              {s.frame && <Thumbnail frame={s.frame} />}
            </div>
          </button>
        ))}
      </div>
      {menu && (
        <div
          className="floating branchMenu"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
        >
          <button
            onClick={() => {
              const x = menu.event.ref;
              aiOpen(
                x.kind === "commit"
                  ? { commit: x.hash }
                  : x.kind === "shot"
                    ? { shot: x.shot }
                    : {},
              );
            }}
          >
            AI Context
          </button>
          <button onClick={() => pin(menu.event.ref)}>
            {t("Выбрать базой", "Set as base")}
          </button>
          <button onClick={() => fork(menu.event)}>
            {t("Создать вариант", "Create variant")}
          </button>
          {menu.event.ref.kind === "commit" && (
            <button onClick={() => copy(menu.event.key)}>
              {t("Копировать хеш", "Copy hash")}
            </button>
          )}
        </div>
      )}
      {form && (
        <VariantDialog
          form={form}
          t={t}
          close={() => edit(undefined)}
          done={() => {
            edit(undefined);
            manager();
          }}
        />
      )}
    </section>
  );
}
