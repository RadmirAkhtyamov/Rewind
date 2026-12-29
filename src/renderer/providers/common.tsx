import { useEffect, useState } from "react";
import type {
  Action,
  State,
  Prefs,
  Result,
  Connection,
  Policy,
} from "../../providers/model";
import { local } from "../../providers/model";
import type { T } from "../ui";
export type Props = { t: T; projects: { id: number; name: string }[] };
export type Run = (a: Action) => Promise<Result>;
export function useProviders() {
  const [state, set] = useState<State>(),
    [error, fail] = useState(""),
    [busy, wait] = useState("");
  async function run(a: Action): Promise<Result> {
    wait(a.op);
    fail("");
    try {
      const result = await window.ark.provider(a);
      if (result.state) set(result.state);
      fail(result.error || "");
      return result;
    } catch {
      fail("storage");
      return { error: "storage" };
    } finally {
      wait("");
    }
  }
  useEffect(() => {
    void run({ op: "state" });
  }, []);
  function patch(p: Partial<Prefs>) {
    if (state) return run({ op: "prefs", prefs: { ...state.prefs, ...p } });
  }
  return { state, error, busy, run, patch, fail };
}
export const money = (n?: number) =>
  n == null ? "—" : "$" + Number(n.toPrecision(5));
export function message(t: T, code: string) {
  const labels: Record<string, string> = {
    ok: t("Готово", "Completed"),
    running: t("Генерация…", "Generating…"),
    configured: t("Настроен", "Configured"),
    connected: t("Подключён", "Connected"),
    disabled: t("Отключён", "Disabled"),
    none: t("Не настроен", "Not configured"),
    auth: t("Ключ отклонён. Замените ключ.", "Invalid key. Replace it."),
    access: t("Проверьте права на модель.", "Check model access."),
    quota: t(
      "Квота исчерпана. Проверьте баланс.",
      "Quota exhausted. Check billing.",
    ),
    rate: t(
      "Лимит частоты. Подождите перед повтором.",
      "Rate limited. Wait before retrying.",
    ),
    server: t(
      "Ошибка сервера. Проверьте его состояние.",
      "Server error. Check server status.",
    ),
    context: t(
      "Сократите контекст или лимит ответа.",
      "Reduce context or output limit.",
    ),
    budget: t(
      "Достигнут бюджет. Проверьте лимиты.",
      "Budget reached. Check limits.",
    ),
    unknown: t("Подтвердите неизвестную стоимость.", "Confirm unknown cost."),
    limit: t(
      "Сократите запрос или проверьте лимиты.",
      "Reduce request or check limits.",
    ),
    parameter: t(
      "Проверьте протокол и параметры модели.",
      "Check protocol and model parameters.",
    ),
    format: t(
      "Неожиданный ответ. Проверьте тип API.",
      "Invalid response. Check API type.",
    ),
    interrupted: t(
      "Ответ неполный. Проверьте сеть и лимит ответа.",
      "Partial response. Check network and output limit.",
    ),
    cancel: t(
      "Отменено. Провайдер мог учесть часть запроса.",
      "Cancelled. Partial usage may be billed.",
    ),
    timeout: t(
      "Истекло время ожидания. Проверьте сервер и таймаут.",
      "Timed out. Check server and timeout.",
    ),
    offline: t(
      "Нет соединения. Проверьте сеть и адрес.",
      "Cannot connect. Check network and URL.",
    ),
    unavailable: t(
      "Локальный сервер недоступен. Проверьте порт и запуск.",
      "Local server unavailable. Check port and service.",
    ),
    key: t("Проверьте ключ подключения.", "Check connection key."),
    secure: t(
      "Системная защита недоступна. Выберите временный ключ.",
      "Secure storage unavailable. Use session only.",
    ),
    model: t(
      "Проверьте ID модели и базовый адрес.",
      "Check model ID and base URL.",
    ),
    binding: t(
      "Для нового адреса удалите ключ или введите новый.",
      "Remove or replace the key for the new endpoint.",
    ),
    address: t(
      "Укажите HTTPS или локальный HTTP без параметров и логина.",
      "Use HTTPS or loopback HTTP without query or credentials.",
    ),
    busy: t(
      "Дождитесь завершения операции.",
      "Wait for the current operation.",
    ),
    policy: t(
      "Проверьте разрешения передачи данных и исключения.",
      "Check privacy permissions and exclusions.",
    ),
    changed: t(
      "Контекст изменился или подтверждение устарело. Откройте просмотр снова.",
      "Context changed or approval expired. Review again.",
    ),
    storage: t(
      "Проверьте свободное место и доступ к профилю.",
      "Check disk space and profile access.",
    ),
    config: t("Проверьте значения полей.", "Check field values."),
  };
  return labels[code] || labels.config;
}
export function Notice({ error, t }: { error: string; t: T }) {
  return error ? (
    <div role="alert" className="pvError">
      {message(t, error)}
    </div>
  ) : null;
}
export function channel(t: T, c: Connection) {
  return local(c.base)
    ? t("Локальный адрес", "Loopback")
    : t("Сеть", "Network");
}
export function status(c: Connection) {
  return !c.enabled
    ? "disabled"
    : c.key === "none" && !["ollama", "lm", "custom"].includes(c.kind)
      ? "none"
      : c.status;
}
export function PolicySelect({
  value,
  set,
  t,
  inherit,
}: {
  value?: Policy;
  set: (s: Policy) => void;
  t: T;
  inherit?: boolean;
}) {
  return (
    <select
      className="pvPolicy"
      value={value || ""}
      onChange={(e) => set(e.target.value as Policy)}
    >
      {inherit && <option value="">{t("Как в общих", "Inherit")}</option>}
      <option value="off">{t("Без сети · вручную", "Offline · manual")}</option>
      <option value="local">{t("Только локальные", "Loopback only")}</option>
      <option value="network">{t("Разрешить сеть", "Allow network")}</option>
    </select>
  );
}
export function Field({
  label,
  value,
  set,
  help,
  min = 0,
  max = 100000000,
  step = 1,
}: {
  label: string;
  value?: number;
  set: (n: number) => void;
  help?: string;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label>
      <span>
        {label}
        {help && <small>{help}</small>}
      </span>
      <input
        type="number"
        value={value ?? ""}
        min={min}
        max={max}
        step={step}
        onChange={(e) => set(e.target.valueAsNumber)}
      />
    </label>
  );
}
