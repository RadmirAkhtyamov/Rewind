import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type { Repository, Status } from "../workspace.ts";

function locate() {
  const name = process.platform === "win32" ? "git.exe" : "git";
  for (const dir of [
    ...(process.env.PATH ?? process.env.Path ?? "").split(path.delimiter),
    path.join(process.env.ProgramFiles || "", "Git", "cmd"),
    path.join(process.env.LOCALAPPDATA || "", "Programs", "Git", "cmd"),
  ]) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, name);
    if (fs.existsSync(file)) return file;
  }
}
const exe = locate();
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)),
);
Object.assign(env, {
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_NO_LAZY_FETCH: "1",
  GIT_NO_REPLACE_OBJECTS: "1",
  GIT_ALLOW_PROTOCOL: "",
  LC_ALL: "C",
});
let version: string | undefined;
export function git(
  root: string,
  args: string[],
  input?: string,
  extra: NodeJS.ProcessEnv = {},
  optional = false,
) {
  if (!exe) throw Error("NO_GIT");
  const result = spawnSync(
    exe,
    [
      "--no-pager",
      "-c",
      "core.hooksPath=" + (process.platform === "win32" ? "NUL" : "/dev/null"),
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.longpaths=true",
      "-c",
      "log.showSignature=false",
      "-c",
      "gc.auto=0",
      "-c",
      "maintenance.auto=false",
      "-c",
      "submodule.recurse=false",
      "-C",
      root,
      ...args,
    ],
    {
      env: { ...env, ...extra },
      windowsHide: true,
      input,
      timeout: 15000,
      maxBuffer: 64 * 1024 ** 2,
    },
  );
  if (result.error || result.status !== 0) {
    if (optional && !result.error && result.status === 1)
      return Buffer.alloc(0);
    throw Error("GIT " + args[0]);
  }
  return result.stdout;
}
export function oid(s: string) {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s)) throw Error("GIT_REF");
  return s;
}
const read = (root: string, ...args: string[]) =>
  git(root, args).toString().trimEnd();
