import { useEffect, useRef, useState } from "react";
import { FolderOpen, ShieldCheck, X } from "lucide-react";
import type { Ref, Variant, Commit } from "../../workspace";
import type { Shot } from "../../shared";
import { date, problem, type T } from "../ui";

export type Form = {
  id: number;
  name: string;
  source?: Ref;
  variant?: Variant;
  remove?: boolean;
};
export function VariantDialog({
  form,
  t,
  close,
  done,
}: {
  form: Form;
  t: T;
  close: () => void;
  done: (id?: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { id, variant: v, remove } = form;
  const [name, rename] = useState(remove ? "" : v?.name || "");
  const [color, tint] = useState(v?.color || "#36bfa2");
  const [description, describe] = useState(v?.description || "");
  const [folder, choose] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [tree, link] = useState(false);
  const [source, pick] = useState<Ref>(form.source || { id, kind: "disk" });
  const [shots, history] = useState<Shot[]>([]);
  const [commits, log] = useState<Commit[]>([]);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    if (!v) {
      window.ark
        .run({ op: "history", id })
        .then(history)
        .catch((e) => warn(problem(e, t)));
      window.ark
        .run({ op: "repo", id })
        .then((r) => log(r.commits))
        .catch((e) => warn(problem(e, t)));
    }
    return () => d.close();
  }, []);
  const undo = !!v?.removed;
  const action = remove
    ? undo
      ? t("Вернуть в архив", "Restore to archive")
      : t("В корзину", "Move to bin")
    : v
      ? t("Сохранить", "Save")
      : t("Создать вариант", "Create variant");
  async function save() {
    wait(true);
    warn("");
    const meta = { name, color, description };
    try {
      if (v) {
        if (remove)
          await window.ark.run({
            op: "removeVariant",
            id,
            name,
            undo,
            confirm: true,
          });
        else await window.ark.run({ op: "editVariant", id, meta });
        done();
      } else
        done(
          await window.ark.run({
            op: "createVariant",
            meta,
            source,
            parent: folder,
            worktree: tree && source.kind === "commit",
          }),
        );
    } catch (e) {
      warn(problem(e, t));
      wait(false);
    }
  }
  return (
    <dialog
      className="variantDialog"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="dialogTitle">
        <h3>
          {v && !remove ? t("Свойства варианта", "Variant details") : action}
        </h3>
        <button disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {remove ? (
        <>
          <p>
            {undo
              ? t(
                  "Вернуть папку на исходное место без возобновления наблюдения.",
                  "Move the folder back without resuming tracking.",
                )
              : t(
                  "Папка будет перемещена в Rewind-Removed рядом с исходной. История сохранится. Остановите редактор и сервер.",
                  "Move this folder to Rewind-Removed beside the original. History is kept. Stop your editor and server.",
                )}
          </p>
          <code>{v?.path}</code>
          <p>
            {t("Для подтверждения введите имя", "Type the name to confirm")} ·{" "}
            <strong>{v?.name}</strong>
          </p>
        </>
      ) : (
        !v && (
          <>
            <label>
              {t("Источник", "Source")} · {form.name}
            </label>
            <select
              aria-label={t("Источник", "Source")}
              value={
                source.kind === "shot"
                  ? "#" + source.shot
                  : source.kind === "commit"
                    ? source.hash
                    : "disk"
              }
              onChange={(e) => {
                const key = e.target.value;
                link(false);
                pick(
                  key === "disk"
                    ? { kind: "disk", id }
                    : key.startsWith("#")
                      ? { kind: "shot", id, shot: +key.slice(1) }
                      : { kind: "commit", id, hash: key },
                );
              }}
            >
              <option value="disk">
                {t("Текущая рабочая папка", "Current working directory")}
              </option>
              <optgroup label={t("Контрольные точки", "Snapshots")}>
                {shots.map((s) => (
                  <option key={s.id} value={"#" + s.id}>
                    #{s.id} · {date(s.time)} · {s.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Git">
                {source.kind === "commit" &&
                  !commits.some((c) => c.hash === source.hash) && (
                    <option value={source.hash}>{source.hash}</option>
                  )}
                {commits.map((c) => (
                  <option key={c.hash} value={c.hash}>
                    {c.hash.slice(0, 8)} · {c.message.slice(0, 75)}
                  </option>
                ))}
              </optgroup>
            </select>
            {source.kind === "commit" && (
              <label>
                <input
                  type="checkbox"
                  checked={tree}
                  onChange={(e) => link(e.target.checked)}
                />
                {t(
                  "Git Worktree · отдельный HEAD, общая база Git",
                  "Git Worktree · detached HEAD, shared Git database",
                )}
              </label>
            )}
          </>
        )
      )}
      <input
        aria-label={t("Имя варианта", "Name")}
        autoFocus
        maxLength={80}
        placeholder={t("Название", "Name")}
        value={name}
        onChange={(e) => rename(e.target.value)}
      />
      {!remove && (
        <>
          <textarea
            maxLength={1000}
            value={description}
            placeholder={t("Описание", "Description")}
            onChange={(e) => describe(e.target.value)}
          />
          <div className="vbar">
            <label>
              {t("Цвет", "Color")}
              <input
                type="color"
                value={color}
                onChange={(e) => tint(e.target.value)}
              />
            </label>
            {["#36bfa2", "#9160ef", "#ed9361", "#5685f5", "#e5659b"].map(
              (c) => (
                <button
                  key={c}
                  title={c}
                  style={{ background: c }}
                  className={"swatch " + (c === color ? "picked" : "")}
                  onClick={() => tint(c)}
                />
              ),
            )}
          </div>
          {!v && (
            <>
              <button
                className="chooseFolder"
                onClick={() =>
                  window.ark
                    .folder()
                    .then((s) => {
                      if (s) choose(s);
                    })
                    .catch((e) => warn(problem(e, t)))
                }
              >
                <FolderOpen />
                {folder ||
                  t("Выберите родительскую папку", "Choose parent folder")}
              </button>
              <p>
                <ShieldCheck />{" "}
                {t(
                  "Новая подпапка вне проектов. Копируются только разрешённые файлы. Проверьте исключения перед созданием.",
                  "A new folder outside tracked projects. Only allowed files are copied. Check exclusions first.",
                )}
              </p>
            </>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="minus">
          {error}
        </p>
      )}
      <div className="actions">
        <button disabled={busy} onClick={close}>
          {t("Отмена", "Cancel")}
        </button>
        <button
          className="primary"
          disabled={
            busy ||
            !name.trim() ||
            (!!remove && name !== v?.name) ||
            (!v && !folder)
          }
          onClick={save}
        >
          {busy ? "…" : action}
        </button>
      </div>
    </dialog>
  );
}
