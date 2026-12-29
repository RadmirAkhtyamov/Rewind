import { context as aiOpen } from "../ai/open";
import { useEffect, useState } from "react";
import {
  FolderOpen,
  Workflow,
  Plus,
  RefreshCw,
  Archive,
  ArchiveRestore,
  Trash2,
  GitBranch,
  Columns2,
  Ellipsis,
  PenLine,
  AppWindow,
  Boxes,
  LayoutGrid,
  CornerDownRight,
  Layers3,
  FileClock,
} from "lucide-react";
import type { Group, Variant } from "../../workspace";
import { date, problem, size, type T } from "../ui";
import { Thumbnail } from "../visual/Images";
import { VariantDialog, type Form } from "./VariantDialog";
import { VariantCompare } from "./VariantCompare";

export function Manager({
  id,
  t,
  rev,
  open,
}: {
  id: number;
  t: T;
  rev: number;
  open: (id: number) => void;
}) {
  const [group, set] = useState<Group>();
  const [error, warn] = useState("");
  const [refresh, load] = useState(0);
  const [filter, tab] = useState(0);
  const [tree, layout] = useState(false);
  const [form, edit] = useState<Form>();
  const [menu, context] = useState<{ x: number; y: number; v: Variant }>();
  const [compare, pair] = useState<number[]>();
  const [busy, wait] = useState(false);
  const fail = (err: unknown) => warn(problem(err, t));
  const reload = () => {
    load((n) => n + 1);
    warn("");
  };
  useEffect(() => {
    let valid = true;
    window.ark
      .run({ op: "family", id })
      .then((r) => {
        if (valid) set(r);
      })
      .catch(fail);
    return () => {
      valid = false;
    };
  }, [id, rev, refresh]);
  const all = group?.items || [];
  const active = all.filter((v) => !v.removed && !v.archived && !v.error);
  const current = all.find((v) => v.id === id) || all[0];
  const create = (v: Variant) => edit({ id: v.id, name: v.name });
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      context(undefined);
      if (e.key === "Escape") pair(undefined);
      if (e.key === "F5") {
        e.preventDefault();
        reload();
      }
      if (
        e.ctrlKey &&
        e.shiftKey &&
        e.code === "KeyN" &&
        current &&
        !current.archived
      ) {
        e.preventDefault();
        create(current);
      }
    }
    const hide = () => context(undefined);
    window.addEventListener("keydown", keys);
    window.addEventListener("click", hide);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("click", hide);
    };
  });
  async function archive(v: Variant) {
    wait(true);
    warn("");
    try {
      await window.ark.run({ op: "archive", id: v.id, archived: !v.archived });
      tab(v.archived ? 0 : 1);
    } catch (e) {
      fail(e);
    } finally {
      wait(false);
    }
  }
  function launch(v: Variant, tool: "folder" | "editor") {
    window.ark.run({ op: "launch", id: v.id, tool }).catch(fail);
  }
  function actions(v: Variant) {
    const form = { id: v.id, name: v.name, variant: v };
    return (
      <>
        <button
          disabled={!!v.error || !!v.archived}
          onClick={() => aiOpen({ project: v.id })}
        >
          AI Context
        </button>
        <button onClick={() => launch(v, "folder")}>
          <FolderOpen />
          {t("Открыть папку", "Open folder")}
        </button>
        {group?.editor && !v.archived && (
          <button onClick={() => launch(v, "editor")}>
            <AppWindow />
            {group.editor}
          </button>
        )}
        {!v.archived && (
          <button disabled={!!v.error} onClick={() => create(v)}>
            <Plus />
            {t("Создать на основе", "Create from this")}
          </button>
        )}
        {!!v.parent && !v.removed && (
          <>
            <button onClick={() => edit(form)}>
              <PenLine />
              {t("Свойства", "Edit details")}
            </button>
            <button disabled={busy} onClick={() => archive(v)}>
              {v.archived ? <ArchiveRestore /> : <Archive />}
              {v.archived
                ? t("Из архива", "Unarchive")
                : t("В архив", "Archive")}
            </button>
          </>
        )}
        {!!v.archived && (
          <button
            className="minus"
            onClick={() => edit({ ...form, remove: true })}
          >
            <Trash2 />
            {v.removed
              ? t("Вернуть в архив", "Restore to archive")
              : t("Удалить…", "Remove…")}
          </button>
        )}
      </>
    );
  }
  function popup(e: React.MouseEvent, v: Variant) {
    e.preventDefault();
    e.stopPropagation();
    context({
      x: Math.min(e.clientX, window.innerWidth - 240),
      y: Math.min(e.clientY, window.innerHeight - 270),
      v,
    });
  }
  const entries = all.filter((v) =>
    filter === 2
      ? v.removed
      : filter === 1
        ? v.archived && !v.removed
        : !v.archived && !v.removed,
  );
  function depth(v: Variant) {
    let n = 0,
      p = v.parent;
    while (p && n < all.length) {
      n++;
      p = all.find((i) => i.id === p)?.parent || 0;
    }
    return n;
  }
  function order(parent: number): Variant[] {
    return all
      .filter((i) => Number(i.parent) === parent)
      .flatMap((i) => [i, ...order(i.id)]);
  }
  return (
    <section className="branches manager">
      {error && (
        <button className="error" onClick={() => warn("")}>
          {error}
        </button>
      )}
      {compare ? (
        <VariantCompare
          items={active}
          initial={compare}
          t={t}
          rev={rev + refresh}
          close={() => pair(undefined)}
          fail={fail}
        />
      ) : (
        <>
          <div className="vbar branchBar">
            {[
              t("Рабочие", "Active"),
              t("Архив", "Archive"),
              t("Корзина", "Bin"),
            ].map((s, i) => (
              <button
                key={i}
                className={filter === i ? "current" : ""}
                onClick={() => tab(i)}
              >
                {s}
              </button>
            ))}
            <div className="spacer" />
            <button title="F5" onClick={reload}>
              <RefreshCw />
            </button>
            <button
              title={t("Дерево происхождения", "Lineage tree")}
              className={tree ? "current" : ""}
              onClick={() => layout(!tree)}
            >
              {tree ? <LayoutGrid /> : <Workflow />}
            </button>
            <button
              className="primary createVariant"
              title="Ctrl+Shift+N"
              disabled={!active.length}
              onClick={() =>
                create(active.includes(current) ? current : active[0])
              }
            >
              <Plus />
              {t("Новый вариант", "New variant")}
            </button>
          </div>
          {group?.interrupted.map(({ path: p, canDismiss }) => (
            <div key={p} className="vbar minus">
              {t(
                "Прерванная операция. Проверьте папку",
                "Interrupted task. Inspect folder",
              )}{" "}
              <code>{p}</code>
              {canDismiss && (
                <button
                  onClick={() =>
                    window.ark
                      .run({ op: "dismissJob", id, path: p })
                      .catch(fail)
                  }
                >
                  {t("Скрыть запись", "Dismiss")}
                </button>
              )}
            </div>
          ))}
          {!entries.length ? (
            <div className="empty">
              <Boxes />
              <p>
                {group
                  ? t("Здесь пока нет вариантов", "No variants here yet")
                  : "…"}
              </p>
            </div>
          ) : (
            <div className={tree ? "variantGrid tree" : "variantGrid"}>
              {(tree
                ? order(0).filter((v) => entries.includes(v))
                : entries
              ).map((v) => {
                const parent = all.find((i) => i.id === v.parent);
                const other = active.find((i) => i.id !== v.id);
                return (
                  <article
                    key={v.id}
                    className="variantCard"
                    style={
                      {
                        "--tint": v.color,
                        marginLeft: tree ? Math.min(depth(v), 6) * 28 : 0,
                      } as React.CSSProperties
                    }
                    onContextMenu={(e) => popup(e, v)}
                  >
                    {tree && !!parent && <CornerDownRight className="limb" />}
                    <button
                      className="cover"
                      disabled={!!v.archived || !!v.error}
                      onClick={() => open(v.id)}
                    >
                      {v.cover ? (
                        <Thumbnail frame={v.cover} />
                      ) : (
                        <>
                          <Boxes />
                          <span>
                            {t("Нет снимка интерфейса", "No visual capture")}
                          </span>
                        </>
                      )}
                    </button>
                    <div className="variantBody">
                      <div className="vbar">
                        <i />
                        <strong title={v.name}>{v.name}</strong>
                        {!v.parent ? (
                          <span className="badge">{t("Основной", "Main")}</span>
                        ) : (
                          !!v.worktree && (
                            <span className="badge">Worktree</span>
                          )
                        )}
                        <div className="spacer" />
                        <button
                          className="variantMenu"
                          onClick={(e) => popup(e, v)}
                          title={t("Действия", "Actions")}
                        >
                          <Ellipsis />
                        </button>
                      </div>
                      {parent && (
                        <div className="ancestry" title={v.origin}>
                          <GitBranch />
                          {parent.name} · {v.origin.slice(0, 10)} ·{" "}
                          {date(v.created)}
                        </div>
                      )}
                      {v.description && (
                        <p title={v.description}>{v.description}</p>
                      )}
                      <code title={v.path}>
                        {v.path.replace(
                          /^.*[\\/]([^\\/]+[\\/][^\\/]+)$/,
                          "…/$1",
                        )}
                      </code>
                      <div className="vbar variantStats">
                        <Layers3 />
                        {v.count}
                        <span
                          title={t(
                            "Размер отслеживаемых файлов",
                            "Tracked file size",
                          )}
                        >
                          {v.error ? "—" : size(v.bytes)}
                        </span>
                        <div className="spacer" />
                        <FileClock />
                        {v.latest ? date(v.latest) : "—"}
                      </div>
                      {v.error ? (
                        <p className="minus">{problem(v.error, t)}</p>
                      ) : (
                        !v.removed && (
                          <div className={v.dirty ? "pending" : "ok"}>
                            {v.dirty
                              ? t("Изменено файлов", "Changed files") +
                                " · " +
                                v.dirty
                              : t(
                                  "Нет правок после точки",
                                  "No edits since snapshot",
                                )}
                          </div>
                        )
                      )}
                      <div className="vbar cardControls">
                        <button
                          onClick={() => launch(v, "folder")}
                          title={t("Открыть папку", "Open folder")}
                        >
                          <FolderOpen />
                        </button>
                        {!v.archived ? (
                          <>
                            <button
                              disabled={!!v.error}
                              onClick={() => open(v.id)}
                            >
                              {t("Открыть", "Open")}
                            </button>
                            <div className="spacer" />
                            <button
                              className="current compareVariant"
                              disabled={!other || !!v.error}
                              onClick={() => other && pair([v.id, other.id])}
                            >
                              <Columns2 />
                              {t("Сравнить", "Compare")}
                            </button>
                          </>
                        ) : v.removed ? (
                          <button
                            onClick={() =>
                              edit({
                                id: v.id,
                                name: v.name,
                                variant: v,
                                remove: true,
                              })
                            }
                          >
                            {t("Вернуть в архив", "Restore to archive")}
                          </button>
                        ) : (
                          <button disabled={busy} onClick={() => archive(v)}>
                            <ArchiveRestore />
                            {t("Из архива", "Unarchive")}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
      {menu && (
        <div
          role="menu"
          className="floating branchMenu"
          style={{ top: menu.y, left: menu.x }}
        >
          {actions(menu.v)}
        </div>
      )}
      {form && (
        <VariantDialog
          form={form}
          t={t}
          close={() => edit(undefined)}
          done={(created) => {
            edit(undefined);
            reload();
            if (created) tab(0);
            if (form.remove) tab(form.variant?.removed ? 1 : 2);
          }}
        />
      )}
    </section>
  );
}
