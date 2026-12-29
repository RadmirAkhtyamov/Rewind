import { useState } from "react";
import { Star, Trash2 } from "lucide-react";
import type { State, Usage, Prefs } from "../../providers/model";
import { type Props, type Run, message, money, Field } from "./common";
import { Dialog } from "../ark";
import { ExportText, Markdown } from "./Response";
import type { T } from "../ui";
export function Limits({
  projects,
  t,
  p,
  run,
}: Props & { p: Prefs; run: Run }) {
  const [v, set] = useState(p),
    [saved, done] = useState(false);
  function patch(next: Partial<Prefs>) {
    done(false);
    set({ ...v, ...next });
  }
  const labels = {
    bytes: t("Размер запроса, байт", "Request size, bytes"),
    output: t("Выходные токены", "Output tokens"),
    per: t("На запрос", "Per request"),
    daily: t("За день", "Daily"),
    monthly: t("За месяц", "Monthly"),
  };
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        done(!(await run({ op: "prefs", prefs: v })).error);
      }}
    >
      <div className="pvHint">
        {t(
          "Денежные лимиты в USD действуют только для сетевых запросов Rewind. 0 отключает лимит. Оценка может отличаться от счёта. Пороги предупреждений — 50%, 80% и 100%.",
          "USD limits cover Rewind network requests only. Zero disables a limit. Estimates may differ from invoices. Alerts at 50%, 80% and 100%.",
        )}
      </div>
      {(Object.keys(labels) as Array<keyof typeof labels>).map((k) => (
        <Field
          key={k}
          label={labels[k]}
          min={+(k === "bytes" || k === "output")}
          step={k === "bytes" || k === "output" ? 1 : 0.000001}
          value={v[k]}
          set={(n) => patch({ [k]: n })}
        />
      ))}
      {projects.map((x) => (
        <Field
          key={x.id}
          label={x.name + " · " + t("за месяц", "monthly")}
          value={v.projects[x.id] ?? 0}
          step={0.000001}
          set={(n) => patch({ projects: { ...v.projects, [x.id]: n } })}
        />
      ))}
      <label>
        {t("Блокировать при превышении бюджета", "Block over-budget requests")}
        <input
          type="checkbox"
          checked={v.hard}
          onChange={(e) => patch({ hard: e.target.checked })}
        />
      </label>
      <div className="pvRow">
        <button className="primary">{t("Сохранить", "Save")}</button>
        {saved && t("Сохранено", "Saved")}
      </div>
    </form>
  );
}
export function Stats({ u, t }: { u: Usage; t: T }) {
  return (
    <small>
      {u.name} · {u.model} · {message(t, u.status)} · {u.ms} ms ·{" "}
      {t("Вход", "Input")} {u.input ?? "≈" + u.estimatedIn} ·{" "}
      {t("Выход", "Output")}{" "}
      {u.output ?? (u.estimatedOut ? "≈" + u.estimatedOut : "—")}{" "}
      {u.cached != null && " · " + t("Кэш ", "Cached ") + u.cached}{" "}
      {u.written != null && " · " + t("Запись ", "Write ") + u.written}{" "}
      {u.reasoning != null &&
        " · " + t("Рассуждения ", "Reasoning ") + u.reasoning}{" "}
      ·{" "}
      {u.local
        ? t("Локально", "Local")
        : u.cost == null
          ? t("Нет данных", "No data")
          : (u.actual == null ? "≈ " : "") + money(u.cost)}
    </small>
  );
}
export function Ledger({
  t,
  state,
  projects,
  history,
  run,
}: Props & { state: State; history: boolean; run: Run }) {
  const [q, find] = useState(""),
    [fav, favorite] = useState(false),
    [project, pick] = useState(""),
    [model, choose] = useState(""),
    [provider, select] = useState(""),
    [days, period] = useState(history ? -1 : 7),
    [from, start] = useState(""),
    [to, end] = useState(""),
    [confirm, ask] = useState(""),
    [view, open] = useState<{ u: Usage; text?: string; body?: string }>(),
    [limit, more] = useState(60);
  const all = state.usage,
    projectName = (id: number) =>
      projects.find((x) => x.id === id)?.name || "#" + id;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const since =
    days < 0
      ? 0
      : days
        ? d.setDate(d.getDate() - days + 1)
        : from
          ? Date.parse(from + "T00:00")
          : 0;
  const until = !days && to ? Date.parse(to + "T23:59:59.999") : Infinity;
  const rows = all.filter(
    (u) =>
      u.time >= since &&
      u.time <= until &&
      (!project || project === String(u.project)) &&
      (!model || model === u.model) &&
      (!provider || provider === u.name) &&
      (!fav || u.favorite) &&
      [projectName(u.project), u.name, u.model, message(t, u.status)]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const remote = rows.filter((u) => !u.local);
  function filter(
    label: string,
    list: string[],
    value: string,
    change: (v: string) => void,
    isProject = false,
  ) {
    return (
      <select value={value} onChange={(e) => change(e.target.value)}>
        <option value="">{label}</option>
        {[...new Set(list)].map((x) => (
          <option key={x} value={x}>
            {isProject ? projectName(+x) : x}
          </option>
        ))}
      </select>
    );
  }
  const total = (a: Usage[], field: "input" | "output") =>
    a.length && a.every((u) => u[field] != null)
      ? a.reduce((s, u) => s + u[field]!, 0)
      : "—";
  return (
    <>
      <div className="pvRow">
        <select value={days} onChange={(e) => period(+e.target.value)}>
          {[-1, 1, 7, 30, 0].map((n, i) => (
            <option key={n} value={n}>
              {
                [
                  t("Всё время", "All time"),
                  t("Сегодня", "Today"),
                  t("7 дней", "7 days"),
                  t("30 дней", "30 days"),
                  t("Период", "Custom"),
                ][i]
              }
            </option>
          ))}
        </select>
        {days === 0 && (
          <>
            <input
              type="date"
              value={from}
              onChange={(e) => start(e.target.value)}
            />
            <input
              type="date"
              value={to}
              onChange={(e) => end(e.target.value)}
            />
          </>
        )}
        {filter(
          t("Проекты", "Projects"),
          all.map((u) => String(u.project)),
          project,
          pick,
          true,
        )}
        {filter(
          t("Провайдеры", "Providers"),
          all.map((u) => u.name),
          provider,
          select,
        )}
        {filter(
          t("Модели", "Models"),
          all.map((u) => u.model),
          model,
          choose,
        )}
      </div>
      {history ? (
        <div className="pvRow">
          <input
            type="search"
            placeholder={t("Поиск по записям", "Search metadata")}
            value={q}
            onChange={(e) => find(e.target.value)}
          />
          <button
            className={fav ? "current" : ""}
            onClick={() => favorite(!fav)}
          >
            <Star />
            {t("Избранное", "Favorites")}
          </button>
          <button disabled={!all.length} onClick={() => ask("all")}>
            {t("Очистить всё", "Clear all")}
          </button>
        </div>
      ) : (
        <>
          <div className="pvFacts">
            {[
              t("Локально", "Local"),
              t("Сетевые", "Network"),
              t("Вход", "Input"),
              t("Выход", "Output"),
              t("Сеть · USD", "Network · USD"),
            ].map((x, i) => (
              <div key={x}>
                <small>{x}</small>
                <strong>
                  {
                    [
                      rows.length - remote.length,
                      remote.length,
                      total(rows, "input"),
                      total(rows, "output"),
                      remote.length && remote.every((u) => u.cost != null)
                        ? (remote.some((u) => u.actual == null) ? "≈ " : "") +
                          money(remote.reduce((n, u) => n + u.cost!, 0))
                        : "—",
                    ][i]
                  }
                </strong>
              </div>
            ))}
          </div>
          <small>
            {t(
              "Токены по данным сервера. ≈ оценка, прочерк — нет полных данных. Итоги по сохранённой истории.",
              "Server token totals. ≈ estimated, dash means incomplete data. Totals include retained history.",
            )}
          </small>
        </>
      )}
      {!rows.length && (
        <p>{t("Нет запросов с такими условиями", "No matching requests")}</p>
      )}
      {rows.slice(0, limit).map((u) => (
        <div key={u.id} className="pvItem">
          <div className="pvRow">
            <strong>{projectName(u.project)}</strong>
            <small>{new Date(u.time).toLocaleString(t("ru", "en"))}</small>
            <span style={{ flex: 1 }} />
            {history && (
              <>
                <button
                  title={t("Избранное", "Favorite")}
                  onClick={() => run({ op: "star", id: u.id })}
                >
                  <Star fill={u.favorite ? "currentColor" : "none"} />
                </button>
                <button
                  onClick={async () => {
                    const r = await run({ op: "detail", id: u.id });
                    if (!r.error) open({ u, ...r });
                  }}
                >
                  {t("Открыть", "Open")}
                </button>
                <button
                  title={t("Удалить", "Remove")}
                  onClick={() => ask(u.id)}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </div>
          <Stats {...{ u, t }} />
        </div>
      ))}
      {limit < rows.length && (
        <button onClick={() => more(limit + 60)}>{t("Ещё", "More")}</button>
      )}
      {confirm && (
        <Dialog
          t={t}
          close={() => ask("")}
          heading={
            confirm === "all"
              ? t("Удалить всю историю?", "Clear all history?")
              : t("Удалить запись?", "Delete entry?")
          }
        >
          <p>
            {t("Лимиты расходов сохранятся.", "Budget counters are retained.")}
          </p>
          <button
            className="primary"
            onClick={() => {
              void run(
                confirm === "all"
                  ? { op: "clear" }
                  : { op: "delete", id: confirm },
              );
              ask("");
            }}
          >
            {t("Удалить", "Delete")}
          </button>
        </Dialog>
      )}
      {view && (
        <Dialog t={t} close={() => open(undefined)} heading={view.u.name}>
          <div className="pv pvDetail">
            <Stats u={view.u} t={t} />
            {view.text ? (
              <Markdown t={t} text={view.text} />
            ) : (
              <p>{t("Текст не сохранялся", "No response retained")}</p>
            )}
            {view.body && (
              <details>
                <summary>{t("Контекст", "Context")}</summary>
                <pre>{view.body}</pre>
              </details>
            )}
            <ExportText
              t={t}
              text={view.text || view.body || JSON.stringify(view.u, null, 2)}
            />
          </div>
        </Dialog>
      )}
    </>
  );
}
