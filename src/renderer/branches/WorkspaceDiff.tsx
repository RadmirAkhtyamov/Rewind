import { useEffect, useState } from "react";
import { ArrowRight, FileDiff } from "lucide-react";
import type { Ref, Comparison } from "../../workspace";
import { Compare } from "../Compare";
import { FileTree } from "../FileTree";
import { RestoreDialog, type Intent } from "../RestoreDialog";
import { problem, type T } from "../ui";

export function WorkspaceDiff({
  a,
  b,
  t,
  labels,
  rev,
  transfer = false,
  path = "",
}: {
  a: Ref;
  b: Ref;
  t: T;
  labels: [string, string];
  rev: number;
  transfer?: boolean;
  path?: string;
}) {
  const [result, set] = useState<Comparison>();
  const [error, warn] = useState("");
  const [selected, select] = useState<string[]>([]);
  const [file, pick] = useState("");
  const [query, filter] = useState("");
  const [limit, more] = useState(300);
  const [pair, show] = useState<[string, string]>();
  const [message, tell] = useState("");
  const [intent, dialog] = useState<Intent>();
  const key = JSON.stringify([a, b]);
  useEffect(() => {
    let valid = true;
    warn("");
    set(undefined);
    select([]);
    filter("");
    pick(path);
    window.ark
      .run({ op: "compareRefs", a, b })
      .then((r) => {
        if (valid) set(r);
      })
      .catch((e) => {
        if (valid) warn(problem(e, t));
      });
    return () => {
      valid = false;
    };
  }, [key, rev]);
  useEffect(() => {
    pick(path);
    filter("");
  }, [path]);
  const files =
    result?.files.filter((f) =>
      f.path.toLowerCase().includes(query.toLowerCase()),
    ) || [];
  const missing =
    file && file === path && !query && !files.some((f) => f.path === file);
  const current =
    files.find((f) => f.path === file) || (missing ? undefined : files[0]);
  const name = current?.path;
  useEffect(() => {
    let valid = true;
    tell("");
    show(undefined);
    if (name && result)
      window.ark
        .run({ op: "refFile", token: result.token, path: name })
        .then((data) => {
          if (valid) show(data);
        })
        .catch((e) => {
          if (valid) tell(problem(e, t));
        });
    return () => {
      valid = false;
    };
  }, [name, result]);
  function plan(paths: string[]) {
    if (result)
      dialog({
        op: "transfer",
        id: b.id,
        source: a.id,
        paths,
        comparison: result.token,
      });
  }
  const paths = selected.length
    ? selected
    : name && current?.kind !== "+"
      ? [name]
      : [];
  return (
    <div className="workspace refDiff">
      <div className="files">
        <div className="strip">
          <FileDiff />
          {t("Различия", "Changes")} · {result?.files.length ?? "…"}
          <span title={t("Совпадают", "Identical")}>
            ＝ {result?.same ?? 0}
          </span>
        </div>
        <input
          value={query}
          onChange={(e) => filter(e.target.value)}
          placeholder={t("Фильтр файлов", "Filter files")}
        />
        {transfer && (
          <button
            className="primary transferAction"
            disabled={!paths.length}
            onClick={() => plan(paths)}
          >
            <ArrowRight />
            {t("Перенести", "Transfer")} · {paths.length}
          </button>
        )}
        <FileTree
          files={files.slice(0, limit)}
          current={current}
          choose={pick}
          t={t}
          checked={selected}
          toggle={(n) =>
            select((items) =>
              items.includes(n) ? items.filter((v) => v !== n) : [...items, n],
            )
          }
          left
          transfer={transfer}
          restore={transfer ? (n) => plan([n]) : undefined}
        />
        {files.length > limit && (
          <button onClick={() => more(limit + 300)}>{t("Ещё", "More")}</button>
        )}
      </div>
      <div className="viewer">
        <div className="strip">
          <code title={name}>{name || "—"}</code>
          <span className="fileStats">
            <b className="ok">
              +{result?.files.filter((f) => f.kind === "+").length || 0}
            </b>{" "}
            ~{result?.files.filter((f) => f.kind === "~").length || 0}{" "}
            <b className="minus">
              −{result?.files.filter((f) => f.kind === "-").length || 0}
            </b>
          </span>
        </div>
        {error || message ? (
          <p className="notice">{error || message}</p>
        ) : !result ? (
          <p>…</p>
        ) : !current ? (
          <div className="empty">
            {missing
              ? t(
                  "Файл исключён или совпадает с базой",
                  "File excluded or identical to base",
                )
              : t("Нет различий по фильтру", "No matching changes")}
          </div>
        ) : pair ? (
          <Compare
            key={result.token + current.path}
            t={t}
            pair={pair}
            path={current.path}
            labels={labels}
          />
        ) : (
          <p>…</p>
        )}
      </div>
      {intent && (
        <RestoreDialog
          request={intent}
          target={labels[1]}
          t={t}
          close={() => dialog(undefined)}
          done={() => {
            dialog(undefined);
            select([]);
          }}
        />
      )}
    </div>
  );
}
