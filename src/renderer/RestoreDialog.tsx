import { partial } from "../delta";
import { useEffect, useId, useRef, useState, useMemo } from "react";
import { ShieldCheck, X } from "lucide-react";
import type { Request, RestorePlan } from "../shared";
import { Compare } from "./Compare";
import { size, problem, type T } from "./ui";

export type Intent = Extract<Request, { op: "plan" | "undo" | "transfer" }>;
export function RestoreDialog({
  request,
  target,
  t,
  close,
  done,
}: {
  request: Intent;
  target: string;
  t: T;
  close: () => void;
  done: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const summary = useId();
  const [plan, set] = useState<RestorePlan>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [accept, confirm] = useState(false);
  const [index, pick] = useState(0);
  const [pair, show] = useState<[string, string]>();
  const [selected, select] = useState<number[]>([]);
  const [fragmentMode, fragments] = useState(false);
  const [resultOnly, result] = useState(false);
  const projected = useMemo(() => {
    if (!resultOnly || !pair || !selected.length) return pair;
    try {
      return [pair[0], partial(pair[0], pair[1], selected)];
    } catch {
      return undefined;
    }
  }, [pair, selected, resultOnly]);
  const item = plan?.entries[index];
  const transfer = request.op === "transfer";
  const undo = request.op === "undo";
  const action = !plan?.entries.length
    ? t("Завершить отмену", "Finish undo")
    : undo
      ? plan.proposalUndo
        ? t("Отменить запись предложения", "Undo proposal changes")
        : t("Отменить восстановление", "Undo restore")
      : transfer
        ? selected.length
          ? t("Перенести фрагменты", "Transfer hunks")
          : t("Перенести файлы", "Transfer files")
        : selected.length
          ? t("Восстановить фрагменты", "Restore hunks")
          : plan.entries.length === 1
            ? t("Восстановить файл", "Restore file")
            : t("Восстановить файлы", "Restore files");
  const danger =
    !!plan?.skipped.length ||
    !!plan?.entries.some((e) => e.conflict || !e.after);
  const selectHunks =
    !undo &&
    plan?.entries.length === 1 &&
    item?.before &&
    item?.after &&
    !item.binary;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    window.ark
      .run(request)
      .then(set)
      .catch((e) => warn(problem(e, t)));
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let valid = true;
    show(undefined);
    if (plan && item && !item.binary)
      window.ark
        .run({ op: "inspect", token: plan.token, path: item.path })
        .then((data) => {
          if (valid) show(data);
        })
        .catch((e) => {
          if (valid) warn(problem(e, t));
        });
    return () => {
      valid = false;
    };
  }, [plan, item]);
  async function apply() {
    if (!plan) return;
    wait(true);
    try {
      await window.ark.run({
        op: "apply",
        token: plan.token,
        accept,
        hunks: selected.length ? selected : undefined,
      });
      done();
    } catch (e) {
      warn(problem(e, t));
      wait(false);
    }
  }
  return (
    <dialog
      className="restore"
      aria-labelledby={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="dialogTitle">
        <h3 id={title}>
          {transfer
            ? t("Перенос в выбранный вариант", "Transfer to target variant")
            : undo
              ? plan?.proposalUndo
                ? t("Отмена записи предложения", "Undo proposal changes")
                : t("Отмена восстановления", "Undo restore")
              : t("Восстановление в проект", "Restore to project")}{" "}
          {plan && !transfer && " · #" + plan.shot}
        </h3>
        <button title={t("Закрыть", "Close")} disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {error ? (
        <p role="alert" className="minus">
          {error}
        </p>
      ) : !plan ? (
        <p>{t("Сверяем файлы на диске…", "Checking working files…")}</p>
      ) : (
        <>
          <p>
            {t(
              "Сохраните правки в редакторе и приостановите внешнюю запись. Перед записью будет создана защитная точка.",
              "Save editor buffers and pause external writes. A safety snapshot will be created before writing.",
            )}
          </p>
          {!!plan.skipped.length && (
            <label className="warning">
              <input
                type="checkbox"
                checked={accept}
                onChange={(e) => confirm(e.target.checked)}
              />
              <span>
                {plan.proposalUndo
                  ? t(
                      "Сохранить поздние правки в перечисленных файлах и завершить отмену для остальных.",
                      "Keep later edits in the listed files and finish undoing the others.",
                    )
                  : t(
                      "Сохранить сторонние правки без отката в перечисленных файлах. Разрешить удаление файлов, созданных восстановлением (−).",
                      "Keep external edits in these files. Allow removal of files created by restore (−).",
                    )}{" "}
                <code>{plan.skipped.join(", ")}</code>
              </span>
            </label>
          )}
          {!item && !plan.skipped.length ? (
            <p>
              {t(
                "Файлы уже в исходном состоянии. Закройте запись журнала.",
                "Files already match the original state. Finish the journal entry.",
              )}
            </p>
          ) : (
            <>
              {item && (
                <div className="restoreBody">
                  <nav>
                    {plan.entries.map((e, i) => (
                      <button
                        key={e.path}
                        title={e.path}
                        className={index === i ? "current" : ""}
                        onClick={() => pick(i)}
                      >
                        <b className={e.conflict || !e.after ? "minus" : "ok"}>
                          {!e.after
                            ? "−"
                            : e.conflict
                              ? "!"
                              : !e.before
                                ? "+"
                                : "~"}
                        </b>
                        <code>{e.path}</code>
                      </button>
                    ))}
                  </nav>
                  <div className="viewer">
                    {item.binary ? (
                      <div className="binary">
                        <h3>
                          {t(
                            "Бинарный или крупный файл",
                            "Binary or large file",
                          )}
                        </h3>
                        <p>
                          {size(item.oldSize)} → {size(item.newSize)}
                        </p>
                        <code>{item.before || "—"}</code>
                        <code>{item.after || "—"}</code>
                      </div>
                    ) : pair ? (
                      <Compare
                        key={item.path}
                        pair={projected || pair}
                        path={item.path}
                        t={t}
                        labels={[
                          t("На диске", "On disk"),
                          resultOnly || !selected.length
                            ? t("Результат", "Result")
                            : t("Доступные изменения", "Available changes"),
                        ]}
                        selection={selected}
                        select={
                          selectHunks && !resultOnly
                            ? (values) => {
                                fragments(true);
                                select(values);
                              }
                            : undefined
                        }
                      />
                    ) : (
                      <p>…</p>
                    )}
                  </div>
                </div>
              )}
              {selectHunks && (
                <p>
                  {selected.length
                    ? t("Выбрано фрагментов", "Selected hunks") +
                      " · " +
                      selected.length
                    : t(
                        fragmentMode
                          ? "Выберите хотя бы один фрагмент."
                          : "Отметьте фрагменты слева или примените файл целиком.",
                        fragmentMode
                          ? "Choose at least one hunk."
                          : "Check hunks on the left or apply the entire file.",
                      )}
                </p>
              )}
              {fragmentMode && (
                <div className="fragmentBar">
                  <button
                    disabled={!selected.length}
                    onClick={() => result(!resultOnly)}
                  >
                    {resultOnly
                      ? t("Изменить выбор", "Edit selection")
                      : t("Проверить результат", "Preview selection")}
                  </button>
                  <button
                    onClick={() => {
                      fragments(false);
                      select([]);
                      result(false);
                    }}
                  >
                    {t("Вернуться к целому файлу", "Use entire file")}
                  </button>
                  {resultOnly && !projected && (
                    <span className="minus">
                      {t("Превышен лимит сравнения", "Diff limit exceeded")}
                    </span>
                  )}
                </div>
              )}
              {danger && !plan.skipped.length && (
                <label className="warning">
                  <input
                    type="checkbox"
                    checked={accept}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  {transfer
                    ? t(
                        "Проверил конфликты (!). Разрешаю заменить выбранные данные целевого варианта.",
                        "I reviewed conflicts (!). Replace the selected target data.",
                      )
                    : undo
                      ? t(
                          "Разрешаю удалить файлы, созданные восстановлением (−).",
                          "Allow removal of files created by restore (−).",
                        )
                      : t(
                          "Проверил правки вне последней точки (!). Разрешаю заменить их.",
                          "I reviewed edits since the latest snapshot (!). Allow replacing them.",
                        )}
                </label>
              )}
            </>
          )}
        </>
      )}
      <div className="actions">
        {plan && (
          <span id={summary}>
            {t("Куда", "Destination")} · {target} · {t("Файлов", "Files")} ·{" "}
            {plan.entries.length}
          </span>
        )}
        <button disabled={busy} onClick={close}>
          {t("Отмена", "Cancel")}
        </button>
        <button
          className="primary"
          aria-describedby={plan ? summary : undefined}
          disabled={
            !plan ||
            !!error ||
            busy ||
            (fragmentMode && !selected.length) ||
            (resultOnly && !projected) ||
            (danger && !accept) ||
            !!(item && !item.binary && !pair)
          }
          onClick={apply}
        >
          <ShieldCheck />
          {busy ? t("Запись…", "Writing…") : action}
        </button>
      </div>
    </dialog>
  );
}
