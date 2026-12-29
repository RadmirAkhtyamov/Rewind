import { useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  Check,
  X,
  ChevronUp,
  ChevronDown,
  Columns2,
  Rows3,
} from "lucide-react";
import hljs from "highlight.js/lib/common";
import { blocks } from "../delta";
import type { T } from "./ui";

const languages: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  rs: "rust",
  py: "python",
  html: "xml",
  svg: "xml",
  vue: "xml",
  md: "markdown",
  cs: "csharp",
  sh: "bash",
  yml: "yaml",
};
type Line = { n: number; text: string };
type Row = { a?: Line; b?: Line; change: number; first: boolean };
function lines(text: string) {
  if (!text) return [];
  const list = text.split("\n");
  if (list.at(-1) === "") list.pop();
  return list.map((line) => line.replace(/\r$/, ""));
}
function build(pair: string[], split: boolean) {
  const rows: Row[] = [],
    starts: number[] = [];
  let a = 0,
    b = 0,
    plus = 0,
    minus = 0;
  const chunks = blocks(pair[0], pair[1]);
  for (const c of chunks) {
    const left = lines(c.old).map((text) => ({ text, n: ++a }));
    const right = lines(c.next).map((text) => ({ text, n: ++b }));
    const push = (l?: Line, r?: Line) =>
      rows.push({
        a: l,
        b: r,
        change: c.change,
        first: starts.at(-1) === rows.length,
      });
    if (c.change >= 0) {
      starts.push(rows.length);
      plus += right.length;
      minus += left.length;
      if (!split) {
        left.forEach((l) => push(l));
        right.forEach((r) => push(undefined, r));
        continue;
      }
    }
    for (let i = 0; i < Math.max(left.length, right.length); i++)
      push(left[i], right[i]);
  }
  return { rows, starts, plus, minus };
}
function Syntax({ text, lang }: { text: string; lang: string }) {
  const html = useMemo(() => {
    if (!hljs.getLanguage(lang) || text.length > 3000) return null;
    return hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
  }, [text, lang]);
  return html === null ? (
    <span>{text}</span>
  ) : (
    <span dangerouslySetInnerHTML={{ __html: html }} />
  );
}
type Props = {
  t: T;
  pair: string[];
  path: string;
  labels: [string, string];
  selection?: number[];
  select?: (n: number[]) => void;
};
export function Compare({ t, pair, path, labels, selection, select }: Props) {
  const [copied, result] = useState<{ index: number; ok: boolean }>();
  useEffect(() => {
    if (copied) {
      const timer = setTimeout(() => result(undefined), 1600);
      return () => clearTimeout(timer);
    }
  }, [copied]);
  const [split, mode] = useState(
    () => !select && localStorage.getItem("layout") !== "unified",
  );
  const panes = useRef<Array<HTMLPreElement | null>>([]);
  const [top, scroll] = useState(0);
  const [cursor, go] = useState(-1);
  const ext = path.split(".").at(-1)?.toLowerCase() || "";
  const lang = languages[ext] || ext;
  const data = useMemo(() => {
    try {
      return build(pair, split);
    } catch {
      return null;
    }
  }, [pair, split]);
  useEffect(() => {
    go(-1);
    scroll(0);
    panes.current.forEach((p) => p?.scrollTo(0, 0));
  }, [pair, split]);
  function jump(step: number) {
    if (!data?.starts.length) return;
    const n =
      cursor === -1
        ? step === 1
          ? 0
          : data.starts.length - 1
        : (cursor + step + data.starts.length) % data.starts.length;
    go(n);
    panes.current.forEach((p) =>
      p?.scrollTo({ top: Math.max(0, data.starts[n] - 3) * 21 }),
    );
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key === "F7" &&
        !!document.querySelector("dialog[open]") ===
          !!panes.current[0]?.closest("dialog")
      ) {
        e.preventDefault();
        jump(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!data)
    return (
      <p>
        {t(
          "Слишком много изменений для просмотра",
          "Diff too large to display",
        )}
      </p>
    );
  const { rows, starts, plus, minus } = data;
  const first = Math.max(0, Math.floor(top / 21) - 20);
  const visible = rows.slice(
    first,
    first + Math.ceil(window.innerHeight / 21) + 48,
  );
  const toggle = (n: number) => {
    if (selection && select)
      select(
        selection.includes(n)
          ? selection.filter((k) => k !== n)
          : [...selection, n],
      );
  };
  return (
    <div className="compare">
      <div className="diffTools">
        <span className="ok">+{plus}</span>
        <span className="minus">−{minus}</span>
        <button
          title={t("Предыдущее изменение", "Previous change") + " · Shift+F7"}
          disabled={!starts.length}
          onClick={() => jump(-1)}
        >
          <ChevronUp />
        </button>
        <small>
          {cursor + 1}/{starts.length}
        </small>
        <button
          title={t("Следующее изменение", "Next change") + " · F7"}
          disabled={!starts.length}
          onClick={() => jump(1)}
        >
          <ChevronDown />
        </button>
        <button
          className={split ? "current" : ""}
          title="Side-by-side"
          onClick={() => {
            mode(true);
            if (!select) localStorage.setItem("layout", "split");
          }}
        >
          <Columns2 />
          {t("Рядом", "Split")}
        </button>
        <button
          className={!split ? "current" : ""}
          title="Unified"
          onClick={() => {
            mode(false);
            if (!select) localStorage.setItem("layout", "unified");
          }}
        >
          <Rows3 />
          {t("Вместе", "Unified")}
        </button>
      </div>
      <div className="panes">
        {(split ? [0, 1] : [0]).map((side) => (
          <div key={side} className="pane">
            <div className="paneTitle">
              <span>{split ? labels[side] : labels.join("  →  ")}</span>
              {(split ? [side] : [0, 1]).map((index) => (
                <button
                  key={index}
                  disabled={!pair[index]}
                  className="copySource"
                  title={t("Копировать код ", "Copy code ") + labels[index]}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(pair[index]);
                      result({ ok: true, index });
                    } catch {
                      result({ ok: false, index });
                    }
                  }}
                >
                  {copied?.index === index ? (
                    copied.ok ? (
                      <Check className="ok" />
                    ) : (
                      <X className="minus" />
                    )
                  ) : (
                    <Copy />
                  )}
                  {!split && labels[index]}
                </button>
              ))}
            </div>
            <pre
              ref={(el) => {
                panes.current[side] = el;
              }}
              onScroll={(e) => {
                const current = e.currentTarget;
                scroll(current.scrollTop);
                const other = panes.current[1 - side];
                if (other && other.scrollTop !== current.scrollTop)
                  other.scrollTop = current.scrollTop;
                if (
                  other &&
                  other.scrollLeft !== current.scrollLeft &&
                  other.scrollWidth >= current.scrollWidth
                )
                  other.scrollLeft = current.scrollLeft;
              }}
            >
              <section
                style={{ height: rows.length * 21, paddingTop: first * 21 }}
              >
                {visible.map((row, i) => {
                  const l = split ? (side ? row.b : row.a) : row.b || row.a;
                  const changed = row.change >= 0;
                  const kind = changed
                    ? l
                      ? (split ? side : row.b)
                        ? "added"
                        : "removed"
                      : "void"
                    : "";
                  return (
                    <div
                      key={first + i}
                      className={
                        "line " +
                        kind +
                        (changed && cursor === row.change ? " focusRow" : "")
                      }
                    >
                      <span className="gutter">
                        {select && row.first && side === 0 && (
                          <input
                            type="checkbox"
                            aria-label={
                              t("Фрагмент", "Hunk") + " " + (row.change + 1)
                            }
                            checked={selection?.includes(row.change)}
                            onChange={() => toggle(row.change)}
                          />
                        )}
                        {!split && <span>{row.a?.n}</span>}
                        <span>{split ? l?.n : row.b?.n}</span>
                        <b>
                          {kind === "added"
                            ? "+"
                            : kind === "removed"
                              ? "−"
                              : ""}
                        </b>
                      </span>
                      {l && <Syntax text={l.text} lang={lang} />}
                    </div>
                  );
                })}
              </section>
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}
