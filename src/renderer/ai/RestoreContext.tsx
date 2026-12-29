import { useEffect, useState } from "react";
import { ArrowLeft, Download, FileText } from "lucide-react";
import type { Shot } from "../../shared";
import type { Jump } from "../../ai/model";
import {
  restoreLimits,
  type RestoreBuild,
  type RestoreOutput,
  type RestoreScope,
  type RestoreTarget,
} from "../../ai/restoreModel";
import { Button, Checkbox, Select } from "../ark";
import { date, type T } from "../ui";
import { Workspace } from "../providers/Workspace";
import type { RestoreReply } from "../providers/RestoreResponse";
import type { Props as ProviderProps } from "../providers/common";
import "./restore.css";

type Props = ProviderProps & {
  initial: NonNullable<Jump["restore"]>;
  back: () => void;
};
const api = window.ark;
function basis(t: T, target: RestoreTarget) {
  return {
    same: t("Тот же путь и символ", "Same path and symbol"),
    hash: t("Совпадает хеш символа", "Matching symbol hash"),
    name: t("Совпадает имя символа", "Matching symbol name"),
    shape: t("Совпадает форма символа", "Matching symbol structure"),
  }[target.basis];
}
export function RestoreContext({ initial, back, projects, t }: Props) {
  const { origin } = initial;
  const [shots, list] = useState<Shot[]>([]);
  const [shot, select] = useState(initial.shot);
  const [target, choose] = useState<RestoreTarget>();
  const [scope, load] = useState<RestoreScope>();
  const [files, scopeFiles] = useState<string[]>([]);
  const [recover, setRecover] = useState("");
  const [preserve, setPreserve] = useState("");
  const [budget, setBudget] = useState(8192);
  const [loading, waitForScope] = useState(true);
  const [busy, wait] = useState(false);
  const [saved, showSaved] = useState(false);
  const [error, fail] = useState("");
  const [prepared, prepare] = useState<{
    selection: RestoreBuild;
    output: RestoreOutput;
  }>();
  const [stale, invalidate] = useState(false);
  const [workspace, open] = useState(false);
  const [reply, setReply] = useState<RestoreReply>();
  const en = t("ru", "en") === "en";
  useEffect(() => {
    let active = true;
    api
      .run({ op: "history", id: origin.project })
      .then((history) => {
        if (!active) return;
        const options = history.filter((item) => item.id !== origin.shot);
        list(options);
        select((selected) =>
          options.some((item) => item.id === selected)
            ? selected
            : options[0]?.id || 0,
        );
        if (!options.length) waitForScope(false);
      })
      .catch(() => {
        if (!active) return;
        fail("STALE");
        waitForScope(false);
      });
    return () => {
      active = false;
    };
  }, [origin]);
  useEffect(() => {
    if (!shot) return;
    let active = true;
    waitForScope(true);
    load(undefined);
    scopeFiles([]);
    api
      .ai({ op: "restore-scope", selection: { origin, shot, target } })
      .then((next) => {
        if (!active) return;
        load(next);
        const main = next.files.find((file) => file.path === next.target?.path);
        if (main) scopeFiles([main.path]);
      })
      .catch((e) => {
        if (active) fail(String(e));
      })
      .finally(() => {
        if (active) waitForScope(false);
      });
    return () => {
      active = false;
    };
  }, [origin, shot, target]);

  function changed() {
    invalidate(!!prepared);
    showSaved(false);
    fail("");
  }
  async function build() {
    const selection = {
      origin,
      shot,
      target,
      recover,
      preserve,
      files,
      budget,
      en,
    };
    wait(true);
    fail("");
    showSaved(false);
    try {
      const output = await api.ai({ op: "restore-build", selection });
      if (prepared?.output.task.taskId !== output.task.taskId)
        setReply(undefined);
      prepare({ output, selection });
      invalidate(false);
    } catch (e) {
      invalidate(!!prepared);
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  async function saveTask() {
    if (!prepared || stale) return;
    wait(true);
    showSaved(false);
    fail("");
    try {
      const { selection, output } = prepared;
      if (await api.saveRestore({ selection, taskId: output.task.taskId }))
        showSaved(true);
    } catch (e) {
      if (/STALE|SCOPE|OFF|LINK/.test(String(e))) invalidate(true);
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  const title = t("Восстановление компонента", "Component restore");
  return (
    <main className="aiDesk restoreDesk">
      <header className="aiRow restoreHeader">
        <Button onClick={back}>
          <ArrowLeft /> {t("К кадру", "Back to frame")}
        </Button>
        <h2>{title}</h2>
        <span className="spacer" />
        <small>AI Context</small>
      </header>
      {stale && (
        <div className="aiWarn" role="status">
          {reply?.status === "complete"
            ? t(
                "Предложение устарело. Пересоберите задание для текущего выбора и получите новый ответ.",
                "Proposal is stale. Rebuild the task for the current selection and obtain a new response.",
              )
            : t(
                "Задание устарело. Пересоберите его для текущего выбора.",
                "Task is stale. Rebuild it for the current selection.",
              )}
          {reply?.text && (
            <details>
              <summary>
                {t(
                  "Ответ для прежнего задания",
                  "Response for the previous task",
                )}
              </summary>
              <pre tabIndex={0}>{reply.text}</pre>
            </details>
          )}
        </div>
      )}
      <div className="restoreGrid">
        <div className="restoreForm">
          <section
            className="aiForm"
            aria-label={t("Сопоставление версий", "Version mapping")}
          >
            <h3>{t("Сопоставление версий", "Version mapping")}</h3>
            <div className="restoreVersion">
              <span>
                {t("Историческая точка", "Historical snapshot")} #{origin.shot}{" "}
                · {t("кадр", "frame")} #{origin.frame}
              </span>
              <strong>{origin.component.name || origin.component.path}</strong>
              <code>{origin.component.path}</code>
              {scope && (
                <small>
                  {scope.source.confidence} · {scope.region.width.toFixed(0)} ×{" "}
                  {scope.region.height.toFixed(0)} px ·{" "}
                  {scope.sourceHash.slice(0, 12)}
                </small>
              )}
              {scope && (
                <small>
                  {scope.source.reasons
                    .map((reason) => mappingReason(t, reason))
                    .join(" · ")}
                </small>
              )}
            </div>
            <label>
              {t("Целевая точка", "Target snapshot")}
              <Select
                value={shot}
                disabled={!shots.length || busy}
                onChange={(event) => {
                  changed();
                  select(+event.target.value);
                  choose(undefined);
                }}
              >
                {!shots.length && <option value="0">—</option>}
                {shots.map((item) => (
                  <option key={item.id} value={item.id}>
                    #{item.id} · {item.label || date(item.time)}
                  </option>
                ))}
              </Select>
            </label>
            {loading && (
              <small role="status">
                {t("Проверка индекса…", "Checking index…")}
              </small>
            )}
            {scope && scope.targets.length > 0 && (
              <label>
                {t("Компонент в целевой точке", "Component in target")}
                <Select
                  disabled={busy}
                  value={scope.targets.findIndex(
                    (item) =>
                      item.path === scope.target?.path &&
                      item.name === scope.target?.name,
                  )}
                  onChange={(event) => {
                    changed();
                    choose(scope.targets[+event.target.value]);
                  }}
                >
                  <option value={-1} disabled>
                    {t("Выберите кандидата", "Choose a candidate")}
                  </option>
                  {scope.targets.map((item, i) => (
                    <option key={i} value={i}>
                      {item.name || "—"} · {item.path} · {basis(t, item)}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            {scope?.target && (
              <code>
                {scope.target.path} · {basis(t, scope.target)}
              </code>
            )}
            {scope && !scope.targets.length && (
              <p>
                {t(
                  "Связь в целевой точке не найдена. Выберите другую версию.",
                  "No link in the target snapshot. Choose another version.",
                )}
              </p>
            )}
            {scope && scope.targets.length > 0 && !scope.target && (
              <p>
                {t(
                  "Подтвердите целевой компонент из списка.",
                  "Confirm the target component from the list.",
                )}
              </p>
            )}
          </section>
          {!!scope?.files.length && (
            <fieldset>
              <legend>
                {t("Файлы в задании", "Files in task")} · {files.length}
              </legend>
              {scope.files.map((file) => (
                <label key={file.path} className="restoreFile">
                  <Checkbox
                    checked={files.includes(file.path)}
                    disabled={
                      busy ||
                      file.path === scope.target?.path ||
                      (!files.includes(file.path) &&
                        files.length >= restoreLimits.files)
                    }
                    onChange={(event) => {
                      changed();
                      scopeFiles(
                        event.target.checked
                          ? [...files, file.path]
                          : files.filter((path) => path !== file.path),
                      );
                    }}
                  />
                  <span>
                    <code>{file.path}</code>
                    <small>
                      {file.historical
                        ? "A " + file.historical.hash.slice(0, 12)
                        : t("В A нет данных", "No data in A")}{" "}
                      · B {file.targetHash.slice(0, 12)}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="aiForm">
            <label>
              {t("Что вернуть", "What to restore")}
              <textarea
                rows={3}
                disabled={busy}
                maxLength={restoreLimits.instructions}
                value={recover}
                onChange={(event) => {
                  changed();
                  setRecover(event.target.value);
                }}
              />
            </label>
            <label>
              {t(
                "Что сохранить в целевой версии",
                "What to preserve in the target",
              )}
              <textarea
                rows={3}
                disabled={busy}
                maxLength={restoreLimits.instructions}
                value={preserve}
                onChange={(event) => {
                  changed();
                  setPreserve(event.target.value);
                }}
              />
            </label>
            <label>
              {t("Бюджет токенов", "Token budget")}
              <input
                type="number"
                min={128}
                max={500000}
                disabled={busy}
                value={budget || ""}
                onChange={(event) => {
                  changed();
                  setBudget(+event.target.value);
                }}
              />
            </label>
            <Button
              className="primary"
              loading={busy}
              disabled={
                loading ||
                !scope?.target ||
                !files.length ||
                !recover.trim() ||
                !preserve.trim() ||
                budget < 128 ||
                budget > 500000
              }
              onClick={build}
            >
              <FileText />{" "}
              {stale
                ? t("Пересобрать задание", "Rebuild task")
                : t("Сформировать задание", "Build task")}
            </Button>
            {error && (
              <p className="pvError" role="alert">
                {error.includes("LINK")
                  ? t(
                      "Связь с исходником недоступна. Вернитесь к кадру и подтвердите привязку.",
                      "Source link unavailable. Return to the frame and confirm a link.",
                    )
                  : error.includes("LIMIT")
                    ? t(
                        "Превышен бюджет или размер контекста. Сократите выбор или измените бюджет.",
                        "Budget or context size exceeded. Reduce selection or change the budget.",
                      )
                    : error.includes("OFF")
                      ? t(
                          "Анализ проекта отключён.",
                          "Analysis is disabled for this project.",
                        )
                      : t(
                          "Данные недоступны или экспорт не выполнен. Проверьте версии и выберите новый файл вне проекта.",
                          "Data unavailable or export failed. Check snapshots and choose a new file outside the project.",
                        )}
              </p>
            )}
          </div>
        </div>
        {prepared && !stale && (
          <section className="aiPaper restorePaper">
            <h3>
              {t("Задание", "Task")} · ≈ {prepared.output.out.tokens}
            </h3>
            <div className="aiRow wrap">
              <Button disabled={busy} onClick={saveTask}>
                <Download /> {t("Экспорт задания", "Export task")}
              </Button>
              <Button
                className="primary"
                disabled={busy}
                onClick={() => open(true)}
              >
                AI Workspace
              </Button>
            </div>
            <small role="status">
              {saved && t("Задание сохранено", "Task saved")}
            </small>
            <pre tabIndex={0}>{prepared.output.out.prompt}</pre>
          </section>
        )}
      </div>
      {workspace && prepared && !stale && (
        <Workspace
          restore={{ ...prepared, reply, setReply }}
          out={prepared.output.out}
          {...{ t, projects }}
          close={() => open(false)}
        />
      )}
    </main>
  );
}

function mappingReason(t: T, reason: string) {
  const labels: Record<string, string> = {
    tag: t("Тег", "Tag"),
    style: t("Связанный стиль", "Linked style"),
    class: t("Классы", "Classes"),
    structure: t("Вложенность", "Structure"),
    role: t("Роль", "Role"),
    parent: t("Родитель", "Parent"),
    component: t("Имя компонента", "Component hint"),
    name: t("Название", "Name"),
    map: "Source map",
    direct: t("Путь и строка", "Source location"),
    manual: t("Ручная привязка", "Manual link"),
    id: "ID",
  };
  return labels[reason] || reason;
}
