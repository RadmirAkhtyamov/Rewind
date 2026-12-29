import { Workspace } from "../providers/Workspace";
import { useState } from "react";
import { Copy, Download, ShieldCheck, Check } from "lucide-react";
import { size, type T } from "../ui";
import { format } from "../../ai/scenarios";
import type { Output } from "../../ai/model";
export function Budget({
  t,
  out,
  limit,
}: {
  t: T;
  out: Output;
  limit: number;
}) {
  return (
    <div className="budget">
      <div className="aiRow">
        <b className={out.tokens > limit ? "minus" : ""}>
          ≈ {out.tokens.toLocaleString()} / {limit.toLocaleString()}
        </b>
        <small>{t("оценка токенов", "token estimate")}</small>
      </div>
      <progress max={limit} value={out.tokens} />
      {out.tokens > limit && (
        <div className="minus">
          {t(
            "Закреплённые файлы превышают бюджет. Увеличьте лимит или измените выбор.",
            "Pinned files exceed budget. Raise limit or change selection.",
          )}
        </div>
      )}
      <small>
        {out.prompt.length} {t("симв.", "chars")} ·{" "}
        {out.costs.filter((c) => !c.reason).length}{" "}
        {t("файлов в контексте", "files included")} ·{" "}
        {t("маскировок", "masked")} {out.masked}
      </small>
    </div>
  );
}
export function Preview({
  selection,
  projects,
  t,
  out,
  limit,
  budget,
}: {
  t: T;
  out: Output;
  limit: number;
  selection: import("../../ai/model").Selection;
  projects: import("../../shared").Project[];
  budget: boolean;
}) {
  const [ext, set] = useState("md"),
    [msg, notify] = useState("");
  const [workspace, open] = useState(false);
  async function perform(task: () => Promise<boolean | void>) {
    try {
      notify("");
      if ((await task()) !== false) notify(t("Готово", "Done"));
    } catch {
      notify(
        t(
          "Ошибка. Проверьте доступ и выберите новое имя файла.",
          "Failed. Check permissions and choose a new name.",
        ),
      );
    }
  }
  if (budget)
    return (
      <div className="aiPaper">
        <h2>{t("Бюджет контекста", "Context budget")}</h2>
        <Budget {...{ t, out, limit }} />
        {out.breakdown.map((n, i) => (
          <div className="meterRow" key={i}>
            <span>
              {
                [
                  t("Основной файл", "Main file"),
                  t("Зависимости", "Dependencies"),
                  t("Стили и ресурсы", "Styles and assets"),
                  t("Версия A", "Version A"),
                  t("Инструкции", "Instructions"),
                ][i]
              }
            </span>
            <progress max={out.prompt.length} value={n} />
            <code>{n}</code>
          </div>
        ))}
        <h3>{t("Состав и исключения", "Files and exclusions")}</h3>
        {out.costs.map((c, i) => (
          <div className="cost" key={i}>
            <span>{c.path}</span>
            <small>{size(c.bytes)}</small>
            <b>
              {(
                {
                  budget: t("Вне бюджета", "Over budget"),
                  excluded: t("Исключён", "Excluded"),
                  unchanged: t("Без изменений", "Unchanged"),
                  duplicate: t("Повтор", "Duplicate"),
                  missing: t("Недоступен", "Unavailable"),
                } as Record<string, string>
              )[c.reason] || c.chars + " " + t("симв.", "chars")}
            </b>
          </div>
        ))}
        <p>
          {t(
            "Пропущено при разборе A и B до выбора файлов",
            "Skipped before selection across A and B",
          )}{" "}
          · {out.skipped}
        </p>
      </div>
    );
  const text = format(out, ext);
  return (
    <div className="aiPreview">
      <div className="aiRow wrap">
        <select
          value={ext}
          onChange={(e) => {
            set(e.target.value);
            notify("");
          }}
        >
          {["md", "txt", "json"].map((x) => (
            <option key={x} value={x}>
              {x === "md" ? "Markdown" : x.toUpperCase()}
            </option>
          ))}
        </select>
        <button onClick={() => perform(() => window.ark.copyContext(text))}>
          <Copy />
          {t("Копировать", "Copy")}
        </button>
        <button
          className="primary aiExport"
          onClick={() => perform(() => window.ark.saveAI(text, ext))}
        >
          <Download />
          {t("Экспорт", "Export")}
        </button>
        <button className="openProvider" onClick={() => open(true)}>
          AI Workspace
        </button>
        {workspace && (
          <Workspace
            {...{ selection, projects, t, out }}
            close={() => open(false)}
          />
        )}
        <small role="status">
          {msg === t("Готово", "Done") && <Check />}
          {msg}
        </small>
      </div>
      {out.costs.some((c) => c.reason) && (
        <div className="aiWarn">
          {t("Не включено файлов", "Files omitted")} ·{" "}
          {out.costs.filter((c) => c.reason).length} ·{" "}
          {t("Подробнее в разделе «Бюджет»", "See Budget for details")}
        </div>
      )}
      <p className="aiWarn">
        <ShieldCheck />{" "}
        {t(
          "Проверьте данные перед передачей. Автомаскирование не гарантирует удаление всех секретов.",
          "Review before sharing. Masking may miss secrets.",
        )}{" "}
        · {out.masked}
      </p>
      <div className="aiPaper">
        {ext === "md" ? (
          out.sections.map((x, i) => (
            <div key={i}>
              <div className="aiRow">
                <h3>
                  {i + 1}. {x.title}
                </h3>
                <button
                  title={t("Скопировать раздел", "Copy section")}
                  onClick={() =>
                    perform(() =>
                      window.ark.copyContext(x.title + "\n" + x.text),
                    )
                  }
                >
                  <Copy />
                </button>
              </div>
              <pre>{x.text.trim() || "—"}</pre>
            </div>
          ))
        ) : (
          <pre>{text}</pre>
        )}
      </div>
    </div>
  );
}
