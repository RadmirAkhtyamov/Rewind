import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
} from "react";
import { createPortal } from "react-dom";
import { Search, X } from "lucide-react";
export { Modal as Dialog } from "../Modal";
export const Button = ({
  loading,
  ...p
}: ComponentProps<"button"> & { loading?: boolean }) => (
  <button
    type="button"
    {...p}
    disabled={loading || p.disabled}
    aria-busy={loading}
  />
);
export const IconButton = ({
  title,
  className = "",
  ...p
}: ComponentProps<"button"> & { title: string }) => (
  <Button
    title={title}
    aria-label={title}
    className={"arkIcon " + className}
    {...p}
  />
);
export const Tooltip = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => <span title={label}>{children}</span>;
export const Input = (p: ComponentProps<"input">) => (
  <input {...p} aria-invalid={p["aria-invalid"]} />
);
export const SearchInput = (p: ComponentProps<"input">) => (
  <label className="search">
    <Search />
    <Input aria-label={p.placeholder} {...p} />
  </label>
);
export const Select = (p: ComponentProps<"select">) => <select {...p} />;
export const Slider = (p: ComponentProps<"input">) => (
  <Input type="range" {...p} />
);
export const Checkbox = (p: ComponentProps<"input">) => (
  <Input type="checkbox" {...p} />
);
export const Switch = ({
  value,
  set,
  label,
}: {
  value: boolean;
  set: (v: boolean) => void;
  label: string;
}) => (
  <Button
    role="switch"
    aria-label={label}
    aria-checked={value}
    className="arkSwitch"
    onClick={() => set(!value)}
  />
);
export const SegmentedControl = (p: ComponentProps<"div">) => (
  <div role="group" {...p} className={"arkSegments " + (p.className || "")} />
);
export const RadioGroup = ({
  label,
  items,
  value,
  set,
}: {
  label: string;
  items: string[];
  value: number;
  set: (v: number) => void;
}) => {
  const name = useId();
  return (
    <fieldset className="arkRadioGroup">
      <legend>{label}</legend>
      <div className="arkSegments arkRadioOptions">
        {items.map((item, index) => (
          <label key={item}>
            <input
              type="radio"
              name={name}
              checked={index === value}
              onChange={() => set(index)}
            />
            <span>{item}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
};
export const Badge = ({ children }: { children: ReactNode }) => (
  <span className="arkBadge">{children}</span>
);
export const ProgressBar = (p: ComponentProps<"progress">) => (
  <progress {...p} />
);
export const Skeleton = () => (
  <div role="status" aria-busy="true">
    {[1, 2, 3].map((n) => (
      <div
        key={n}
        className="arkSkeleton"
        style={{ width: 92 - n * 8 + "%" }}
      />
    ))}
  </div>
);
export const EmptyState = ({ children }: { children: ReactNode }) => (
  <div className="empty">{children}</div>
);
export const DataTable = ({ rows }: { rows: ReactNode[][] }) => (
  <table className="arkTable">
    <tbody>
      {rows.map((row, i) => (
        <tr key={i}>
          {row.map((v, k) => (
            <td key={k}>{v}</td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);
export function Toast({
  text,
  close,
  error = false,
}: {
  text: string;
  close: () => void;
  error?: boolean;
}) {
  useEffect(() => {
    if (!error) {
      const timer = setTimeout(close, 2500);
      return () => clearTimeout(timer);
    }
  }, [text, error]);
  return (
    <button
      role={error ? "alert" : "status"}
      className={"arkToast " + (error ? "error" : "")}
      onClick={close}
    >
      {text}
      <X />
    </button>
  );
}
export type Point = { x: number; y: number };
export function ContextMenu({
  at,
  close,
  children,
}: {
  at: Point;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!,
      box = node.getBoundingClientRect();
    node.style.left =
      Math.max(6, Math.min(innerWidth - box.width - 8, at.x)) + "px";
    node.style.top =
      Math.max(6, Math.min(innerHeight - box.height - 8, at.y)) + "px";
    const prev = document.activeElement;

    node
      .querySelector<HTMLButtonElement>("button:enabled")
      ?.focus({ preventScroll: true });
    const out = (e: PointerEvent) => {
      if (!node.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
        if (prev instanceof HTMLElement) prev.focus();
      }
      if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const buttons = Array.from(
        node.querySelectorAll<HTMLButtonElement>("button:enabled"),
      );
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? buttons.length - 1
            : (i + (e.key === "ArrowUp" ? -1 : 1) + buttons.length) %
              buttons.length
      ]?.focus();
    };
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", out, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);
  return createPortal(
    <div
      role="menu"
      ref={ref}
      className="arkMenu"
      onClick={(e) => {
        e.stopPropagation();
        if ((e.target as Element).closest("button")) close();
      }}
    >
      {children}
    </div>,
    document.fullscreenElement || document.body,
  );
}
export function DropdownMenu({
  title,
  icon,
  children,
  className = "",
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [at, open] = useState<Point>();
  return (
    <>
      <Button
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={!!at}
        className={className}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          open(at ? undefined : { x: r.left, y: r.bottom + 5 });
        }}
      >
        {icon}
      </Button>
      {at && (
        <ContextMenu at={at} close={() => open(undefined)}>
          {children}
        </ContextMenu>
      )}
    </>
  );
}
export const Popover = DropdownMenu;
