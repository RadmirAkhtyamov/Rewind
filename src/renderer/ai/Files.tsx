import { useState, useMemo } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FileCode,
  Plus,
  Check,
} from "lucide-react";
import type { Unit } from "../../ai/model";
import type { T } from "../ui";
type Branch = { children: Map<string, Branch>; file?: Unit };
export function FileList({
  items,
  t,
  choose,
  selected,
  pins,
  pin,
}: {
  items: Unit[];
  t: T;
  choose: (n: string) => void;
  selected: string;
  pins: string[];
  pin: (n: string) => void;
}) {
  const [hidden, hide] = useState<string[]>([]);
  const tree = useMemo(() => {
    const root: Branch = { children: new Map() };
    for (const item of items) {
      let dir = root;
      for (const part of item.path.split("/")) {
        if (!dir.children.has(part))
          dir.children.set(part, { children: new Map() });
        dir = dir.children.get(part)!;
      }
      dir.file = item;
    }
    return root;
  }, [items]);
  function branch(node: Branch, base = "", depth = 0): React.ReactNode {
    return [...node.children.entries()]
      .sort(
        ([a, x], [b, y]) =>
          Number(!!x.file) - Number(!!y.file) || a.localeCompare(b),
      )
      .map(([name, v]) => {
        const path = base + name,
          open = !hidden.includes(path);
        const style = { paddingLeft: Math.min(depth, 6) * 10 };
        return v.file ? (
          <div
            key={path}
            style={style}
            className={"aiRow " + (path === selected ? "selected" : "")}
          >
            <button title={path} onClick={() => choose(path)}>
              <FileCode />
              <span>{name}</span>
            </button>
            <button
              disabled={pins.includes(path)}
              title={t("Закрепить", "Pin")}
              onClick={() => pin(path)}
            >
              {pins.includes(path) ? <Check /> : <Plus />}
            </button>
          </div>
        ) : (
          <div key={path}>
            <div className="aiRow" style={style}>
              <button
                aria-expanded={open}
                onClick={() =>
                  hide(
                    open ? [...hidden, path] : hidden.filter((n) => n !== path),
                  )
                }
              >
                {open ? <ChevronDown /> : <ChevronRight />}
                <Folder />
                <span>{name}</span>
              </button>
            </div>
            {open && branch(v, path + "/", depth + 1)}
          </div>
        );
      });
  }
  return branch(tree);
}
