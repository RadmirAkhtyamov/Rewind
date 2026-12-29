import { useRef, useState } from "react";
import {
  fresh,
  kinds,
  registry,
  editable,
  local,
  type Config,
  type Connection,
  type Kind,
  type Protocol,
  capabilities,
  standard,
} from "../../providers/model";
import { Dialog } from "../ark";
import { Field, Notice, type Run } from "./common";
import type { T } from "../ui";
export function Configure({
  initial,
  secure,
  t,
  run,
  error,
  close,
  busy,
}: {
  initial?: Connection;
  secure: boolean;
  t: T;
  run: Run;
  error: string;
  close: (id?: string) => void;
  busy: string;
}) {
  const [c, set] = useState<Config>(initial || fresh("openai")),
    [temporary, temp] = useState(!secure),
    [forget, drop] = useState(false);
  const key = useRef<HTMLInputElement>(null);
  const patch = (p: Partial<Config>) => set({ ...c, ...p });
  return (
    <Dialog
      heading={
        initial
          ? t("Настройки подключения", "Edit connection")
          : t("Новое подключение", "New connection")
      }
      t={t}
      close={() => close()}
    >
      <form
        className="pv pvForm"
        onSubmit={async (e) => {
          e.preventDefault();
          const secret = key.current!.value.trim();
          key.current!.value = "";
          const r = await run({
            op: "configure",
            config: c,
            secret,
            temporary,
            forget,
          });
          if (r.id) close(r.id);
        }}
      >
        <label>
          {t("Провайдер", "Provider")}
          <select
            className="pvKind"
            disabled={!!initial}
            value={c.kind}
            onChange={(e) => {
              key.current!.value = "";
              set(fresh(e.target.value as Kind));
            }}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {registry[k][0]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Название", "Name")}
          <input
            className="pvName"
            required
            value={c.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <label>
          <span>
            Base URL
            <small>
              {local(c.base)
                ? t("Локальный адрес", "Loopback")
                : t(
                    "Сетевое подключение · HTTPS",
                    "Network connection · HTTPS",
                  )}
            </small>
          </span>
          <input
            required
            className="pvBase"
            type="url"
            disabled={!editable(c.kind)}
            value={c.base}
            onChange={(e) => patch({ base: e.target.value })}
          />
        </label>
        {c.kind === "custom" && (
          <label>
            API
            <select
              value={c.protocol}
              onChange={(e) => patch({ protocol: e.target.value as Protocol })}
            >
              {["chat", "responses", "messages", "gemini", "ollama"].map(
                (k) => (
                  <option key={k}>{k}</option>
                ),
              )}
            </select>
          </label>
        )}
        <label>
          <span>
            {t("Ключ API", "API key")}
            <small>
              {initial && initial.key !== "none"
                ? t(
                    "•••••• · пусто для сохранения",
                    "•••••• · leave blank to keep",
                  )
                : editable(c.kind)
                  ? t("Необязательно", "Optional")
                  : t("Нужен для запросов", "Required for requests")}
            </small>
          </span>
          <input
            ref={key}
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            disabled={forget}
            placeholder={t("Введите новый ключ", "Enter new key")}
          />
        </label>
        {initial && initial.key !== "none" && (
          <label>
            {t("Удалить ключ при сохранении", "Remove key on save")}
            <input
              type="checkbox"
              checked={forget}
              onChange={(e) => {
                key.current!.value = "";
                drop(e.target.checked);
              }}
            />
          </label>
        )}
        <label>
          <span>
            {t("Новый ключ только на сеанс", "Keep new key in memory only")}
            <small>
              {secure
                ? t(
                    "Иначе используется системная защита",
                    "Otherwise protected by OS",
                  )
                : t("Системная защита недоступна", "OS protection unavailable")}
            </small>
          </span>
          <input
            type="checkbox"
            disabled={!secure || forget}
            checked={temporary}
            onChange={(e) => temp(e.target.checked)}
          />
        </label>
        <label>
          Model ID
          <input
            className="pvModel"
            value={c.model}
            onChange={(e) => patch({ model: e.target.value.trim() })}
            placeholder={t("Можно выбрать позже", "Select later")}
          />
        </label>
        {editable(c.kind) && (
          <>
            <Field
              label={t("Окно контекста", "Context window")}
              help={t(
                "0 — без дополнительного ограничения",
                "0 disables additional limit",
              )}
              value={c.context}
              set={(context) => patch({ context })}
            />
            <Field
              label={t("Предел ответа модели", "Model output cap")}
              value={c.max}
              set={(max) => patch({ max })}
            />
          </>
        )}
        <Field
          label={t("Таймаут, с", "Timeout, s")}
          value={c.gen.timeout}
          min={1}
          max={1800}
          set={(timeout) => patch({ gen: { ...c.gen, timeout } })}
        />
        {c.kind === "custom" && (
          <div>
            <small>
              {t(
                "Включайте только параметры, поддерживаемые сервером и моделью",
                "Enable only parameters supported by server and model",
              )}
            </small>
            <div className="pvRow">
              {[
                "stream",
                "temperature",
                "top_p",
                ...(["chat", "responses"].includes(c.protocol)
                  ? ["reasoning_effort"]
                  : []),
              ].map((k) => (
                <button
                  type="button"
                  className={c.options.includes(k) ? "current" : ""}
                  key={k}
                  onClick={() =>
                    patch({
                      options: c.options.includes(k)
                        ? c.options.filter((x) => x !== k)
                        : [...c.options, k],
                    })
                  }
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
        )}
        <label>
          {t("Подключение включено", "Connection enabled")}
          <input
            type="checkbox"
            checked={c.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
          />
        </label>
        <Notice t={t} error={error} />
        <div className="pvRow">
          <button className="primary pvSave" disabled={!!busy}>
            {t("Сохранить", "Save")}
          </button>
          <small>
            {t(
              "Сохранение не отправляет запросов",
              "Saving does not contact the server",
            )}
          </small>
        </div>
      </form>
    </Dialog>
  );
}
export function Generation({
  c,
  t,
  run,
  model,
}: {
  c: Connection;
  t: T;
  run: Run;
  model: string;
}) {
  const [g, set] = useState(c.gen),
    [saved, done] = useState(false);
  const flags = capabilities(
    c,
    c.models.find((x) => x.id === model),
  );
  const change = (p: Partial<typeof g>) => {
    done(false);
    set({ ...g, profile: 4, ...p });
  };
  return (
    <form
      className="pvForm"
      onSubmit={async (e) => {
        e.preventDefault();
        done(!(await run({ op: "configure", config: { ...c, gen: g } })).error);
      }}
    >
      <label>
        {t("Профиль", "Profile")}
        <select
          value={g.profile}
          onChange={(e) => {
            const profile = +e.target.value;
            done(false);
            set(
              profile === 4
                ? { ...g, profile }
                : {
                    ...standard,
                    profile,
                    limit: [768, 2048, 4096, 512][profile],
                    budget: [8000, 16000, 32000, 4000][profile],
                  },
            );
          }}
        >
          {[
            t("Быстрый анализ", "Quick analysis"),
            t("Стандартный", "Standard"),
            t("Глубокий анализ", "Deep analysis"),
            t("Экономичный", "Economy"),
            t("Пользовательский", "Custom"),
          ].map((x, i) => (
            <option key={x} value={i}>
              {x}
            </option>
          ))}
        </select>
      </label>
      <Field
        label={t("Бюджет контекста", "Context budget")}
        help={t(
          "Предел оценки входных токенов",
          "Estimated input token ceiling",
        )}
        min={128}
        value={g.budget}
        set={(budget) => change({ budget })}
      />
      <Field
        label={t("Длина ответа", "Output limit")}
        help={t(
          "Максимум токенов на генерацию",
          "Maximum tokens per generation",
        )}
        min={1}
        value={g.limit}
        set={(limit) => change({ limit })}
      />
      <Field
        label={t("Таймаут, с", "Timeout, s")}
        help={t("Общее время ожидания", "Total request deadline")}
        min={1}
        max={1800}
        value={g.timeout}
        set={(timeout) => change({ timeout })}
      />
      {flags.stream && (
        <label>
          {t(
            "Показывать ответ по мере генерации",
            "Stream response while generating",
          )}
          <input
            type="checkbox"
            checked={g.stream}
            onChange={(e) => change({ stream: e.target.checked })}
          />
        </label>
      )}
      {flags.temperature && (
        <Field
          label={t("Температура", "Temperature")}
          help={t(
            "Разнообразие ответа, пусто — автоматически",
            "Variation, blank for automatic",
          )}
          max={1}
          step={0.01}
          value={g.temperature}
          set={(n) =>
            change({ temperature: isNaN(n) ? undefined : n, top: undefined })
          }
        />
      )}
      {flags.top && (
        <Field
          label="Top P"
          help={t(
            "Порог вероятности вместо температуры",
            "Probability threshold instead of temperature",
          )}
          min={0.01}
          max={1}
          step={0.01}
          value={g.top}
          set={(n) =>
            change({ top: isNaN(n) ? undefined : n, temperature: undefined })
          }
        />
      )}
      {flags.effort && (
        <label>
          {t("Глубина рассуждения", "Reasoning effort")}
          <select
            value={g.effort || ""}
            onChange={(e) => change({ effort: e.target.value })}
          >
            {["", "low", "medium", "high"].map((x) => (
              <option key={x} value={x}>
                {x || t("Авто", "Auto")}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="pvRow">
        <button className="primary">{t("Сохранить", "Save")}</button>
        <button
          type="button"
          onClick={() => {
            done(false);
            set(standard);
          }}
        >
          {t("Сбросить", "Reset")}
        </button>
        {saved && t("Сохранено", "Saved")}
      </div>
    </form>
  );
}
