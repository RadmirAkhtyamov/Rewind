import {
  useEffect,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
export type View = "diff" | "code" | "timeline" | "compare" | "gallery";
export const defaults = {
  zoom: 100,
  density: "normal",
  font: 13,
  effects: "full",
  motion: true,
  resume: false,
  mirror: false,
  left: true,
  right: true,
  bottom: true,
  hidden: true,
  git: true,
};
export type Options = typeof defaults;
export function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem("ark." + key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function saveLocal(key: string, value: unknown) {
  try {
    localStorage.setItem("ark." + key, JSON.stringify(value));
  } catch {
    console.warn("Layout preferences unavailable");
  }
}
export function useLocal<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => stored(key, initial));
  useEffect(() => saveLocal(key, value), [key, value]);
  return [value, set] as const;
}
export function useOptions(theme?: string) {
  const [options, set] = useState(() => ({
    ...defaults,
    ...stored<Partial<Options>>("ui", {}),
  }));
  const patch = (p: Partial<Options>) => set((prev) => ({ ...prev, ...p }));
  useLayoutEffect(() => {
    const d = document.documentElement;
    const system = matchMedia("(prefers-color-scheme:light)");
    const apply = () => {
      d.dataset.ark =
        theme === "system"
          ? system.matches
            ? "light"
            : "dark"
          : theme || "dark";
    };
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme]);
  useLayoutEffect(() => {
    saveLocal("ui", options);
    const d = document.documentElement;
    d.dataset.effects = options.effects;
    d.dataset.density = options.density;
    d.dataset.motion = options.motion ? "on" : "off";
    d.style.setProperty("--code-size", options.font + "px");
    window.ark.zoom(options.zoom);
  }, [options]);
  return { options, patch };
}
export const resetLayout = () => {
  for (const key of [
    "left",
    "right",
    "bottom",
    "git",
    "studioLeft",
    "studioRight",
    "navigation",
    "diffLeft",
    "gitFiles",
  ]) {
    localStorage.removeItem("ark.layout." + key);
  }
  window.dispatchEvent(new Event("ark-reset"));
};
export function ResizablePanel({
  name,
  min,
  max,
  children,
  axis = "x",
  reverse = false,
  className = "",
  label,
}: {
  name: string;
  min: number;
  max: number;
  children: ReactNode;
  axis?: "x" | "y";
  reverse?: boolean;
  className?: string;
  label: string;
}) {
  const key = "layout." + name,
    css = "--" + name + "-size";
  const [width, update] = useState(() => stored(key, 0));
  const [element, node] = useState<HTMLDivElement | null>(null);
  const limit = (v: number) => Math.max(min, Math.min(max, Math.round(v)));
  const set = (v: number) => {
    const n = v ? limit(v) : 0;
    update(n);
    saveLocal(key, n);
    if (!n) element?.style.removeProperty(css);
  };
  useEffect(() => {
    const reset = () => set(0);
    window.addEventListener("ark-reset", reset);
    return () => window.removeEventListener("ark-reset", reset);
  }, [element]);
  return (
    <div
      ref={node}
      className={"resizable " + name + "Dock " + className}
      style={(width ? { [css]: width + "px" } : {}) as CSSProperties}
    >
      {children}
      <div
        role="separator"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={width || undefined}
        aria-orientation={axis === "x" ? "vertical" : "horizontal"}
        tabIndex={0}
        className={"grip " + axis + (reverse ? " reverse" : "")}
        onDoubleClick={() => set(0)}
        onKeyDown={(e) => {
          if (e.key === "Home") set(0);
          if (!e.key.startsWith("Arrow") || !element) return;
          e.stopPropagation();
          e.preventDefault();
          set(
            (axis === "x" ? element.offsetWidth : element.offsetHeight) +
              (["ArrowLeft", "ArrowUp"].includes(e.key) ? -12 : 12) *
                (reverse ? -1 : 1),
          );
        }}
        onPointerDown={(e) => {
          if (!element || e.button !== 0) return;
          const target = e.currentTarget,
            horizontal = axis === "x",
            start = horizontal ? e.clientX : e.clientY;
          let size = horizontal ? element.offsetWidth : element.offsetHeight;
          const initial = size,
            ratio =
              element.getBoundingClientRect().width / element.offsetWidth || 1;
          target.setPointerCapture(e.pointerId);
          target.onpointermove = (event) => {
            size = limit(
              initial +
                (((horizontal ? event.clientX : event.clientY) - start) *
                  (reverse ? -1 : 1)) /
                  ratio,
            );
            element.style.setProperty(css, size + "px");
          };
          target.onlostpointercapture = () => {
            target.onpointermove = null;
            target.onlostpointercapture = null;
            set(size);
          };
        }}
      />
    </div>
  );
}
