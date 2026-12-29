import { ProviderSettings } from "./providers/Settings";
import { useState } from "react";
import { type Options, resetLayout, defaults } from "./ark/layout";
import { SearchInput, Switch, DataTable, RadioGroup } from "./ark";
import type { Settings } from "../shared";
import { rewindMarkPath } from "../rewindMark";
export type T = (ru: string, en: string) => string;
export const size = (n: number) =>
  n < 1024
    ? n + " B"
    : n < 1048576
      ? (n / 1024).toFixed(1) + " KiB"
      : (n / 1048576).toFixed(1) + " MiB";
const dates = new Map<string, Intl.DateTimeFormat>();
export function date(n: number) {
  const lang = document.documentElement.lang;
  if (!dates.has(lang))
    dates.set(
      lang,
      new Intl.DateTimeFormat(lang, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }),
    );
  return dates.get(lang)!.format(n);
}
export function problem(e: unknown, t: T) {
  const msg = String(e);
  if (/SQLITE_FULL|database or disk is full|ENOSPC/i.test(msg))
    return t(
      "Недостаточно места. Освободите место на диске и повторите операцию.",
      "Not enough storage. Free up disk space and try again.",
    );
  if (msg.includes("UNSAFE_TREE"))
    return t(
      "В дереве есть исключённые пути или это вложенное рабочее дерево. Создайте копию без Git.",
      "Filtered paths or linked worktree. Create an independent copy without Git.",
    );
  if (msg.includes("DIRTY"))
    return t(
      "Есть несохранённые изменения или изменён Git. Верните вариант из архива и проверьте файлы.",
      "Unsaved or Git changes. Unarchive this variant and review its files.",
    );
  if (msg.includes("CONFIRM"))
    return t(
      "Проверьте имя и подтверждение.",
      "Check the name and confirmation.",
    );
  if (msg.includes("META"))
    return t(
      "Проверьте имя, описание и цвет.",
      "Check the name, description and color.",
    );
  if (msg.includes("GIT") && !msg.includes("PARTIAL"))
    return t(
      "Git недоступен или операция не удалась. Проверьте репозиторий.",
      "Git unavailable or operation failed. Check your repository.",
    );
  if (msg.includes("CONFLICT"))
    return (
      t(
        "Файл изменился. Проверьте изменения и откройте предпросмотр заново.",
        "File changed. Review edits and reopen the preview.",
      ) +
      " " +
      msg.split("CONFLICT").at(-1)
    );
  if (msg.includes("PENDING"))
    return t(
      "Сначала завершите отмену прерванной записи.",
      "Roll back the interrupted operation first.",
    );
  if (msg.includes("IDENTICAL"))
    return t(
      "На диске уже сохранена эта версия.",
      "The working files already match.",
    );
  if (msg.includes("EXCLUDED"))
    return (
      t(
        "Путь исключён из защиты. Запись запрещена.",
        "Excluded from backup. Write blocked.",
      ) +
      " " +
      msg.split("EXCLUDED").at(-1)
    );
  if (msg.includes("EPERM") || msg.includes("EACCES") || msg.includes("EBUSY"))
    return t(
      "Файл заблокирован или нет доступа. Проверьте права и закройте программы, занявшие файл.",
      "File locked or access denied. Check permissions and close programs using the file.",
    );
  if (msg.includes("STALE"))
    return t(
      "История изменилась. Откройте предпросмотр заново.",
      "History changed. Preview again.",
    );
  if (msg.includes("REPLACED"))
    return t(
      "Папка проекта заменена. Верните исходную папку, чтобы возобновить сохранение.",
      "Project folder replaced. Restore the original folder to resume.",
    );
  if (msg.includes("BUSY"))
    return t(
      "Во время чтения файл изменился. Повторите сохранение.",
      "File changed during capture. Try again.",
    );
  if (msg.includes("PARTIAL"))
    return t("Неполная копия. ", "Incomplete copy. ") + msg;
  if (msg.includes("DEST"))
    return t(
      "Выберите папку вне отслеживаемых проектов и хранилища.",
      "Select a folder outside tracked projects and storage.",
    );
  if (msg.includes("EMPTY"))
    return t("В версии нет файлов.", "No files in snapshot.");
  if (msg.includes("QUOTA"))
    return t(
      "Лимит базы достигнут. Очистите автосохранения или увеличьте лимит и повторите сохранение.",
      "Database limit reached. Clean up autosaves or raise the limit and try again.",
    );
  if (msg.includes("LIMIT"))
    return t(
      "Превышен лимит 32 МиБ на файл или 1 ГиБ на проект. Добавьте исключения.",
      "Over 32 MiB per file or 1 GiB per project. Add exclusions.",
    );
  if (msg.includes("PATH"))
    return t(
      "Выберите доступную папку проекта вне хранилища.",
      "Select an accessible project folder outside the vault.",
    );
  if (msg.includes("BINARY"))
    return t(
      "Просмотр доступен для текста до 512 КиБ.",
      "Preview supports text up to 512 KiB.",
    );
  if (msg.includes("INTEGRITY"))
    return t("Ошибка целостности объекта.", "Object integrity check failed.");
  return (
    t("Ошибка операции. ", "Operation failed. ") + msg.split("Error: ").pop()
  );
}
export function Mark() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d={rewindMarkPath} />
    </svg>
  );
}
export function Artwork() {
  return (
    <svg
      className="art"
      viewBox="0 0 350 165"
      fill="none"
      stroke="currentColor"
    >
      <defs>
        <linearGradient id="folder" x1="0" x2=".7" y1="0" y2="1">
          <stop stopColor="#9565f9" />
          <stop offset="1" stopColor="#5e35bd" />
        </linearGradient>
      </defs>
      {[0, 1, 2].map((i) => (
        <g
          key={i}
          transform={"translate(" + (76 + i * 22) + " " + (23 + i * 8) + ")"}
          opacity={0.32 + i * 0.34}
        >
          <path
            d="M0 10Q0 2 9 2H46L59 14H113Q121 14 121 22V83Q121 91 113 91H9Q0 91 0 83Z"
            fill={i === 2 ? "url(#folder)" : "var(--soft)"}
            stroke="#b899ff"
          />
          {i === 2 && (
            <>
              <path d="M1 28H120" stroke="#dac6ff" opacity=".55" />
              <path
                fill="white"
                stroke="none"
                d="M59 46 41 59 59 72V60L77 72V46L59 58Z"
              />
            </>
          )}
        </g>
      ))}
      <path d="M15 144H335M180 131V155" strokeDasharray="3 3" />
      {[48, 92, 136, 180, 224, 268, 312].map((x) => (
        <circle
          key={x}
          cx={x}
          cy="144"
          r={x === 180 ? 5 : 3}
          fill={x === 180 ? "currentColor" : "var(--bg)"}
        />
      ))}
    </svg>
  );
}
export function Preferences({
  projects,
  options: o,
  patch,
  link,
  has,
  s,
  t,
  save,
}: {
  projects: import("../shared").Project[];
  s: Settings;
  options: Options;
  patch: (p: Partial<Options>) => void;
  link: (v: number) => void;
  has: boolean;
  t: T;
  save: (s: Settings) => void;
}) {
  const [query, find] = useState(""),
    [index, category] = useState(0);
  const labels = [
    t("Все настройки", "All settings"),
    t("Общие", "General"),
    t("Внешний вид", "Appearance"),
    t("Рабочая область", "Workspace"),
    t("История", "History"),
    t("Хранилище", "Storage"),
    t("Визуальный захват", "Capture"),
    "Git",
    t("Экспорт видео", "Video export"),
    t("Горячие клавиши", "Shortcuts"),
    t("Конфиденциальность", "Privacy"),
    t("О программе", "About"),
    t("Искусственный интеллект", "Artificial intelligence"),
  ];
  const match = (n: number, keywords = "") =>
    query
      ? (labels[n] + " " + keywords).toLowerCase().includes(query.toLowerCase())
      : !index || index === n;
  const flag = (k: keyof Options, label: string, help: string) => (
    <label>
      <span>
        {label}
        <small>{help}</small>
      </span>
      <Switch label={label} value={!!o[k]} set={(v) => patch({ [k]: v })} />
    </label>
  );
  return (
    <div className="settingsPage">
      <nav>
        <SearchInput
          value={query}
          onChange={(e) => find(e.target.value)}
          placeholder={t("Поиск настроек", "Search settings")}
        />
        {labels.map((v, i) =>
          !has && (i === 6 || i === 8) ? null : (
            <button
              key={i}
              className={index === i && !query ? "current" : ""}
              onClick={() => {
                category(i);
                find("");
              }}
            >
              {v}
            </button>
          ),
        )}
      </nav>
      <section className="prefs" key={index}>
        {match(1, "язык русский language english") && (
          <>
            <h3>{labels[1]}</h3>
            <label>
              {t("Язык интерфейса", "Language")}
              <select
                value={s.lang}
                onChange={(e) =>
                  save({ ...s, lang: e.target.value as Settings["lang"] })
                }
              >
                <option value="ru">Русский</option>
                <option value="en">English</option>
              </select>
            </label>
          </>
        )}
        {match(
          2,
          "тема светлая темная тёмная масштаб размер шрифт код плотность эффекты анимации light dark theme zoom font code size motion density effects",
        ) && (
          <>
            <h3>{labels[2]}</h3>
            <label>
              {t("Оформление", "Appearance")}
              <select
                value={s.theme}
                onChange={(e) =>
                  save({ ...s, theme: e.target.value as Settings["theme"] })
                }
              >
                <option value="dark">{t("Тёмное", "Dark")}</option>
                <option value="light">{t("Светлое", "Light")}</option>
                <option value="system">{t("Системное", "System")}</option>
              </select>
            </label>
          </>
        )}
        {match(
          2,
          "тема светлая темная тёмная масштаб размер шрифт код плотность эффекты анимации light dark theme zoom font code size motion density effects",
        ) && (
          <>
            <label>
              {t("Масштаб интерфейса", "Interface zoom")}
              <select
                value={o.zoom}
                onChange={(e) => patch({ zoom: +e.target.value })}
              >
                {Array.from({ length: 16 }, (_, i) => (
                  <option key={i} value={75 + 5 * i}>
                    {75 + 5 * i}%
                  </option>
                ))}
              </select>
            </label>
            <RadioGroup
              label={t("Плотность", "Density")}
              items={[
                t("Компактно", "Compact"),
                t("Обычно", "Normal"),
                t("Свободно", "Roomy"),
              ]}
              value={["compact", "normal", "roomy"].indexOf(o.density)}
              set={(i) => patch({ density: ["compact", "normal", "roomy"][i] })}
            />
            <label>
              {t("Размер шрифта кода", "Code font size")}
              <select
                value={o.font}
                onChange={(e) => patch({ font: +e.target.value })}
              >
                {[12, 13, 14, 15, 16, 18, 20].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              {t("Эффекты и тени", "Effects and shadows")}
              <select
                value={o.effects}
                onChange={(e) => patch({ effects: e.target.value })}
              >
                <option value="full">{t("Полные", "Full")}</option>
                <option value="low">{t("Мягкие", "Subtle")}</option>
                <option value="off">{t("Выключены", "Off")}</option>
              </select>
            </label>
            {flag(
              "motion",
              t("Анимации", "Animations"),
              t(
                "Учитывается системное уменьшение движения.",
                "Respects reduced motion.",
              ),
            )}
          </>
        )}
        {match(
          3,
          "панели инспектор дерево проект сеанс запуск panels inspector session restore explorer",
        ) && (
          <>
            <h3>{labels[3]}</h3>
            {flag(
              "resume",
              t("Продолжить последний сеанс", "Resume last session"),
              t(
                "При запуске открыть последний проект, режим и точку.",
                "Restore the project, view and snapshot on launch.",
              ),
            )}
            {flag("left", t("Дерево файлов", "Explorer"), "Ctrl+B")}
            {flag("right", t("Инспектор", "Inspector"), "Ctrl+Alt+B")}
            {flag("bottom", t("Шкала времени", "Timeline"), "Ctrl+J")}
            {flag(
              "mirror",
              t("Дерево справа", "Explorer on right"),
              t(
                "Поменять сторону панели проекта.",
                "Move the project tree to the right.",
              ),
            )}
            <button
              onClick={() => {
                resetLayout();
                patch({
                  left: true,
                  right: true,
                  bottom: true,
                  mirror: false,
                  zoom: defaults.zoom,
                });
              }}
            >
              {t("Восстановить компоновку", "Reset layout")}
            </button>
          </>
        )}
        {match(
          4,
          "контрольная точка пауза снимок сохранение snapshot save delay",
        ) && (
          <>
            <h3>{labels[4]}</h3>
            <label>
              <span>
                {t("Пауза после изменений", "Save after inactivity")}
                <small>
                  {t(
                    "После последней правки создаётся одна точка для всей серии изменений.",
                    "A series of edits becomes one snapshot after the last edit.",
                  )}
                </small>
              </span>
              <select
                value={s.delay}
                onChange={(e) => save({ ...s, delay: Number(e.target.value) })}
              >
                {[2, 5, 10, 30, 60, 300].map((n) => (
                  <option key={n} value={n}>
                    {n} {t("сек.", "sec")}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {match(5, "лимит база место disk quota") && (
          <>
            <h3>{labels[5]}</h3>
            <small>
              {t(
                "При превышении лимита запись остановится. Старые точки сохранятся.",
                "At the limit, recording stops. Existing snapshots are retained.",
              )}
            </small>
            <label>
              {t(
                "Лимит базы без журналов, МиБ",
                "Database limit excluding journals, MiB",
              )}
              <select
                value={s.quota}
                onChange={(e) => save({ ...s, quota: Number(e.target.value) })}
              >
                {[256, 512, 1024, 4096, 8192, 16384, 32768, 65536].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <button onClick={() => link(-1)}>
              {t("Управление хранилищем", "Manage storage")} →
            </button>
          </>
        )}
        {has && match(6, "кадры capture url") && (
          <button onClick={() => link(5)}>
            {labels[6]} · {t("последний проект", "last project")} →
          </button>
        )}
        {match(7, "ветки статусы status branch") &&
          flag(
            "git",
            t("Статусы Git", "Git status"),
            t(
              "Показывать в дереве на диске и инспекторе.",
              "Show in working tree and inspector.",
            ),
          )}
        {has && match(8, "studio ffmpeg") && (
          <button onClick={() => link(3)}>{labels[8]} · Studio →</button>
        )}
        {match(9, "ctrl keys команды") && (
          <>
            <h3>{labels[9]}</h3>
            <DataTable
              rows={[
                [t("Команды", "Commands"), "Ctrl+K"],
                [t("Поиск файлов", "Find file"), "Ctrl+P"],
                [t("Сохранить точку", "Snapshot"), "Ctrl+Shift+S"],
                [t("Фокус", "Focus"), "Ctrl+Shift+F"],
                [t("Вкладки", "Tabs"), "Ctrl+Tab / Ctrl+W / Ctrl+Shift+T"],
                [t("Масштаб", "Zoom"), "Ctrl + / − / 0"],
                [t("Во весь экран", "Full screen"), "F11"],
              ]}
            />
          </>
        )}
        {match(10, "исключения исключённые gitignore exclusions hidden") && (
          <>
            {flag(
              "hidden",
              t("Скрывать исключённые", "Hide excluded files"),
              t(
                "Ключи и секреты всегда скрыты по правилам движка.",
                "Secret files matching engine rules always stay hidden.",
              ),
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save({
                  ...s,
                  exclude: String(new FormData(e.currentTarget).get("exclude")),
                });
              }}
            >
              <h3>
                {t(
                  "Исключения для всех проектов",
                  "Exclusions for all projects",
                )}
              </h3>
              <p>
                {t(
                  "По одному правилу .gitignore на строку. Применяется к будущим точкам.",
                  "One .gitignore pattern per line. Applies to future snapshots.",
                )}
              </p>
              <textarea
                name="exclude"
                maxLength={8192}
                placeholder="*.local"
                defaultValue={s.exclude}
              />
              <button className="primary">{t("Сохранить", "Save")}</button>
            </form>
          </>
        )}
        {has && match(10, "ai context") && (
          <button onClick={() => link(6)}>
            AI Context · {t("Правила последнего проекта", "Last project rules")}{" "}
            →
          </button>
        )}
        {((index === 12 && !query) ||
          (query &&
            match(12, "AI API модели провайдеры providers models"))) && (
          <ProviderSettings {...{ projects, t }} />
        )}
        {match(11, "rewind version версия") && (
          <p>Rewind 1.0.0 · Radmir Akhtyamov</p>
        )}
        <div className="noneFound">{t("Нет совпадений", "No matches")}</div>
      </section>
    </div>
  );
}
