import { useEffect, useState } from "react";
import {
  ArrowRightLeft,
  Undo2,
  ArrowRight,
  ChevronLeft,
  Code2,
  Images,
} from "lucide-react";
import type { Frame } from "../../visual";
import type { Variant } from "../../workspace";
import { Stage } from "../visual/Stage";
import { RestoreDialog } from "../RestoreDialog";
import { WorkspaceDiff } from "./WorkspaceDiff";
import { date, type T } from "../ui";

function FramePair({
  a,
  b,
  t,
  fail,
  rev,
}: {
  a: number;
  b: number;
  t: T;
  fail: (e: unknown) => void;
  rev: number;
}) {
  const [pair, update] = useState<Frame[][]>([[], []]);
  const [ids, pick] = useState([0, 0]);
  useEffect(() => {
    let valid = true;
    Promise.all([a, b].map((id) => window.ark.run({ op: "visual", id })))
      .then((list) => {
        if (valid) update(list.map((r) => r.frames));
      })
      .catch(fail);
    return () => {
      valid = false;
    };
  }, [a, b, rev]);
  const [left, right] = pair.map(
    (frames, i) => frames.find((f) => f.id === ids[i]) || frames[0],
  );
  return (
    <>
      <div className="vbar frameChoice">
        {pair.map((frames, i) => (
          <label key={i}>
            {"AB"[i]}
            <select
              disabled={!frames.length}
              value={ids[i] || frames[0]?.id || ""}
              onChange={(e) =>
                pick(ids.map((id, j) => (i === j ? +e.target.value : id)))
              }
            >
              {!frames.length && (
                <option>{t("Нет кадров", "No frames")}</option>
              )}
              {frames.map((f) => (
                <option key={f.id} value={f.id}>
                  #{f.shot} · {f.route} · {f.device} · {f.width}×{f.height} ·{" "}
                  {date(f.time)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {left && right ? (
        <Stage {...{ a: left, b: right, t, fail }} />
      ) : (
        <div className="empty">
          <Images />
          <p>
            {t(
              "Сохраните по кадру в каждом варианте через «Интерфейс».",
              "Capture a frame in both variants via Visual history.",
            )}
          </p>
        </div>
      )}
    </>
  );
}
export function VariantCompare({
  items,
  initial,
  t,
  rev,
  close,
  fail,
}: {
  items: Variant[];
  initial: number[];
  t: T;
  rev: number;
  close: () => void;
  fail: (e: unknown) => void;
}) {
  const [ids, pick] = useState(initial);
  const [visual, mode] = useState(false);
  const [undo, show] = useState(false);
  const [a, b] = ids.map((id) => items.find((v) => v.id === id));
  if (!a || !b) return <button onClick={close}>{t("Назад", "Back")}</button>;
  return (
    <>
      <div className="vbar branchBar">
        <button onClick={close}>
          <ChevronLeft />
          {t("Варианты", "Variants")}
        </button>
        {ids.map((value, i) => (
          <label key={i}>
            {i === 1 ? <ArrowRight /> : "A"}
            {i === 1 ? "B" : ""}
            <select
              aria-label={i === 0 ? "A" : "B"}
              value={value}
              onChange={(e) =>
                pick(ids.map((id, j) => (j === i ? +e.target.value : id)))
              }
            >
              {items.map((v) => (
                <option key={v.id} value={v.id} disabled={v.id === ids[1 - i]}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button
          title={t("Поменять местами", "Swap")}
          onClick={() => pick([ids[1], ids[0]])}
        >
          <ArrowRightLeft />
        </button>
        <div className="spacer" />
        <button
          className={!visual ? "current" : ""}
          onClick={() => mode(false)}
        >
          <Code2 />
          {t("Код", "Code")}
        </button>
        <button className={visual ? "current" : ""} onClick={() => mode(true)}>
          <Images />
          {t("Интерфейс", "Visual")}
        </button>
      </div>
      {visual ? (
        <FramePair key={ids.join()} a={a.id} b={b.id} {...{ t, fail, rev }} />
      ) : (
        <>
          <div className="vbar transferHint">
            {t(
              "Перенос из A в B · «−» только в A, «+» только в B. Файлы в B не удаляются.",
              "Transfer A to B · − only in A, + only in B. Files in B are never deleted.",
            )}
            <div className="spacer" />
            {b.restore && (
              <button
                className="current undoTransfer"
                onClick={() => show(true)}
              >
                <Undo2 />
                {b.restore.pending
                  ? t("Откатить прерванное", "Roll back interruption")
                  : t("Отменить запись в B", "Undo last write to B")}
              </button>
            )}
          </div>
          <WorkspaceDiff
            a={{ kind: "disk", id: a.id }}
            b={{ kind: "disk", id: b.id }}
            labels={["A · " + a.name, "B · " + b.name]}
            {...{ rev, t }}
            transfer
          />
        </>
      )}
      {undo && (
        <RestoreDialog
          request={{ op: "undo", id: b.id }}
          target={b.name}
          t={t}
          close={() => show(false)}
          done={() => show(false)}
        />
      )}
    </>
  );
}
