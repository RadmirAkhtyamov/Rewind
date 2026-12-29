import type { Repository, Ref } from "../../workspace";
import type { Shot } from "../../shared";
import type { Frame } from "../../visual";
import type { T } from "../ui";
export type Event = {
  key: string;
  ref: Ref;
  previous: Ref;
  time: number;
  title: string;
  subtitle: string;
  branch: string;
  frame?: Frame;
};
export function label(ref: Ref, t: T) {
  return ref.kind === "commit"
    ? ref.hash.slice(0, 8)
    : ref.kind === "shot"
      ? "#" + ref.shot
      : ref.kind === "disk"
        ? t("На диске", "Disk")
        : t("Пусто", "Empty");
}
export function combine(
  id: number,
  repo: Repository,
  shots: Shot[],
  frames: Frame[],
  t: T,
) {
  const events: Event[] = [];
  const empty: Ref = { kind: "empty", id };
  const commit = (hash: string): Ref =>
    hash ? { kind: "commit", hash, id } : empty;
  const shot = (s?: Shot): Ref =>
    s ? { kind: "shot", id, shot: s.id } : empty;
  const images = new Map<number, Frame>();
  for (const f of frames) if (!images.has(f.shot)) images.set(f.shot, f);
  for (const c of repo.commits) {
    const branch = repo.branches
      .filter((b) => b.hash === c.hash)
      .map((b) => b.name)
      .join(" · ");
    events.push({
      key: c.hash,
      ref: commit(c.hash),
      previous: commit(c.parents[0]),
      time: c.time,
      title: c.message || c.hash.slice(0, 8),
      subtitle: c.author,
      branch,
    });
  }
  for (const [i, s] of shots.entries())
    events.push({
      key: "#" + s.id,
      ref: shot(s),
      previous: shot(shots[i + 1]),
      time: s.time,
      title: s.label || t("Автосохранение", "Autosave"),
      subtitle: s.gitHead?.slice(0, 8) || "",
      branch: s.gitBranch || "",
      frame: images.get(s.id),
    });
  events.sort((a, b) => a.time - b.time);
  events.push({
    key: "disk",
    ref: { kind: "disk", id },
    previous: repo.state === "repo" ? commit(repo.head) : shot(shots[0]),
    time: 0,
    title: t("Рабочая папка", "Working directory"),
    subtitle: repo.head.slice(0, 8),
    branch: repo.branch,
  });
  return events;
}
