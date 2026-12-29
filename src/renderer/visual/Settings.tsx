import { useEffect, useRef, useState } from "react";
import { X, Search, ShieldCheck } from "lucide-react";
import { profiles, validated, type Device, type Visual } from "../../visual";
import { size, type T } from "../ui";
import { useDraftGuard } from "../studio/DraftGuard";
import { purge } from "./Images";
export function status(key: string, t: T) {
  const labels: Record<string, string> = {
    queued: t("Захват…", "Capturing…"),
    ready: t("Сохранено", "Saved"),
    OFFLINE: t("Сервер недоступен", "Server unavailable"),
    STALE: t(
      "Проект изменился. Повторите захват.",
      "Project changed. Capture again.",
    ),
    MEDIA_DB: t("База изображений недоступна", "Visual database unavailable"),
    MEDIA_LIMIT: t("Лимит изображений исчерпан", "Image quota exceeded"),
    TIMEOUT: t("Время ожидания истекло", "Capture timed out"),
    UNSTABLE: t("Страница меняется", "Page still changing"),
    PAGE: t("Проверьте маршрут и перенаправления", "Check route and redirects"),
    ASSETS: t(
      "Не загрузились шрифты или изображения",
      "Fonts or images failed to load",
    ),
    DIMENSIONS: t("Страница слишком велика", "Page too large"),
  };
  return (
    (key.startsWith("partial:") ? t("Частично · ", "Partial · ") : "") +
    (labels[key.split(":").at(-1)!] ?? key)
  );
}
export function Settings({
  id,
  data,
  t,
  close,
}: {
  id: number;
  data: Visual;
  t: T;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [c, set] = useState(data.config);
  const [routes, edit] = useState(c.routes.join("\n"));
  const [msg, tell] = useState("");
  const [servers, found] = useState<string[]>([]);
  const [days, age] = useState(30);
  const guard = useDraftGuard(t);
  const [ids, review] = useState<number[]>();
  const [busy, wait] = useState(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  async function attempt(fn: () => Promise<void>) {
    tell("");
    wait(true);
    try {
      await fn();
    } catch {
      tell(
        t(
          "Проверьте локальный адрес, маршруты и лимиты. Обновите предпросмотр перед очисткой.",
          "Check local URL, routes and limits. Refresh preview before cleanup.",
        ),
      );
    } finally {
      wait(false);
    }
  }
  async function detect() {
    const list = await window.ark.run({ op: "detect", id });
    found(list);
    tell(
      list.length
        ? t(
            "Выберите сервер этого проекта",
            "Choose the server for this project",
          )
        : t(
            "Серверы не найдены. Укажите адрес вручную.",
            "No servers found. Enter the URL manually.",
          ),
    );
  }
  async function save() {
    const config = validated({
      ...c,
      routes: routes
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
    });
    await window.ark.run({ op: "configure", id, config });
    close();
  }
  return (
    <dialog className="visualSettings" ref={ref} onCancel={close}>
      <div className="dialogTitle">
        <h3>{t("Визуальная история", "Visual history")}</h3>
        <button onClick={close}>
          <X />
        </button>
      </div>
      <p>
        <ShieldCheck />{" "}
        {t(
          "Только локальный HTTP. Страницы открываются в изолированном Chromium.",
          "Local HTTP only. Pages open in isolated Chromium.",
        )}
      </p>
      <div className="vbar">
        <input
          aria-label="URL"
          value={c.origin}
          placeholder="http://localhost:5173"
          onChange={(e) => set({ ...c, origin: e.target.value })}
        />
        <button disabled={busy} onClick={() => attempt(detect)}>
          <Search />
          {t("Найти сервер", "Find server")}
        </button>
      </div>
      <div className="vbar">
        {servers.map((s) => (
          <button key={s} onClick={() => set({ ...c, origin: s })}>
            {s}
          </button>
        ))}
      </div>
      <label>
        {t("Маршруты · по одному в строке", "Routes · one per line")}
        <textarea value={routes} onChange={(e) => edit(e.target.value)} />
      </label>
      <div className="deviceList">
        {(Object.keys(profiles) as Device[]).map((d) => (
          <label key={d}>
            <input
              type="checkbox"
              checked={c.devices.includes(d)}
              onChange={(e) =>
                set({
                  ...c,
                  devices: e.target.checked
                    ? [...c.devices, d]
                    : c.devices.filter((v) => v !== d),
                })
              }
            />
            {d}
            <code>{d === "Custom" ? "W × H" : profiles[d].join("×")}</code>
          </label>
        ))}
      </div>
      {c.devices.includes("Custom") && (
        <div className="vbar">
          {(["width", "height"] as const).map((k) => (
            <input
              key={k}
              type="number"
              aria-label={k}
              min="240"
              max="3840"
              value={c[k]}
              onChange={(e) => set({ ...c, [k]: +e.target.value })}
            />
          ))}
        </div>
      )}
      <div className="vbar">
        <label>
          {t("Масштаб", "Scale")}
          <select
            value={c.scale}
            onChange={(e) => set({ ...c, scale: +e.target.value })}
          >
            {[0.5, 1, 1.5, 2].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Задержка, мс", "Delay, ms")}
          <input
            type="number"
            min="0"
            max="30000"
            value={c.delay}
            onChange={(e) => set({ ...c, delay: +e.target.value })}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={c.full}
            onChange={(e) => set({ ...c, full: e.target.checked })}
          />
          {t("Вся страница", "Full page")}
        </label>
      </div>
      <label>
        <input
          type="checkbox"
          checked={c.auto}
          onChange={(e) => set({ ...c, auto: e.target.checked })}
        />
        {t(
          "Автоматически при создании точки",
          "Automatically on each snapshot",
        )}
      </label>
      <label
        title={t(
          "Сохраняются геометрия, теги и классы. Без текста и значений полей.",
          "Stores layout, tags and classes. No text or field values.",
        )}
      >
        <input
          type="checkbox"
          checked={c.elements !== false}
          onChange={(e) => set({ ...c, elements: e.target.checked })}
        />
        {t(
          "Сохранять структуру для выбора элементов",
          "Save structure for element selection",
        )}
      </label>
      <div className="storageLine">
        <label>
          {t("Лимит проекта, МиБ", "Project quota, MiB")}
          <input
            type="number"
            min="1"
            value={c.quota}
            onChange={(e) => set({ ...c, quota: +e.target.value })}
          />
        </label>
        <p>
          {t("Изображения проекта", "Project images")} · {size(data.used)}{" "}
          &nbsp; {t("Все проекты", "All projects")} · {size(data.total)} &nbsp;{" "}
          {t("На диске", "On disk")} · {size(data.physical)}
        </p>
        <div className="vbar">
          <select
            value={days}
            disabled={busy}
            onChange={(e) => {
              review(undefined);
              age(+e.target.value);
            }}
          >
            {[90, 30, 7, 0].map((n) => (
              <option key={n} value={n}>
                {n
                  ? t("Старше " + n + " дней", "Older than " + n + " days")
                  : t("Всё время", "All time")}
              </option>
            ))}
          </select>
          <button
            disabled={busy}
            onClick={() =>
              attempt(async () => {
                review(undefined);
                const ids = await window.ark.run({
                  op: "reviewFrames",
                  id,
                  days,
                });
                if (ids.length) await guard.check(ids, "id");
                review(ids);
              })
            }
          >
            {t("Просмотр очистки", "Preview cleanup")}
          </button>
        </div>
        {ids && (
          <>
            <p>
              {t(
                "Удаление только кадров. Код, закладки и избранное защищены.",
                "Only frames are removed. Code, bookmarks and favorites are protected.",
              )}{" "}
              · {ids.length}
            </p>
            {!!ids.length && (
              <>
                <code>{ids.map((n) => "#" + n).join(", ")}</code>
                {guard.warning}
                <button
                  className="minus"
                  disabled={busy || guard.blocked}
                  onClick={() =>
                    attempt(async () => {
                      await window.ark.run({ op: "clearFrames", id, ids });
                      purge();
                      review(undefined);
                      tell(t("Очистка завершена", "Cleanup complete"));
                    })
                  }
                >
                  {t("Удалить кадры навсегда", "Permanently delete frames")}
                </button>
              </>
            )}
          </>
        )}
      </div>
      {msg && <p role="status">{msg}</p>}
      <div className="actions">
        <button onClick={close}>{t("Отмена", "Cancel")}</button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => attempt(save)}
        >
          {t("Сохранить", "Save")}
        </button>
      </div>
    </dialog>
  );
}
