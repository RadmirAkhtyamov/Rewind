import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Images,
  GitBranch,
  Workflow,
  Clapperboard,
  ChevronRight,
  History,
  Bookmark,
  X,
} from "lucide-react";
import type { Project, Shot } from "../shared";
import { date, size, type T } from "./ui";
import { useImage } from "./visual/Images";
type Common = { t: T; report: (e: unknown) => void };
export function Overview({
  p,
  t,
  open,
  select,
  report,
}: Common & {
  p: Project;
  open: (id: number, shot: number) => void;
  select: (area: number) => void;
}) {
  const [shots, set] = useState<Shot[]>([]);
  const url = useImage(p.cover);
  useEffect(() => {
    let mounted = true;
    window.ark
      .run({ op: "history", id: p.id })
      .then((a) => {
        if (mounted) set(a.slice(0, 6));
      })
      .catch(report);
    return () => {
      mounted = false;
    };
  }, [p.id, p.latest, p.count]);
  return (
    <section className="overview">
      <h1>{p.name}</h1>
      <code>{p.path}</code>
      <div className="summary">
        <span>
          <i className={p.active ? "live" : ""} />
          {p.active ? t("Отслеживается", "Tracking") : t("Пауза", "Paused")}
        </span>
        <span>{p.stack || t("Локальная папка", "Local folder")}</span>
        <span>
          {t("Точки", "Snapshots")} · {p.count}
        </span>
        <span>{size(p.size)}</span>
      </div>
      <div className="summaryBody">
        <div>
          <button className="cover" onClick={() => select(5)}>
            {url && url !== "error" ? (
              <img src={url} alt={p.cover?.route} />
            ) : (
              <>
                <Images />
                {t("Настроить захват интерфейса", "Set up visual capture")}
              </>
            )}
          </button>
          <div className="actions">
            <button className="current" onClick={() => select(5)}>
              <Images />
              {t("Визуальная история", "Visual history")}
            </button>
            <button onClick={() => select(3)}>
              <Clapperboard />
              Studio
            </button>
            <button onClick={() => select(2)}>
              <Workflow />
              {t("Варианты", "Variants")}
            </button>
          </div>
        </div>
        <div className="recentShots">
          <h3>{t("Последние точки", "Recent snapshots")}</h3>
          {shots.map((s) => (
            <button key={s.id} onClick={() => open(p.id, s.id)}>
              {s.pinned ? <Bookmark /> : <History />}
              <span className="crumb">
                {s.label || t("Автосохранение", "Autosave")}
                <code>
                  {date(s.time)} · Δ {s.changes}
                </code>
              </span>
              <ChevronRight />
            </button>
          ))}
          <button className="current" onClick={() => select(0)}>
            {t("Открыть историю", "Open history")} <ChevronRight />
          </button>
        </div>
      </div>
    </section>
  );
}
export function Tour({ t, close, report }: Common & { close: () => void }) {
  const [step, move] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const Icon = [Camera, History, Images, GitBranch][step];
  return (
    <dialog className="tour" ref={dialog} onCancel={close}>
      <div className="actions">
        <Icon />
        <small>Rewind · {step + 1} / 4</small>
        <button title={t("Закрыть", "Close")} onClick={close}>
          <X />
        </button>
      </div>
      <h2>
        {
          [
            t("Сохраните отправную точку", "Save your starting point"),
            t("Вернитесь к нужной версии", "Go back in time"),
            t("Посмотрите, как менялся интерфейс", "See your interface evolve"),
            t("Попробуйте другую идею", "Try another direction"),
          ][step]
        }
      </h2>
      <p>
        {
          [
            t(
              "Добавьте папку. Первую точку программа создаст автоматически. Перед экспериментом нажмите Ctrl+Shift+S, введите название и сохраните точку.",
              "Add a folder. The first snapshot is automatic. Before experimenting, press Ctrl+Shift+S, name your snapshot and save it.",
            ),
            t(
              "Выберите точку на ленте стрелками ← →. Для сравнения нажмите правой кнопкой другую точку. Выберите файл и проверьте предпросмотр перед восстановлением.",
              "Use ← → on the timeline. Right-click a second snapshot to compare. Choose a file and review the preview before restoring.",
            ),
            t(
              "Запустите локальный сайт самостоятельно. В настройках захвата на вкладке «Лента» укажите адрес и включите захват. Сохранённые кадры можно сравнить или собрать в ролик в Studio (Alt+4).",
              "Start your local site, open Timeline capture settings, set its address and enable capture. Compare the frames or turn them into a video in Studio (Alt+4).",
            ),
            t(
              "Откройте «Варианты» (Alt+3) и создайте отдельную копию. Сравните результат и перенесите только нужные изменения. Git необязателен.",
              "Open Variants (Alt+3) and create an independent copy. Compare results and transfer selected changes. Git is optional.",
            ),
          ][step]
        }
      </p>
      <div className="actions">
        <button onClick={close}>{t("Пропустить", "Skip")}</button>
        {step > 0 && (
          <button onClick={() => move(step - 1)}>{t("Назад", "Back")}</button>
        )}
        <button
          className="primary"
          onClick={() => (step === 3 ? close() : move(step + 1))}
        >
          {step === 3 ? t("Готово", "Done") : t("Далее", "Next")}
          <ChevronRight />
        </button>
      </div>
      {!window.ark.isDemo && (
        <button
          className="demo"
          onClick={() => {
            close();
            void window.ark.demo().catch(report);
          }}
        >
          {t(
            "Открыть демопроект в отдельном профиле",
            "Open demo in a separate profile",
          )}
        </button>
      )}
    </dialog>
  );
}
