import { useState } from "react";
import { Star, Trash2, Copy, Pencil, Plus } from "lucide-react";
import { scenarios } from "../../ai/scenarios";
import type { Selection } from "../../ai/model";
import type { T } from "../ui";
import { useLocal } from "../ark/layout";
export type Task = Selection & { scenario: number };
export function Library({
  t,
  custom,
  set,
  choose,
}: {
  t: T;
  custom: string[][];
  set: (v: string[][]) => void;
  choose: (n: number) => void;
}) {
  const [fav, star] = useLocal<string[]>("ai.favorites", []);
  const [editor, edit] = useState<number>(),
    [name, title] = useState(""),
    [text, type] = useState("");
  const rows = [...scenarios, ...custom];
  const start = (n: number, v: string, body: string) => {
    edit(n);
    title(v);
    type(body);
  };
  const l = t("ru", "en") === "ru" ? 0 : 1;
  if (editor !== undefined)
    return (
      <div className="aiForm">
        <input
          placeholder={t("Название", "Name")}
          value={name}
          onChange={(e) => title(e.target.value)}
        />
        <textarea
          rows={7}
          placeholder={t("Задание", "Task")}
          value={text}
          onChange={(e) => type(e.target.value)}
        />
        <small>{"{component} · {project} · {file} · {from} · {to}"}</small>
        <button
          disabled={!name.trim() || !text.trim()}
          onClick={() => {
            const next = custom.slice();
            next[editor] = [name, name, text, text];
            set(next);
            edit(undefined);
          }}
        >
          {t("Сохранить", "Save")}
        </button>
        <button onClick={() => edit(undefined)}>{t("Отмена", "Cancel")}</button>
      </div>
    );
  return (
    <div className="aiForm">
      <button onClick={() => start(custom.length, "", "")}>
        <Plus />
        {t("Новый шаблон", "New template")}
      </button>
      {rows
        .map((row, i) => ({ row, i }))
        .sort(
          (a, b) =>
            Number(fav.includes(b.row[0])) - Number(fav.includes(a.row[0])),
        )
        .map(({ row: r, i }) => (
          <div className="aiRow libraryItem" key={i}>
            <button
              title={t("Избранное", "Favorite")}
              onClick={() =>
                star(
                  fav.includes(r[0])
                    ? fav.filter((x) => x !== r[0])
                    : [...fav, r[0]],
                )
              }
            >
              <Star fill={fav.includes(r[0]) ? "currentColor" : "none"} />
            </button>
            <button onClick={() => choose(i)}>
              <b>{r[l]}</b>
              <small>{r[l + 2]}</small>
            </button>
            <button
              title={t("Дублировать", "Duplicate")}
              onClick={() => start(custom.length, r[l] + " +", r[l + 2])}
            >
              <Copy />
            </button>
            {i >= 10 && (
              <>
                <button
                  title={t("Изменить", "Edit")}
                  onClick={() => start(i - 10, r[l], r[l + 2])}
                >
                  <Pencil />
                </button>
                <button
                  title={t("Удалить", "Delete")}
                  onClick={() => set(custom.filter((_, k) => k !== i - 10))}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </div>
        ))}
    </div>
  );
}
export function Drafts({
  id,
  t,
  task,
  load,
}: {
  id: number;
  t: T;
  task: Task;
  load: (x: Task) => void;
}) {
  const [rows, store] = useLocal<{ name: string; task: Task }[]>(
    "ai.drafts." + id,
    [],
  );
  const [name, title] = useState(task.symbol || task.files[0] || "");
  return (
    <div className="aiForm">
      <small>
        {t(
          "Сохраняются выбор версий, параметры и текст инструкций на этом компьютере. Рабочие файлы могут измениться.",
          "Selections and instructions are stored locally. Working files may change.",
        )}
      </small>
      <input
        value={name}
        onChange={(e) => title(e.target.value)}
        placeholder={t("Название", "Name")}
      />
      <button
        className="primary"
        disabled={!name.trim()}
        onClick={() => store([{ name, task }, ...rows])}
      >
        {t("Сохранить черновик", "Save draft")}
      </button>
      {rows.map((d, i) => (
        <div key={i} className="aiRow">
          <button onClick={() => load(d.task)}>{d.name}</button>
          <button
            title={t("Дублировать", "Duplicate")}
            onClick={() => store([...rows, { ...d, name: d.name + " +" }])}
          >
            <Copy />
          </button>
          <button
            title={t("Удалить", "Delete")}
            onClick={() => store(rows.filter((_, k) => k !== i))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </div>
  );
}
