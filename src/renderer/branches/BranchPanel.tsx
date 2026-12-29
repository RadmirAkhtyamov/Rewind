import { FolderGit2, GitBranch } from "lucide-react";
import type { Repository } from "../../workspace";
import type { T } from "../ui";
type Props = {
  repo: Repository;
  selected: string;
  t: T;
  jump: (key: string, path?: string) => void;
};
export function BranchPanel({ repo, selected: key, t, jump }: Props) {
  const statuses = repo.files;
  const groups = [
    {
      name: t("Конфликты", "Conflicts"),
      items: statuses.filter((f) => f.conflict),
    },
    {
      name: t("В индексе", "Staged"),
      items: statuses.filter((f) => !f.conflict && !" ?".includes(f.index)),
    },
    {
      name: t("Вне индекса", "Unstaged"),
      items: statuses.filter((f) => !f.conflict && !" ?".includes(f.work)),
    },
    {
      name: t("Новые файлы", "Untracked"),
      items: statuses.filter((f) => f.index === "?"),
    },
  ];
  return (
    <nav className="branchSide">
      <button
        className={key === "disk" ? "current" : ""}
        onClick={() => jump("disk")}
      >
        <FolderGit2 />
        {t("Рабочая папка", "Working tree")}
        <em>{statuses.length}</em>
      </button>
      {groups.map((g) =>
        g.items.length ? (
          <div key={g.name}>
            <h4>
              {g.name} · {g.items.length}
            </h4>
            {g.items.map((f) => (
              <button
                key={f.path}
                onClick={() => jump("disk", f.path)}
                title={f.path}
              >
                <code className={f.conflict ? "minus" : "ok"}>
                  {f.index + f.work}
                </code>
                <span>{f.path}</span>
              </button>
            ))}
          </div>
        ) : null,
      )}
      {[false, true].map((remote) => (
        <div key={String(remote)}>
          <h4>
            {remote
              ? t("Удалённые ветки", "Remote branches")
              : t("Локальные ветки", "Local branches")}
          </h4>
          {repo.branches
            .filter((r) => r.remote === remote)
            .map((r) => (
              <button
                key={r.name}
                title={r.name + " · " + r.hash}
                onClick={() => {
                  jump(r.hash);
                }}
              >
                <GitBranch />
                <span>{r.name}</span>
                {r.name === repo.branch && !remote && (
                  <em className="ok">HEAD</em>
                )}
              </button>
            ))}
          {!repo.branches.some((r) => r.remote === remote) && <p>—</p>}
        </div>
      ))}
    </nav>
  );
}
