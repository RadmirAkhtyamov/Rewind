import { useState } from "react";
import { ChevronRight, ChevronDown, Folder } from "lucide-react";
import type { Change } from "../shared";
import type { T } from "./ui";

type Props = {
  files: Change[];
  current?: Change;
  choose: (name: string) => void;
  t: T;
  checked: string[];
  toggle: (name: string) => void;
  left: boolean;
  restore?: (path: string) => void;
  transfer?: boolean;
};
export function FileTree({
  files,
  current,
  choose,
  t,
  checked,
  toggle,
  left,
  restore,
  transfer,
}: Props) {
  const [closed, fold] = useState<string[]>([]);
  const [menu, open] = useState<{ path: string; x: number; y: number }>();
  function tree(
    items: Change[],
    prefix: string,
    depth: number,
  ): React.ReactNode {
    const folders = new Map<string, Change[]>();
    const leaves: Change[] = [];
    for (const file of items) {
      const tail = file.path.slice(prefix.length);
      const i = tail.indexOf("/");
      if (i < 0) {
        leaves.push(file);
        continue;
      }
      const child = tail.slice(0, i);
      if (!folders.has(child)) folders.set(child, []);
      folders.get(child)!.push(file);
    }
    const paddingLeft = 8 + depth * 12;
    return (
      <>
        {[...folders].map(([name, group]) => {
          const path = prefix + name + "/";
          const hide = closed.includes(path);
          return (
            <div key={path}>
              <button
                style={{ paddingLeft }}
                onClick={() =>
                  fold(
                    hide ? closed.filter((n) => n !== path) : [...closed, path],
                  )
                }
              >
                {hide ? <ChevronRight /> : <ChevronDown />}
                <Folder />
                {name}
                <em>{group.length}</em>
              </button>
              {!hide && tree(group, path, depth + 1)}
            </div>
          );
        })}
        {leaves.map((f) => {
          const available = f.kind !== (left ? "+" : "-");
          return (
            <div
              key={f.path}
              className={"leaf " + (f === current ? "current" : "")}
              style={{ paddingLeft }}
            >
              {restore && (
                <input
                  aria-label={f.path}
                  type="checkbox"
                  disabled={!available}
                  checked={checked.includes(f.path)}
                  onChange={() => toggle(f.path)}
                />
              )}
              <button
                title={f.path}
                onClick={() => choose(f.path)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (available && restore)
                    open({ path: f.path, x: e.clientX, y: e.clientY });
                }}
              >
                <code>{f.path.slice(prefix.length)}</code>
                <b className={f.kind === "-" ? "minus" : "ok"}>{f.kind}</b>
              </button>
            </div>
          );
        })}
      </>
    );
  }
  return (
    <>
      {tree(files, "", 0)}
      {menu && restore && (
        <div
          className="floating"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) open(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") open(undefined);
          }}
        >
          <button
            autoFocus
            onClick={() => {
              toggle(menu.path);
              open(undefined);
            }}
          >
            {checked.includes(menu.path)
              ? t("Снять выбор", "Deselect")
              : t("Выбрать файл", "Select file")}
          </button>
          <button
            onClick={() => {
              restore(menu.path);
              open(undefined);
            }}
          >
            {transfer
              ? t("Перенести файл…", "Transfer file…")
              : t("Восстановить файл…", "Restore file…")}
          </button>
        </div>
      )}
    </>
  );
}
