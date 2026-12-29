import type { Report, Unit } from "../../ai/model";
import { impact } from "../../ai/relations";
import type { T } from "../ui";
import { date } from "../ui";
import { GitBranch, Clock3 } from "lucide-react";
export function Insights({
  unit,
  map,
  symbol,
  t,
  data,
  go,
}: {
  unit: Unit;
  map: Map<string, Unit>;
  symbol: string;
  t: T;
  data: Report;
  go: (n: string) => void;
}) {
  const stats = impact(map, unit.path, symbol);
  const rows: [string, string[]][] = [
    [t("Используют напрямую", "Direct consumers"), stats.uses],
    [t("Импортирующие файлы", "Importing files"), stats.direct],
    [t("Косвенные связи", "Indirect links"), stats.indirect],
    [t("Зависимости", "Dependencies"), unit.edges],
    [t("Связанные стили", "Styles"), stats.styles],
    [t("Типы и интерфейсы", "Types and interfaces"), data.shared],
    [t("Изменения параметров и типов", "Prop and type changes"), data.props],
    [
      t("Удалённые используемые экспорты", "Removed referenced exports"),
      data.removed,
    ],
    [t("Не удалось разрешить", "Unresolved"), unit.missing],
    [t("Внешние импорты", "External imports"), unit.external],
    [t("Классы", "Classes"), unit.classes],
  ];
  return (
    <div className="aiPaper">
      <h2>{symbol || unit.path}</h2>
      <p>
        {t(
          "Статическая оценка потенциального влияния. Косвенные связи относятся ко всему модулю.",
          "Static impact estimate. Indirect links are module-wide.",
        )}
      </p>
      {unit.cycle && (
        <p className="minus">
          {t("Файл входит в цикл импортов", "Import cycle detected")}
        </p>
      )}
      {rows.map(([label, items]) => (
        <details open={items.length > 0 && items.length < 9} key={label}>
          <summary>
            {label} · {items.length}
          </summary>
          {items.map((n, i) =>
            map.has(n) ? (
              <button key={i} onClick={() => go(n)}>
                {n}
              </button>
            ) : (
              <pre key={i}>{n}</pre>
            ),
          )}
        </details>
      ))}
    </div>
  );
}
export function HistoryView({
  t,
  data,
  assign,
  timeline,
  match,
}: {
  t: T;
  data: Report;
  assign: (shot: number, target: boolean, path: string, name: string) => void;
  timeline: (shot: number) => void;
  match: (path: string, shot: number) => void;
}) {
  const list = data.history;
  return (
    <div className="aiPaper">
      <h2>
        {t("История изменений", "Change history")} · {list.length}
      </h2>
      {!!list.length && (
        <p>
          {date(list[0].time)} → {date(list.at(-1)!.time)}
        </p>
      )}
      {list
        .slice()
        .reverse()
        .map((v) => (
          <div key={v.shot} className="revision">
            <div className="aiRow wrap">
              <b>
                #{v.shot} · {v.label || date(v.time)}
              </b>
              <small>{date(v.time)}</small>
              <button
                title={t("К точке", "Open snapshot")}
                onClick={() => timeline(v.shot)}
              >
                <Clock3 />
              </button>
            </div>
            {v.git && (
              <small title={v.git}>
                <GitBranch />
                {v.git.slice(0, 9)}
              </small>
            )}
            {v.path ? (
              <>
                <div className="aiRow wrap">
                  <code>{v.path}</code>
                  <span className="aiPlus">+{v.added}</span>
                  <span className="minus">−{v.removed}</span>
                  <small>
                    {t("Сходство", "Match")} {v.confidence}%
                  </small>
                  {[false, true].map((target) => (
                    <button
                      key={String(target)}
                      onClick={() => assign(v.shot, target, v.path, v.name)}
                    >
                      {target ? "→ B" : "→ A"}
                    </button>
                  ))}
                </div>
                {[...v.delta, ...v.style].map((x, i) => (
                  <div key={i}>
                    <small>{x}</small>
                  </div>
                ))}
              </>
            ) : (
              <>
                <p>
                  {t("Неоднозначное совпадение", "Ambiguous match")} ·{" "}
                  {v.confidence}%
                </p>
                {v.alternatives.map((n) => (
                  <button key={n} onClick={() => match(n, v.shot)}>
                    {n} → A
                  </button>
                ))}
              </>
            )}
          </div>
        ))}
    </div>
  );
}