export function marker(root: string) {
  const s = fs.lstatSync(path.join(root, ".git"), { throwIfNoEntry: false });
  if (!s || s.isSymbolicLink()) return false;
  if (s.isDirectory()) return true;
  if (!s.isFile() || s.size > 4096 || s.nlink !== 1) return false;
  const pointer = path.join(root, ".git");
  const target = fs
    .readFileSync(pointer, "utf8")
    .trim()
    .match(/^gitdir: (.+)$/)?.[1];
  if (!target) return false;
  const admin = fs.realpathSync.native(path.resolve(root, target));
  const backlink = path.join(admin, "gitdir");
  const st = fs.lstatSync(backlink, { throwIfNoEntry: false });
  return (
    !!st &&
    st.isFile() &&
    st.size < 4096 &&
    fs.realpathSync.native(
      path.resolve(admin, fs.readFileSync(backlink, "utf8").trim()),
    ) === pointer
  );
}
export function head(root: string) {
  if (!marker(root) || !exe) return;
  const branch = git(
    root,
    ["symbolic-ref", "-q", "--short", "HEAD"],
    undefined,
    {},
    true,
  )
    .toString()
    .trim();
  const hash = git(
    root,
    ["rev-parse", "--verify", "-q", "HEAD"],
    undefined,
    {},
    true,
  )
    .toString()
    .trim();
  return { branch: branch || "HEAD", head: hash ? oid(hash) : "" };
}
export function github(root: string) {
  if (!marker(root)) return;
  const urls = git(
    root,
    ["config", "--local", "--get-regexp", "^remote\\..*\\.url$"],
    undefined,
    {},
    true,
  ).toString();
  for (const line of urls.split(/\r?\n/)) {
    const m = line.match(
      /^remote\..+\.url (?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i,
    );
    if (m && !/^\.+$/.test(m[2]))
      return "https://github.com/" + m[1] + "/" + m[2];
  }
}
// Run status with an isolated config. Imported clean/process filters and fsmonitor
// must never run when Git examines working files. The real index remains read only.
function status(root: string, vault: string, hash: string) {
  const absolute = (name: string) =>
    read(root, "rev-parse", "--path-format=absolute", "--git-path", name);
  const index = absolute("index"),
    objects = absolute("objects");
  const tmp = fs.mkdtempSync(path.join(vault, "git-status-"));
  try {
    fs.mkdirSync(path.join(tmp, "refs"));
    fs.writeFileSync(
      path.join(tmp, "HEAD"),
      (hash || "ref: refs/heads/unborn") + "\n",
    );
    if (hash.length === 64)
      fs.writeFileSync(
        path.join(tmp, "config"),
        "[core]\nrepositoryFormatVersion = 1\n[extensions]\nobjectFormat = sha256\n",
      );
    const lines = git(
      root,
      [
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--untracked-files=all",
        "--ignore-submodules=all",
      ],
      undefined,
      {
        GIT_DIR: tmp,
        GIT_WORK_TREE: root,
        GIT_INDEX_FILE: index,
        GIT_OBJECT_DIRECTORY: objects,
      },
    )
      .toString()
      .split("\0")
      .filter(Boolean);
    return lines.map((s): Status => ({
      path: s.slice(3),
      index: s[0],
      work: s[1],
      conflict: ["DD", "AU", "UD", "UA", "DU", "AA", "UU"].includes(
        s.slice(0, 2),
      ),
    }));
  } finally {
    for (const name of ["config", "HEAD"])
      if (fs.existsSync(path.join(tmp, name)))
        fs.unlinkSync(path.join(tmp, name));
    fs.rmdirSync(path.join(tmp, "refs"));
    fs.rmdirSync(tmp);
  }
}
export function repository(
  root: string,
  vault: string,
  limit = 250,
): Repository {
  const info: Repository = {
    version: "",
    state: "missing",
    branch: "",
    head: "",
    branches: [],
    files: [],
    commits: [],
    more: false,
  };
  if (!exe) return info;
  try {
    version ??= read(vault, "--version").replace("git version ", "");
    info.version = version;
    const point = head(root);
    if (!point) return { ...info, state: "plain" };
    Object.assign(info, point);
    info.github = github(root);
    const lines = read(
      root,
      "for-each-ref",
      "--format=%(refname)%00%(objectname)",
      "refs/heads",
      "refs/remotes",
    );
    info.branches = lines
      .split("\n")
      .filter(Boolean)
      .map((s) => {
        const [ref, hash] = s.split("\0");
        return {
          name: ref.replace(/^refs\/(heads|remotes)\//, ""),
          remote: ref.startsWith("refs/remotes/"),
          hash,
        };
      });
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50000)
      throw Error("LIMIT");
    if (point.head || info.branches.length) {
      const fields = git(root, [
        "log",
        "--date-order",
        "--no-show-signature",
        "--no-notes",
        "--format=%H%x00%P%x00%an%x00%at%x00%B",
        "-z",
        "-n",
        String(limit + 1),
        "--branches",
        "--remotes",
        ...(point.head ? [point.head] : []),
        "--",
      ])
        .toString()
        .split("\0");
      for (let i = 0; i + 4 < fields.length; i += 5) {
        if (info.commits.length === limit) {
          info.more = true;
          break;
        }
        info.commits.push({
          hash: oid(fields[i]),
          parents: fields[i + 1].split(" ").filter(Boolean),
          author: fields[i + 2],
          time: Number(fields[i + 3]) * 1000,
          message: fields[i + 4].trimEnd(),
        });
      }
    }
    const known = new Set(info.commits.map((c) => c.hash));
    const extra = [...new Set(info.branches.map((b) => oid(b.hash)))].filter(
      (hash) => !known.has(hash),
    );
    for (let i = 0; i < extra.length; i += 100) {
      const fields = git(root, [
        "log",
        "--no-walk",
        "--no-show-signature",
        "--no-notes",
        "--format=%H%x00%P%x00%an%x00%at%x00%B",
        "-z",
        ...extra.slice(i, i + 100),
        "--",
      ])
        .toString()
        .split("\0");
      for (let j = 0; j + 4 < fields.length; j += 5)
        info.commits.push({
          hash: oid(fields[j]),
          parents: fields[j + 1].split(" ").filter(Boolean),
          author: fields[j + 2],
          time: Number(fields[j + 3]) * 1000,
          message: fields[j + 4].trimEnd(),
        });
    }
    info.files = status(root, vault, info.head);
    info.state = "repo";
  } catch {
    info.state = "error";
  }
  return info;
}
