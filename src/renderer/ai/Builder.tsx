import { useEffect, useState } from "react";
import { LibraryBig, Pin, Plus, FileText, X, LockKeyhole } from "lucide-react";
import type { Pair, Unit, Output } from "../../ai/model";
import type { Project, Shot } from "../../shared";
import { scenarios, profiles } from "../../ai/scenarios";
import { related } from "../../ai/relations";
import type { Task } from "./Library";
import { Budget } from "./Preview";
import { date, type T } from "../ui";
export function Builder({
  task: s,
  patch,
  t,
  projects,
  shots,
  map,
  modal,
  build,
  out,
  custom,
  select,
  busy,
  sourceLinks,
}: {
  sourceLinks: string[];
  task: Task;
  patch: (p: Partial<Task>) => void;
  t: T;
  projects: Project[];
  shots: Shot[];
  map: Map<string, Unit>;
  modal: (v: string) => void;
  build: () => void;
  out?: Output;
  custom: string[][];
  select: (n: number) => void;
  busy: boolean;
}) {
  const [others, list] = useState<Shot[]>([]),
    [warning, error] = useState(false);
  useEffect(() => {
    let valid = true;
    list([]);
    error(false);
    if (s.from.id !== s.to.id)
      window.ark
        .run({ op: "history", id: s.from.id })
        .then((a) => {
          if (valid) list(a);
        })
        .catch(() => {
          if (valid) error(true);
        });
    return () => {
      valid = false;
    };
  }, [s.from.id]);
  function version(pair: Pair, a: boolean) {
    return (
      <label className="aiRow">
        <b>{a ? "A" : "B"}</b>
        <select
          aria-label={a ? "A" : "B"}
          value={pair.commit || pair.shot}
          onChange={(e) => {
            const ref = { id: pair.id, shot: +e.target.value };
            patch(a ? { from: ref, oldPath: undefined } : { to: ref });
          }}
        >
          {pair.commit && (
            <option value={pair.commit}>Git · {pair.commit.slice(0, 8)}</option>
          )}
          <option value="0">{t("Рабочие файлы", "Working tree")}</option>
          {(pair.id === s.to.id ? shots : others).map((v) => (
            <option key={v.id} value={v.id}>
              #{v.id} · {v.label || date(v.time)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const rows = [...scenarios, ...custom];
  const deps = Array.from(
    new Set([
      ...sourceLinks,
      ...s.files.flatMap((f, i) =>
        Array.from(related(map, f, s.depth, false, i ? "" : s.symbol).keys()),
      ),
    ]),
  ).filter((p) => !s.files.includes(p));
  return (
    <>
      <div className="aiRow aiHeading">
        <b>AI Context</b>
        <button
          title={t("Конфиденциальность", "Privacy")}
          onClick={() => modal("privacy")}
        >
          <LockKeyhole />
        </button>
      </div>
      <div className="aiForm aiScroll">
        <label>{t("Сценарий", "Scenario")}</label>
        <div className="aiRow">
          <select value={s.scenario} onChange={(e) => select(+e.target.value)}>
            {rows.map((r, i) => (
              <option value={i} key={i}>
                {r[s.en ? 1 : 0]}
              </option>
            ))}
          </select>
          <button
            className="aiLibrary"
            title={t("Библиотека", "Library")}
            onClick={() => modal("library")}
          >
            <LibraryBig />
          </button>
        </div>
        <small>
          {s.template
            .replaceAll("{component}", s.symbol || s.files[0] || "…")
            .replaceAll("{file}", s.files[0] || "…")}
        </small>
        <label>{t("Исходная и целевая версии", "Source and target")}</label>
        {projects.length > 1 && (
          <select
            title={t("Проект A", "Source project")}
            value={s.from.id}
            onChange={(e) =>
              patch({
                from: { id: +e.target.value, shot: 0 },
                oldPath: undefined,
              })
            }
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                A · {p.name}
              </option>
            ))}
          </select>
        )}
        {warning && (
          <small className="minus">
            {t("История недоступна", "History unavailable")}
          </small>
        )}
        {version(s.from, true)}
        {version(s.to, false)}
        <details open>
          <summary>
            {t("Закреплено", "Pinned")} · {s.files.length}
          </summary>
          {s.files.map((n, i) => (
            <div className="aiRow pinned" key={n}>
              <Pin />
              <strong title={n}>{n.split("/").at(-1)}</strong>
              {i > 0 && (
                <button
                  title={t("Открепить", "Unpin")}
                  onClick={() =>
                    patch({ files: s.files.filter((x) => x !== n) })
                  }
                >
                  <X />
                </button>
              )}
            </div>
          ))}
        </details>
        <div className="aiRow">
          <label>{t("Глубина связей", "Link depth")}</label>
          <select
            value={s.depth}
            onChange={(e) => patch({ depth: +e.target.value })}
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </div>
        <details>
          <summary>
            {t("Зависимости A и B", "Dependencies A and B")} · {deps.length}
          </summary>
          {deps.map((n) => (
            <div key={n} className="aiRow">
              <input
                type="checkbox"
                checked={!s.omit.includes(n)}
                onChange={() =>
                  patch({
                    omit: s.omit.includes(n)
                      ? s.omit.filter((x) => x !== n)
                      : [...s.omit, n],
                  })
                }
              />
              <strong title={n}>{n}</strong>
              <button
                title={t("Закрепить", "Pin")}
                onClick={() => patch({ files: [...s.files, n] })}
              >
                <Plus />
              </button>
            </div>
          ))}
        </details>
        <select
          value={s.mode}
          onChange={(e) => patch({ mode: e.target.value as Task["mode"] })}
        >
          {[
            t("Смешанный режим", "Smart mix"),
            t("Файлы целиком", "Full files"),
            t("Только изменения", "Diff only"),
            t("Структура и сигнатуры", "Outline"),
          ].map((x, i) => (
            <option key={x} value={["smart", "full", "diff", "outline"][i]}>
              {x}
            </option>
          ))}
        </select>
        <label>{t("Инструкции", "Instructions")}</label>
        <textarea
          rows={3}
          value={s.instructions}
          onChange={(e) => patch({ instructions: e.target.value })}
          placeholder={t("Что важно сохранить?", "What must be preserved?")}
        />
        <label>{t("Формат текста · язык", "Text format · language")}</label>
        <div className="aiRow">
          <select
            value={s.profile}
            onChange={(e) => patch({ profile: e.target.value })}
          >
            {profiles.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            value={s.en ? "en" : "ru"}
            onChange={(e) => {
              const en = e.target.value === "en";
              patch({
                en,
                template: rows[s.scenario]?.[en ? 3 : 2] || s.template,
              });
            }}
          >
            <option value="ru">RU</option>
            <option value="en">EN</option>
          </select>
        </div>
        <label>{t("Бюджет токенов", "Token budget")}</label>
        <div className="aiRow">
          <select
            value={s.budget}
            onChange={(e) => patch({ budget: +e.target.value })}
          >
            {[8, 16, 32, 64, 128].map((x) => (
              <option key={x} value={x * 1024}>
                {x}K
              </option>
            ))}
            {![8, 16, 32, 64, 128].includes(s.budget / 1024) && (
              <option value={s.budget}>{t("Свой", "Custom")}</option>
            )}
          </select>
          <input
            type="number"
            min={128}
            max={500000}
            value={s.budget || ""}
            onChange={(e) => patch({ budget: +e.target.value })}
          />
        </div>
      </div>
      <div className="aiFoot">
        {out ? (
          <Budget t={t} out={out} limit={s.budget} />
        ) : (
          <small>
            <LockKeyhole /> {t("Локальная сборка", "Built locally")} ·{" "}
            {s.budget.toLocaleString()} {t("токенов", "tokens")}
          </small>
        )}
        <button
          className="primary makePrompt"
          disabled={
            busy || !s.files.length || s.budget < 128 || s.budget > 500000
          }
          onClick={build}
        >
          <FileText />
          {t("Сформировать", "Build context")}
        </button>
      </div>
    </>
  );
}
