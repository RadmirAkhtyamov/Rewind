import { useState } from "react";
import {
  Settings2,
  Plus,
  Trash2,
  RefreshCw,
  ShieldCheck,
  Check,
  Star,
  Server,
  Cloud,
  KeyRound,
  SlidersHorizontal,
} from "lucide-react";
import { Dialog } from "../ark";
import {
  ref,
  registry,
  kinds,
  local,
  type Prefs,
  type Connection,
  type State,
  type Tag,
} from "../../providers/model";
import {
  type Props,
  type Run,
  useProviders,
  status,
  channel,
  message,
  Notice,
  PolicySelect,
  Field,
} from "./common";
import { Configure, Generation } from "./Configure";
import { Ledger, Limits } from "./Ledger";
import type { T } from "../ui";
import "./providers.css";
type Patch = (p: Partial<Prefs>) => unknown;
export function ProviderSettings({
  projects,
  t,
}: {
  projects: Props["projects"];
  t: T;
}) {
  const { state, run, patch, busy, error, fail } = useProviders();
  const [tab, page] = useState(0),
    [edit, form] = useState(""),
    [remove, ask] = useState(""),
    [chosen, choose] = useState(""),
    [pid, project] = useState(0);
  if (!state) return <Notice error={error} t={t} />;
  const { connections: list, prefs: p } = state,
    active = list.find((x) => x.id === p.active),
    c = list.find((x) => x.id === chosen) || active || list[0];
  const tabs = [
    t("Общие", "General"),
    t("Провайдеры", "Providers"),
    t("Модели", "Models"),
    t("Генерация", "Generation"),
    t("Приватность", "Privacy"),
    t("Расходы", "Usage"),
    t("Бюджеты", "Budgets"),
    t("История", "History"),
  ];
  function go(i: number) {
    fail("");
    page(i);
  }
  const add = (
    <button
      className="primary pvAdd"
      onClick={() => {
        fail("");
        form("new");
      }}
    >
      <Plus />
      {t("Добавить провайдера", "Add provider")}
    </button>
  );
  function row(v: Connection) {
    const Icon = local(v.base) ? Server : Cloud;
    return (
      <div key={v.id} className="pvItem">
        <div className="pvRow">
          <Icon />
          <strong>{v.name}</strong>
          <span className="pvPill">{channel(t, v)}</span>
          {v.id === p.active && <Check />}
          <span style={{ flex: 1 }} />
          <button
            className="pvEdit"
            title={t("Изменить", "Edit")}
            onClick={() => {
              fail("");
              form(v.id);
            }}
          >
            <Settings2 />
          </button>
          <button
            title={t("Удалить подключение", "Remove connection")}
            onClick={() => ask(v.id)}
          >
            <Trash2 />
          </button>
        </div>
        <div className="pvRow">
          <code>{v.model || t("Модель не выбрана", "No model selected")}</code>
          <small>{v.base}</small>
        </div>
        <div className="pvRow">
          <small className={status(v) === "connected" ? "pvOk" : ""}>
            {message(t, status(v))}
          </small>
          <small>
            {t("Последняя проверка", "Last successful check")} ·{" "}
            {v.checked
              ? new Date(v.checked).toLocaleString(t("ru", "en"))
              : "—"}
          </small>
          <small>
            <KeyRound />{" "}
            {v.key === "none"
              ? "—"
              : v.key === "os"
                ? "•••• · OS"
                : t("•••• · Сеанс", "•••• · Session")}
          </small>
        </div>
        <div className="pvRow">
          <button
            className="pvTest"
            disabled={!!busy || !v.enabled}
            onClick={() => {
              choose(v.id);
              void run({ op: "discover", id: v.id });
            }}
          >
            <RefreshCw />
            {busy === "discover" && chosen === v.id
              ? t("Проверка…", "Checking…")
              : t("Проверить и обновить модели", "Test and refresh models")}
          </button>
          <button
            onClick={() => {
              choose(v.id);
              go(2);
            }}
          >
            {tabs[2]} · {v.models.length}
          </button>
          <button
            onClick={() => {
              choose(v.id);
              go(3);
            }}
          >
            <SlidersHorizontal />
            {tabs[3]}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="pv pvSettings">
      <div className="pvRow">
        <h3>{t("Искусственный интеллект", "Artificial intelligence")}</h3>
        <span className="pvPill">
          {p.policy === "off"
            ? t("Без сети", "Offline")
            : p.policy === "local"
              ? t("Локально", "Local")
              : t("Сеть разрешена", "Network enabled")}
        </span>
      </div>
      <div className="pvTabs">
        {tabs.map((x, i) => (
          <button
            key={i}
            data-pv={i}
            className={tab === i ? "current" : ""}
            onClick={() => go(i)}
          >
            {x}
          </button>
        ))}
      </div>
      {!edit && <Notice error={error} t={t} />}
      {busy === "discover" && (
        <button onClick={() => window.ark.provider({ op: "cancel" })}>
          {t("Отменить проверку", "Cancel check")}
        </button>
      )}
      {(tab === 0 || tab === 4) && (
        <label>
          <span>
            {t("Обработка данных", "Data processing")}
            <small>
              {t(
                "Для отправки всегда потребуется подтверждение.",
                "Every generation requires confirmation.",
              )}
            </small>
          </span>
          <PolicySelect
            {...{ t, value: p.policy, set: (policy) => patch({ policy }) }}
          />
        </label>
      )}
      {tab === 0 && (
        <>
          <label>
            {t("По умолчанию", "Default provider")}
            <select
              className="pvActive"
              value={p.active}
              onChange={(e) => patch({ active: e.target.value })}
            >
              <option value="">
                {t("Вручную · AI Context", "Manual · AI Context")}
              </option>
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          {active ? (
            row(active)
          ) : (
            <div className="pvItem">
              <b>
                {t(
                  "AI Context работает без подключения",
                  "AI Context works offline",
                )}
              </b>
              <small>
                {t(
                  "Соберите контекст проекта и экспортируйте его. Для ответа в приложении добавьте сервер и выберите модель.",
                  "Build and export project context. For in-app responses add a server and choose a model.",
                )}
              </small>
            </div>
          )}
          <div className="pvRow">
            {add}
            <button onClick={() => go(1)}>
              {tabs[1]} · {list.length}
            </button>
            <button onClick={() => go(4)}>
              <ShieldCheck />
              {tabs[4]}
            </button>
          </div>
          <div className="pvHint">
            <ShieldCheck />
            {t(
              "Проверка запрашивает только каталог моделей. Перед отправкой кода вы увидите адрес, файлы и точное тело запроса.",
              "A test only requests the model catalog. Review the destination, files and exact request before sending code.",
            )}
          </div>
        </>
      )}
      {tab === 1 && (
        <>
          <div className="pvRow">
            {add}
            <small>
              {t("Доступные адаптеры", "Supported adapters")} ·{" "}
              {kinds.map((k) => registry[k][0]).join(" / ")}
            </small>
          </div>
          {list.map(row)}
        </>
      )}
      {(tab === 2 || tab === 3) &&
        (c ? (
          <>
            <label>
              {tabs[1]}
              <select
                className="pvChoose"
                value={c.id}
                onChange={(e) => choose(e.target.value)}
              >
                {list.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            {tab === 2 ? (
              <>
                <label>
                  {t("Выбор для", "Selection for")}
                  <select
                    value={pid}
                    onChange={(e) => project(+e.target.value)}
                  >
                    <option value={0}>{t("По умолчанию", "Default")}</option>
                    {projects.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Models
                  key={c.id + "-" + pid}
                  {...{ t, c, state, patch, run, pid }}
                />
              </>
            ) : (
              <Generation key={c.id} {...{ c, t, run, model: c.model }} />
            )}
          </>
        ) : (
          add
        ))}
      {tab === 4 && (
        <>
          <p>
            {t(
              "Локальный режим разрешает только loopback. Сервер может пересылать данные дальше. Используйте доверенный сервер. Проект может только ограничить общий доступ.",
              "Local mode allows loopback only. Servers can relay data. Use a trusted endpoint. A project may only restrict global permissions.",
            )}
          </p>
          {projects.map((x) => (
            <label key={x.id}>
              {x.name}
              <PolicySelect
                t={t}
                inherit
                value={p.policies[x.id]}
                set={(v) => {
                  const policies = { ...p.policies };
                  if (v) policies[x.id] = v;
                  else delete policies[x.id];
                  patch({ policies });
                }}
              />
            </label>
          ))}
          {(["saveInput", "saveOutput"] as const).map((k) => (
            <label key={k}>
              <span>
                {k === "saveInput"
                  ? t(
                      "Хранить отправленный контекст",
                      "Store submitted context",
                    )
                  : t("Хранить ответы", "Store responses")}
                <small>
                  {t(
                    "Может содержать код. Хранится в профиле без шифрования.",
                    "May include code. Stored unencrypted in your profile.",
                  )}
                </small>
              </span>
              <input
                type="checkbox"
                checked={p[k]}
                onChange={(e) => patch({ [k]: e.target.checked })}
              />
            </label>
          ))}
          <label>
            {t("Срок хранения истории", "History retention")}
            <select
              value={p.days}
              onChange={(e) => patch({ days: +e.target.value })}
            >
              {[1, 7, 30, 90, 365].map((n) => (
                <option key={n} value={n}>
                  {n} {t("дн.", "days")}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {tab === 6 && <Limits {...{ projects, t, p, run }} />}
      {(tab === 5 || tab === 7) && (
        <Ledger
          key={tab}
          {...{ projects, t, state, run, history: tab === 7 }}
        />
      )}
      {edit && (
        <Configure
          {...{
            t,
            secure: state.secure,
            initial: list.find((x) => x.id === edit),
            error,
            run,
            busy,
          }}
          close={(id) => {
            form("");
            fail("");
            if (id) {
              choose(id);
              go(1);
            }
          }}
        />
      )}
      {remove && (
        <Dialog
          heading={t(
            "Удалить подключение и ключ?",
            "Remove connection and key?",
          )}
          t={t}
          close={() => ask("")}
        >
          <p>
            {list.find((x) => x.id === remove)?.name} ·{" "}
            {t("История сохранится.", "History will remain.")}
          </p>
          <button
            className="primary"
            onClick={() => {
              void run({ op: "remove", id: remove });
              ask("");
            }}
          >
            {t("Удалить", "Remove")}
          </button>
        </Dialog>
      )}
    </div>
  );
}
function Models({
  t,
  c,
  state,
  patch,
  run,
  pid,
}: {
  t: T;
  c: Connection;
  state: State;
  patch: Patch;
  run: Run;
  pid: number;
}) {
  const p = state.prefs,
    [query, find] = useState(""),
    [filter, show] = useState(0),
    [id, set] = useState(
      pid && p.choices[pid]?.id === c.id ? p.choices[pid].model : c.model,
    );
  const m = c.models.find((v) => v.id === id),
    k = ref(c.id, id),
    tag = p.tags[k] || {},
    recent = [
      ...new Set(
        state.usage.filter((u) => u.connection === c.id).map((u) => u.model),
      ),
    ];
  const save = (data: Tag) =>
    patch({ tags: { ...p.tags, [k]: { ...tag, ...data } } });
  const [visible, expand] = useState(200);
  const names = new Map(c.models.map((m) => [m.id, m.name]));
  const options = [
    ...new Set([
      ...recent,
      ...c.models.map((x) => x.id),
      c.model,
      ...Object.keys(p.tags)
        .map((x) => JSON.parse(x))
        .filter((x) => x[0] === c.id)
        .map((x) => String(x[1])),
    ]),
  ].filter(
    (x) =>
      x &&
      (filter === 1
        ? p.tags[ref(c.id, x)]?.favorite
        : filter === 2
          ? recent.includes(x)
          : true) &&
      [x, p.tags[ref(c.id, x)]?.alias, names.get(x)]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const unknown = t("Нет данных", "No data");
  const choice = p.choices[pid];
  return (
    <>
      <div className="pvRow">
        <input
          type="search"
          placeholder={t("Найти модель", "Find model")}
          value={query}
          onChange={(e) => find(e.target.value)}
        />
        {[
          t("Все", "All"),
          t("Избранное", "Favorites"),
          t("Недавние", "Recent"),
        ].map((x, i) => (
          <button
            key={x}
            className={filter === i ? "current" : ""}
            onClick={() => show(i)}
          >
            {x}
          </button>
        ))}
        <button
          title={t("Обновить модели", "Refresh models")}
          onClick={() => run({ op: "discover", id: c.id })}
        >
          <RefreshCw />
        </button>
      </div>
      <div className="pvList">
        {options.slice(0, visible).map((x) => (
          <button
            key={x}
            className={id === x ? "current" : ""}
            onClick={() => set(x)}
          >
            {p.tags[ref(c.id, x)]?.favorite && <Star />}
            {p.tags[ref(c.id, x)]?.alias || x}
          </button>
        ))}
        {options.length > visible && (
          <button onClick={() => expand(visible + 200)}>
            {t("Ещё", "More")}
          </button>
        )}
        {!options.length && (
          <small>
            {t(
              "Обновите список или укажите ID вручную",
              "Refresh catalog or enter an ID manually",
            )}
          </small>
        )}
      </div>
      <div className="pvRow">
        <input
          value={id}
          placeholder="Model ID"
          onChange={(e) => set(e.target.value.trim())}
        />
        <button
          title={t("Избранное", "Favorite")}
          disabled={!id}
          onClick={() => save({ favorite: !tag.favorite })}
        >
          <Star fill={tag.favorite ? "currentColor" : "none"} />
        </button>
        <button
          className="primary"
          disabled={!id}
          onClick={async () => {
            if (pid)
              patch({
                choices: { ...p.choices, [pid]: { id: c.id, model: id } },
              });
            else {
              const r = await run({
                op: "configure",
                config: { ...c, model: id },
              });
              if (!r.error) patch({ active: c.id });
            }
          }}
        >
          {t("Выбрать", "Select")}
        </button>
        {pid > 0 && choice && (
          <button
            onClick={() => {
              const choices = { ...p.choices };
              delete choices[pid];
              patch({ choices });
            }}
          >
            {t("Сбросить", "Reset")}
          </button>
        )}
      </div>
      <small>
        {t("Выбрано", "Selected")} ·{" "}
        {pid
          ? state.connections.find((x) => x.id === choice?.id)?.name || "—"
          : state.connections.find((x) => x.id === p.active)?.name}{" "}
        ·{" "}
        {pid
          ? choice?.model || "—"
          : state.connections.find((x) => x.id === p.active)?.model || "—"}
      </small>
      {id && (
        <div className="pvItem" key={id}>
          <b>
            {m?.name || id} · {c.name}
          </b>
          <small>{m?.info}</small>
          <div className="pvFacts">
            {[
              t("Контекст", "Context"),
              t("Ответ", "Output"),
              t("Изображения", "Vision"),
              t("Поток", "Streaming"),
              t("Рассуждения", "Reasoning"),
              t("Структура", "Structured"),
            ].map((x, i) => {
              const v = [
                m?.context,
                m?.max,
                m?.vision,
                m?.stream,
                m?.reason,
                m?.structured,
              ][i];
              return (
                <div key={x}>
                  <small>{x}</small>
                  {typeof v === "boolean"
                    ? v
                      ? t("Да", "Yes")
                      : t("Нет", "No")
                    : (v ?? unknown)}
                </div>
              );
            })}
          </div>
          <label>
            {t("Псевдоним", "Alias")}
            <input
              defaultValue={tag.alias}
              onBlur={(e) => save({ alias: e.target.value })}
            />
          </label>
          <Tariff {...{ t, tag, price: tag.price || m?.price, save }} />
        </div>
      )}
    </>
  );
}
function Tariff({
  t,
  price,
  save,
}: {
  t: T;
  price?: Tag["price"];
  save: (v: Tag) => void;
}) {
  const [input, a] = useState(price?.input),
    [output, b] = useState(price?.output);
  return (
    <details>
      <summary>
        {t(
          "USD за 1 млн токенов · вход / выход",
          "USD per 1M tokens · input / output",
        )}{" "}
        ·{" "}
        {price
          ? price.input +
            " / " +
            price.output +
            " · " +
            (price.source === "manual"
              ? t("Вручную", "Manual")
              : price.source) +
            " · " +
            new Date(price.date).toLocaleDateString(t("ru", "en"))
          : t("Нет данных", "No data")}
      </summary>
      <Field label={t("Вход", "Input")} value={input} step={0.001} set={a} />
      <Field label={t("Выход", "Output")} value={output} step={0.001} set={b} />
      <div className="pvRow">
        <button
          disabled={input == null || output == null}
          onClick={() =>
            save({
              price: {
                input: input!,
                output: output!,
                source: "manual",
                date: Date.now(),
              },
            })
          }
        >
          {t("Сохранить тариф", "Save rates")}
        </button>
        <button onClick={() => save({ price: undefined })}>
          {t("Сбросить", "Reset")}
        </button>
      </div>
    </details>
  );
}
