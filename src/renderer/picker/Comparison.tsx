import { useEffect, useState } from "react";
import { matcher, counterpart } from "../../picker/match";
import type {
  Candidate,
  ElementInfo as Node,
  Layout,
} from "../../picker/model";
import type { Frame } from "../../visual";
import { Dialog } from "../ark";
import type { T } from "../ui";
import { Stage } from "../visual/Stage";
import { size, area } from "./Overlay";

export function useTarget(
  id: number,
  frame: Frame | undefined,
  c: Candidate,
  node: Node,
) {
  type Result = {
    other?: Frame;
    match?: Node;
    pending: boolean;
    available?: boolean;
  };
  const [result, set] = useState<Result>({ pending: true });
  useEffect(() => {
    let valid = true;
    if (!frame) {
      set({ pending: false });
      return;
    }
    set({ pending: true });
    const ref = { id, shot: frame.shot };
    Promise.all([
      window.ark.run({ op: "elements", frame: frame.id }),
      window.ark.ai({ op: "index", ref, priority: c.path, force: false }),
    ])
      .then(([structure, index]) => {
        if (!valid) return;
        const available = index.units.some(
          (u) =>
            u.path === c.path &&
            (!c.name || u.symbols.some((s) => s.name === c.name)),
        );
        const manual = structure.bindings.filter(
          (v) => v.path === c.path && v.name === c.name && v.area,
        );
        const match =
          available && structure.layout
            ? counterpart(
                structure.layout,
                node,
                c,
                matcher(index, structure),
                structure.bindings,
              )
            : manual.length === 1
              ? area(manual[0].area!, manual[0].node)
              : undefined;
        set({ other: frame, match, available, pending: false });
      })
      .catch(() => {
        if (valid) set({ other: frame, available: false, pending: false });
      });
    return () => {
      valid = false;
    };
  }, [frame?.id, c.confidence]);
  return result;
}
export function Comparison({
  b,
  other,
  node,
  match,
  t,
  fail,
  styles,
  close,
  go,
}: {
  b: Frame;
  other: Frame;
  node: Node;
  match?: Node;
  layout: Layout;
  styles: string[];
  t: T;
  fail: (e: unknown) => void;
  close: () => void;
  go: (path?: string) => void;
}) {
  return (
    <Dialog
      t={t}
      close={close}
      heading={t("Сравнение элемента", "Element comparison")}
    >
      <div className="regionCompare">
        <div className="pickActions">
          <b>
            A #{b.shot} · {size(node.box)}
          </b>
          <b>
            B #{other.shot} · {match ? size(match.box) : "—"}
          </b>
          {match ? (
            <code>
              Δ X {Math.round(match.box.x - node.box.x)}　Y{" "}
              {Math.round(match.box.y - node.box.y)}
            </code>
          ) : (
            <span>
              {t(
                "Связь не подтверждена. Показаны полные кадры.",
                "Link unconfirmed. Showing entire frames.",
              )}
            </span>
          )}
        </div>
        <Stage
          a={b}
          b={other}
          regions={match ? [node.box, match.box] : undefined}
          {...{ t, fail }}
        />
        <div className="pickActions">
          <button className="primary" onClick={() => go()}>
            {t("Сравнить код", "Compare source")}
          </button>
          {styles.map((path) => (
            <button key={path} onClick={() => go(path)}>
              {path}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
