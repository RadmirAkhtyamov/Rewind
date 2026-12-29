import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pin, Plus, X, Film, Columns2, LayoutGrid } from "lucide-react";
import hljs from "highlight.js/lib/common";
import { type T, problem, size } from "../ui";
import { stored, saveLocal, useLocal, type View } from "./layout";
import { Glyph } from "./Explorer";
import { Skeleton } from "./index";
export type Tab = {
  name: string;
  view: View;
  shot: number;
  pin?: boolean;
  disk: boolean;
};
const key = (x: Tab) => x.view + ":" + x.name;
type Props = { t: T; project: number; active: Tab; open: (x: Tab) => void };
export function Tabs({ t, project, active, open }: Props) {
  const [tabs, put] = useLocal<Tab[]>("tabs." + project, []);
  const [recent, remember] = useLocal<Tab[]>("closed." + project, []);
  const id = key(active);
  useEffect(() => {
    put((items) => {
      const prev = items.find((a) => key(a) === id);
      if (prev)
        return items.map((x) => (x === prev ? { ...prev, ...active } : x));
      return [...items, active];
    });
  }, [id, active.shot, active.disk]);
  function close(x: Tab) {
    if (x.pin) return;
    const next = tabs.filter((y) => key(y) !== key(x));
    const closed = [x, ...recent].slice(0, 12);
    saveLocal("tabs." + project, next);
    saveLocal("closed." + project, closed);
    remember(closed);
    put(next);
    if (id === key(x))
      open(
        next.at(-1) || {
          ...active,
          name: "",
          view: active.view === "timeline" ? "diff" : "timeline",
        },
      );
  }
  function restore() {
    if (recent[0]) {
      saveLocal("closed." + project, recent.slice(1));
      open(recent[0]);
      remember(recent.slice(1));
    }
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!e.ctrlKey || document.querySelector("dialog[open]")) return;
      const i = tabs.findIndex((a) => key(a) === id);
      if (e.key === "Tab" && tabs.length)
        open(tabs[(i + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length]);
      else if (e.code === "KeyW" && tabs[i]) close(tabs[i]);
      else if (e.shiftKey && e.code === "KeyT") restore();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  const here = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    here.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [id, tabs.length]);
  if (tabs.length < 2 && !active.name) return null;
  return (
    <div className="fileTabs" role="tablist">
      {tabs.map((x) => {
        const current = id === key(x),
          name =
            x.name.split("/").at(-1) ||
            {
              code: t("Код", "Code"),
              gallery: t("Галерея", "Gallery"),
              diff: t("Сравнение", "Compare"),
              timeline: t("Лента", "Timeline"),
              compare: t("Кадры", "Frames"),
            }[x.view];
        return (
          <div
            key={key(x)}
            ref={current ? here : null}
            className={current ? "current" : ""}
            onAuxClick={(e) => {
              if (e.button === 1) close(x);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              put(tabs.map((a) => (a === x ? { ...x, pin: !a.pin } : a)));
            }}
          >
            <button
              role="tab"
              aria-selected={current}
              title={(x.name || name) + (x.disk ? "" : " #" + x.shot)}
              onClick={() => open(x)}
            >
              {x.name ? (
                <Glyph path={x.name} />
              ) : x.view === "timeline" ? (
                <Film />
              ) : x.view === "gallery" ? (
                <LayoutGrid />
              ) : (
                <Columns2 />
              )}
              <span>{name}</span>
              {x.name && !x.disk && " #" + x.shot}
            </button>
            <button
              title={t("Закрепить / открепить", "Pin / unpin")}
              onClick={() =>
                put(tabs.map((a) => (a === x ? { ...x, pin: !a.pin } : a)))
              }
            >
              <Pin fill={x.pin ? "currentColor" : "none"} />
            </button>
            {!x.pin && (
              <button
                title={t("Закрыть", "Close") + " · Ctrl+W"}
                onClick={() => close(x)}
              >
                <X />
              </button>
            )}
          </div>
        );
      })}
      <button
        title={t("Найти файл", "Find file") + " · Ctrl+P"}
        onClick={() =>
          window.dispatchEvent(
            new KeyboardEvent("keydown", { ctrlKey: true, code: "KeyP" }),
          )
        }
      >
        <Plus />
      </button>
    </div>
  );
}
export function Source({
  id,
  path,
  shot,
  t,
  rev,
}: {
  id: number;
  path: string;
  shot: number;
  t: T;
  rev: number;
}) {
  const [data, set] = useState<{
    code: string;
    bytes: number;
    html: boolean;
  }>();
  const [err, fail] = useState("");
  const ref = useRef<HTMLPreElement>(null),
    pos = "scroll." + id + "." + path + "." + shot;
  useEffect(() => {
    let valid = true;
    set(undefined);
    fail("");
    window.ark
      .run({ op: "source", id, path, shot })
      .then(({ text, bytes }) => {
        if (!valid) return;
        const ext = path.split(".").at(-1) || "";
        const language =
          (
            { tsx: "typescript", jsx: "javascript", svg: "xml" } as Record<
              string,
              string
            >
          )[ext] || ext;
        const html = bytes < 120000 && !!hljs.getLanguage(language);
        set({
          code: html ? hljs.highlight(text, { language }).value : text,
          bytes,
          html,
        });
      })
      .catch((e) => {
        if (valid) fail(problem(e, t));
      });
    return () => {
      valid = false;
    };
  }, [id, path, shot, shot ? 0 : rev]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) {
      el.scrollTop = stored(pos, 0);
      return () => saveLocal(pos, el.scrollTop);
    }
  }, [pos, data]);
  return err ? (
    <p className="notice">{err}</p>
  ) : data ? (
    <>
      <div className="sourceMeta">
        <code>{path}</code>
        <span>
          {size(data.bytes)} ·{" "}
          {shot ? "#" + shot : t("Рабочая папка", "Working tree")} ·{" "}
          {t("Только чтение", "Read only")}
        </span>
      </div>
      <pre className="sourceView" ref={ref}>
        {data.html ? (
          <code dangerouslySetInnerHTML={{ __html: data.code }} />
        ) : (
          <code>{data.code}</code>
        )}
      </pre>
    </>
  ) : (
    <Skeleton />
  );
}
