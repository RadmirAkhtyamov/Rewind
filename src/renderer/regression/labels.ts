import type { CaptureProfile, Outcome, Reason, Step } from "../../regression";
import type { T } from "../ui";

export function stepLabel(step: Step, t: T) {
  return {
    open: t("Открыть маршрут", "Open route"),
    arrive: t("Дождаться перехода", "Wait for navigation"),
    click: t("Нажать элемент", "Click element"),
    visible: t("Проверить видимость", "Check visibility"),
    capture: t("Контрольный снимок", "Checkpoint"),
  }[step.kind];
}
export function outcomeLabel(outcome: Outcome, t: T) {
  return {
    passed: t("Пройдено", "Passed"),
    functional: t("Функциональное расхождение", "Functional difference"),
    visual: t("Визуальное расхождение", "Visual difference"),
    unavailable: t("Проверка недоступна", "Check unavailable"),
    stopped: t("Остановлено пользователем", "Stopped by user"),
    skipped: t("Не выполнено", "Not run"),
  }[outcome];
}
export function reasonLabel(reason: Reason, t: T) {
  return {
    missing: t(
      "Элемент не найден до истечения таймаута.",
      "Element was not found before the timeout.",
    ),
    ambiguous: t(
      "Найдено несколько элементов с этим идентификатором.",
      "Multiple elements match this identifier.",
    ),
    hidden: t(
      "Элемент не стал видимым или доступным в пределах таймаута.",
      "Element did not become visible or enabled before the timeout.",
    ),
    covered: t(
      "Другой элемент перекрывает цель.",
      "Another element covers the target.",
    ),
    route: t(
      "Ожидаемый маршрут недоступен. Поддерживаются пути без параметров и якорей.",
      "Expected route is unavailable. Use paths without query strings or fragments.",
    ),
    offline: t(
      "Страница или локальный сервер недоступны.",
      "Page or local server is unavailable.",
    ),
    origin: t(
      "Переход за пределы разрешённого origin заблокирован.",
      "Navigation outside the allowed origin was blocked.",
    ),
    originChanged: t(
      "Origin проекта изменился после записи сценария.",
      "The project's origin has changed since recording.",
    ),
    timeout: t("Время ожидания шага истекло.", "The step timed out."),
    baseline: t("Эталон недоступен.", "Baseline is unavailable."),
    profile: t(
      "Профиль или размеры кадров несовместимы.",
      "Capture profiles or frame sizes are incompatible.",
    ),
    capture: t(
      "Не удалось получить контрольный PNG.",
      "Could not capture the checkpoint PNG.",
    ),
    limit: t(
      "Достигнут лимит шагов, кадров или локального хранилища.",
      "The step, frame, or local storage limit was reached.",
    ),
    target: t(
      "Выберите элемент с уникальным id или data-testid.",
      "Select an element with a unique id or data-testid.",
    ),
    session: t(
      "Сессия недоступна. Закройте активную запись или прогон и повторите.",
      "The session is unavailable. End any active recording or run, then retry.",
    ),
    storage: t(
      "Не удалось сохранить данные регрессии.",
      "Could not save regression data.",
    ),
  }[reason];
}
export function profileLabel(p: CaptureProfile, t: T) {
  return `${p.device} · ${p.width} × ${p.height} · ${p.scale}× · ${
    p.full ? t("вся страница", "full page") : t("область просмотра", "viewport")
  }`;
}
export function durationLabel(duration: number, t: T) {
  return (
    (duration / 1000).toLocaleString(document.documentElement.lang, {
      maximumFractionDigits: 2,
    }) +
    " " +
    t("с", "s")
  );
}
