import { useEffect as useAuto } from "react";
import { useState } from "react";
import { History, NotebookPen, ShieldCheck, Trash2 } from "lucide-react";
import type { Cleanup, Project, Revision, Shot } from "../shared";
import { date, problem, size, type T } from "./ui";
import { Modal } from "./Modal";
import { useDraftGuard } from "./studio/DraftGuard";

const api = window.ark;
export function Note({
  shot,
  t,
  pause,
}: {
  shot: Shot;
  t: T;
  pause: () => void;
}) {
  const [edit, set] = useState<Shot>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const close = () => {
    set(undefined);
    warn("");
  };
  return (
    <>
      <button
        className={shot.note ? "current" : ""}
        title={shot.note || t("Название и заметка", "Title and note")}
        onClick={() => {
          pause();
          set(shot);
        }}
      >
        <NotebookPen />
        {t("Заметка", "Note")}
      </button>
      {edit && (
        <Modal
          t={t}
          close={close}
          heading={t("Сведения о точке", "Snapshot details")}
        >
          <p>
            {date(edit.time)} · #{edit.id}
          </p>
          <form
            className="noteForm"
            onSubmit={async (event) => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              const label = String(values.get("label")).trim();
              if (!edit.automatic && !label) {
                warn(t("Укажите название", "Enter a title"));
                return;
              }
              try {
                wait(true);
                await api.run({
                  op: "annotate",
                  id: edit.id,
                  label,
                  note: String(values.get("note")),
                });
                close();
              } catch (e) {
                warn(problem(e, t));
              } finally {
                wait(false);
              }
            }}
          >
            <label>
              {t("Название", "Title")}
              <input
                name="label"
                maxLength={120}
                defaultValue={edit.label}
                placeholder={t("Автосохранение", "Autosave")}
              />
            </label>
            <label>
              {t("Заметка", "Note")}
              <textarea name="note" maxLength={4000} defaultValue={edit.note} />
            </label>
            <p>
              {t(
                "Очистка сохраняет точки с названием или заметкой.",
                "Cleanup keeps snapshots with a title or a note.",
              )}
            </p>
            {error && <p className="minus">{error}</p>}
            <button disabled={busy} className="primary">
              {t("Сохранить", "Save")}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

export function FileHistory({
  autoClose,
  restore,
  id,
  path,
  t,
  jump,
  pause,
}: {
  id: number;
  path?: string;
  autoClose?: () => void;
  restore?: boolean;
  t: T;
  jump: (id: number, path: string) => void;
  pause: () => void;
}) {
  const [view, set] = useState<{ name: string; items: Revision[] }>();
  const [error, warn] = useState("");
  async function open() {
    if (!path) return;
    pause();
    try {
      set({ name: path, items: await api.run({ op: "revisions", id, path }) });
    } catch (e) {
      warn(problem(e, t));
    }
  }
  useAuto(() => {
    if (autoClose) void open();
  }, []);
  const title = restore
    ? t("Выберите точку восстановления", "Choose restore snapshot")
    : t("История файла", "File history");
  return (
    <>
      <button
        style={autoClose ? { display: "none" } : undefined}
        title={title}
        disabled={!path}
        onClick={open}
      >
        <History />
        {title}
      </button>
      {(view || error) && (
        <Modal
          heading={title}
          t={t}
          close={() => {
            set(undefined);
            warn("");
          }}
        >
          <code>{view?.name}</code>
          {error && <p className="minus">{error}</p>}
          <div className="events">
            {view?.items.map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  jump(r.id, view.name);
                  autoClose?.();
                  set(undefined);
                }}
              >
                <b className={r.kind === "-" ? "minus" : "ok"}>{r.kind}</b>
                <span>
                  {date(r.time)} · #{r.id}
                </span>
                <strong>{r.label || t("Автосохранение", "Autosave")}</strong>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

export function Maintenance({ projects, t }: { projects: Project[]; t: T }) {
  const [key, select] = useState(0);
  const project = projects.find((p) => p.id === key) || projects[0];
  const [days, age] = useState(30);
  const guard = useDraftGuard(t);
  const [plan, show] = useState<Cleanup>();
  const [busy, wait] = useState(false);
  const [status, tell] = useState("");
  const [error, warn] = useState("");
  async function attempt(action: () => Promise<void>) {
    wait(true);
    warn("");
    tell("");
    try {
      await action();
    } catch (e) {
      show(undefined);
      warn(problem(e, t));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="maintenance">
      <button
        disabled={busy}
        onClick={() =>
          attempt(async () => {
            const n = await api.run({ op: "verify" });
            tell(
              t(
                "Целостность подтверждена. Объектов проверено",
                "Integrity verified. Objects checked",
              ) +
                " · " +
                n,
            );
          })
        }
      >
        <ShieldCheck />
        {t("Проверить целостность", "Verify integrity")}
      </button>
      {project && (
        <>
          <h3>{t("Очистка автосохранений", "Autosave cleanup")}</h3>
          <p>
            {t(
              "Ручные, закреплённые, именованные и последние точки каждого проекта, а также точки с заметками защищены.",
              "Manual, bookmarked, named, annotated and latest snapshots are protected.",
            )}
          </p>
          <label>
            {t("Проект", "Project")}
            <select
              disabled={busy}
              title={project.path}
              value={project.id}
              onChange={(e) => select(+e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · #{p.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Период", "Period")}
            <select
              disabled={busy}
              value={days}
              onChange={(e) => age(+e.target.value)}
            >
              {[90, 30, 7, 0].map((n) => (
                <option value={n} key={n}>
                  {n
                    ? t("Старше " + n + " дней", "Older than " + n + " days")
                    : t("За всё время", "All time")}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy}
            onClick={() =>
              attempt(async () => {
                const p = await api.run({
                  op: "preview",
                  id: project.id,
                  days,
                });
                if (!p.ids.length)
                  tell(t("Нет точек для очистки", "No eligible snapshots"));
                else {
                  await guard.check(p.ids, "shot");
                  show(p);
                }
              })
            }
          >
            {t("Посмотреть перед очисткой", "Preview cleanup")}
          </button>
          {plan && (
            <Modal
              t={t}
              heading={t("Подтвердите очистку", "Confirm cleanup")}
              close={() => show(undefined)}
            >
              <code>{projects.find((p) => p.id === plan.project)?.path}</code>
              <p>
                {t("Автосохранений к удалению", "Autosaves to delete")} ·{" "}
                {plan.ids.length}
              </p>
              <div className="ids">
                {plan.ids.map((n, i) => (
                  <div key={n}>
                    #{n} · {date(plan.times[i])}
                  </div>
                ))}
              </div>
              <p>
                {t("Данные объектов", "Object data")} · {size(plan.bytes)}
              </p>
              <p>
                {t(
                  "Место станет доступно внутри базы. Исходники останутся без изменений. Удаление точек необратимо.",
                  "Space will be reusable inside the database. Source files will stay intact. Snapshot deletion is permanent.",
                )}
              </p>
              {guard.warning}
              <div className="actions">
                <button onClick={() => show(undefined)}>
                  {t("Отмена", "Cancel")}
                </button>
                <button
                  className="danger"
                  disabled={busy || guard.blocked}
                  onClick={() =>
                    attempt(async () => {
                      await api.run({ op: "prune", plan });
                      show(undefined);
                      tell(
                        t("Удалено точек", "Snapshots deleted") +
                          " · " +
                          plan.ids.length,
                      );
                    })
                  }
                >
                  <Trash2 />
                  {t("Удалить точки", "Delete snapshots")}
                </button>
              </div>
            </Modal>
          )}
        </>
      )}
      {busy && <p>{t("Обработка…", "Working…")}</p>}
      {error && <p className="minus">{error}</p>}
      {status && (
        <p role="status" className="ok">
          {status}
        </p>
      )}
    </div>
  );
}
