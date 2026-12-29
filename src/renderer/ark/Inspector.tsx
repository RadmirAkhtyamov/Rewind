import { context } from "../ai/open";
import { Network } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import {
  GitBranch,
  CalendarDays,
  UserRound,
  CodeXml,
  ChevronDown,
  Image,
  Download,
  Ellipsis,
  Bookmark,
} from "lucide-react";
import { diffLines } from "diff";
import type { Change, Project, Shot, Revision } from "../../shared";
import type { Frame } from "../../visual";
import type { Repository } from "../../workspace";
import { fetchPng, save } from "../visual/Images";
import { date, type T, size } from "../ui";
import { DropdownMenu } from "./index";
import { Glyph } from "./Explorer";
import { Note } from "../SnapshotTools";

const api = window.ark;
type Props = {
  t: T;
  p: Project;
  s: Shot;
  from: number;
  files: Change[];
  path: string;
  repo?: Repository;
  frame?: Frame;
  disk: boolean;
  restore: ReactNode;
  history: (name: string) => void;
  select: (path: string) => void;
  jump: (id: number) => void;
  pause: () => void;
  fail: (e: unknown) => void;
};
function Mini({
  name,
  from,
  to,
  t,
}: {
  name: string;
  from: number;
  to: number;
  t: T;
}) {
  const [lines, set] = useState<{ n: number; kind: string; text: string }[]>(
    [],
  );
  useEffect(() => {
    let valid = true;
    set([]);
    const timer = setTimeout(
      () =>
        Promise.all(
          [from, to].map((id) => api.run({ op: "read", id, path: name })),
        )
          .then(([a, b]) => {
            if (!valid) return;
            let n = 1,
              m = 1;
            const list = [];
            for (const piece of diffLines(a, b, {
              timeout: 18,
              maxEditLength: 1000,
            }) || []) {
              if (piece.added || piece.removed) {
                let i = piece.removed ? n : m;
                for (const text of piece.value
                  .replace(/\n$/, "")
                  .split("\n")
                  .slice(0, 3))
                  list.push({
                    n: i++,
                    kind: piece.removed ? "-" : "+",
                    text: text.slice(0, 300),
                  });
              }
              if (!piece.added) n += piece.count;
              if (!piece.removed) m += piece.count;
              if (list.length >= 2 && list.some((l) => l.kind === "+")) break;
            }
            set(list.slice(0, 6));
          })
          .catch(() => {}),
      110,
    );
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [name, from, to]);
  return lines.length ? (
    <details open>
      <summary>
        <CodeXml />
        {t("Изменения", "Changes")} · {name.split("/").at(-1)}
        <ChevronDown />
      </summary>
      <div className="miniDiff">
        {lines.map((l, i) => (
          <div key={i} className={l.kind === "+" ? "plusLine" : "minusLine"}>
            <em>{l.n}</em>
            <code title={l.text}>
              {l.kind} {l.text}
            </code>
          </div>
        ))}
      </div>
    </details>
  ) : null;
}
export function Inspector({
  t,
  p,
  s,
  from,
  files,
  path,
  repo,
  frame,
  disk,
  restore,
  history,
  select,
  jump,
  pause,
  fail,
}: Props) {
  const [info, set] = useState<{ files: string; lines: string }>(),
    [bytes, length] = useState(0),
    [past, list] = useState<Revision[]>([]),
    [weight, weigh] = useState(0);
  const author = repo?.commits.find((c) => c.hash === s.gitHead)?.author;
  const name = path || files[0]?.path;
  useEffect(() => {
    let valid = true;
    length(0);
    if (frame)
      fetchPng(frame.hash)
        .then((b) => {
          if (valid) length(b.size);
        })
        .catch(() => {});
    return () => {
      valid = false;
    };
  }, [frame?.hash]);
  useEffect(() => {
    let valid = true;
    set(undefined);
    list([]);
    weigh(0);
    const timer = setTimeout(() => {
      if (s.changes <= 100)
        api
          .run({ op: "metrics", shot: s.id })
          .then((a) => {
            if (valid) set(a);
          })
          .catch(() => {});
      if (path) {
        api
          .run({ op: "revisions", id: p.id, path })
          .then((a) => {
            if (valid) list(a);
          })
          .catch(() => {});
        api
          .run({ op: "source", id: p.id, shot: disk ? 0 : s.id, path })
          .then((a) => {
            if (valid) weigh(a.bytes);
          })
          .catch(() => {});
      }
    }, 220);
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [s.id, path, disk]);
  return (
    <div className="inspect">
      <div className="insTitle">
        <h2 title={s.label}>{s.label || t("Автосохранение", "Autosave")}</h2>
        <span>
          <i className={p.active ? "live" : ""} />
          {p.active ? t("Отслеживается", "Tracking") : t("Пауза", "Paused")}
        </span>
        <DropdownMenu
          title={t("Контрольная точка", "Snapshot") + " #" + s.id}
          icon={<Ellipsis />}
        >
          <button
            onClick={() =>
              context({ path: path || name, shot: disk ? 0 : s.id, from })
            }
          >
            <Network />
            {t("Подготовить задачу для ИИ", "Prepare AI task")}
          </button>
          <button onClick={() => api.run({ op: "pin", id: s.id }).catch(fail)}>
            <Bookmark />
            {s.pinned
              ? t("Снять закладку", "Unbookmark")
              : t("Закладка", "Bookmark")}
          </button>
        </DropdownMenu>
      </div>
      {name && (
        <button className="insName" title={name} onClick={() => history(name)}>
          <Glyph path={name} />
          <b>{name.split("/").at(-1)}</b>
          <span>{path && weight ? size(weight) : "Δ " + files.length}</span>
        </button>
      )}
      {path && (
        <details open>
          <summary>
            {t("История файла", "File history")}
            <ChevronDown />
          </summary>
          <code>{path}</code>
          {past.slice(0, 5).map((x) => (
            <button key={x.id} onClick={() => jump(x.id)}>
              #{x.id} · {x.label || date(x.time)}
            </button>
          ))}
        </details>
      )}
      {name && files.some((f) => f.path === name) && (
        <Mini name={name} from={from} to={s.id} t={t} />
      )}
      <div className="meta">
        {s.gitHead && (
          <>
            <span>
              <GitBranch />
              {t("Коммит", "Commit")}
            </span>
            <code>
              {s.gitHead.slice(0, 7)} {s.gitBranch}
            </code>
          </>
        )}
        <span>
          <CalendarDays />
          {t("Дата", "Date")}
        </span>
        <b>{date(s.time)}</b>
        {author && (
          <>
            <span>
              <UserRound />
              {t("Автор", "Author")}
            </span>
            <b>{author}</b>
          </>
        )}
        <span>
          <CodeXml />#{s.id}
        </span>
        <b>
          Δ {s.changes}　{info?.lines}
        </b>
      </div>
      {restore}
      <details>
        <summary>
          {t("Файлы", "Files")} · {files.length}
          <ChevronDown />
        </summary>
        {files.slice(0, 200).map((f) => (
          <button key={f.path} onClick={() => select(f.path)}>
            {f.kind} {f.path}
          </button>
        ))}
      </details>
      {frame && (
        <details>
          <summary>
            <Image />
            {frame.device} · {frame.width}×{frame.height}
            <ChevronDown />
          </summary>
          <p>
            {frame.route} · {date(frame.time)} · {size(bytes)}
          </p>
          <button onClick={() => fetchPng(frame.hash).then(save).catch(fail)}>
            <Download />
            PNG
          </button>
        </details>
      )}
      <details className="notes" open={!!s.note}>
        <summary>
          {t("Заметки", "Notes")}
          <ChevronDown />
        </summary>
        <p>{s.note}</p>
        <Note t={t} shot={s} pause={pause} />
      </details>
    </div>
  );
}
