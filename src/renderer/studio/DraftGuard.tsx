import { useState } from "react";
import type { T } from "../ui";
import { names, persist } from "./model";

// IDs are unique inside the profile, even when a film mixes projects.
export function useDraftGuard(t: T) {
  const [affected, show] = useState<string[]>([]);
  const [accepted, confirm] = useState(false);
  async function check(ids: number[], field: "shot" | "id") {
    confirm(false);
    const selected = new Set(ids);
    const list: string[] = [];
    for (const key of await names()) {
      if (key.startsWith("★ ")) continue;
      const film = await persist(key);
      if (film?.clips.some((c) => selected.has(c[field]))) {
        list.push(
          key.startsWith("auto:")
            ? t("Авточерновик проекта №", "Project autosave #") + key.slice(5)
            : key,
        );
      }
    }
    show(list);
  }
  const warning = affected.length > 0 && (
    <div className="draftWarning">
      <p>
        {t(
          "После очистки часть кадров может стать недоступна в Studio. Затронутые черновики",
          "Some frames may become unavailable in Studio. Affected drafts",
        )}
      </p>
      <ul>
        {affected.map((title, i) => (
          <li key={i}>{title}</li>
        ))}
      </ul>
      <label>
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => confirm(e.target.checked)}
        />
        {t(
          "Разрешаю удалить используемые кадры",
          "Allow removal of frames in use",
        )}
      </label>
    </div>
  );
  return { warning, check, blocked: affected.length > 0 && !accepted };
}
