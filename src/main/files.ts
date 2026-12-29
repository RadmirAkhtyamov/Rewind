import fs from "node:fs";
import path from "node:path";
import ignore from "ignore";

export const blocked =
  /^(?:\.test-.*|node_modules|\.git|\.hg|\.svn|target|dist|build|out|coverage|\.next|\.venv|venv|__pycache__|\.cache|\.turbo|\.vite|\.idea|\.aws|\.ssh|\.gnupg|\.azure|\.kube|\.docker|\.ark-rewind|\.env.*|\.npmrc|\.netrc|\.pypirc|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519).*|.*(?:secret|credential|password|token|private[-_]?key|service[-_]?account).*|.*\.(?:pem|key|pfx|p12|jks|kdbx|tmp|swp|log|sqlite.*|db|bak)|~.*|.*~)$/i;
export function inside(parent: string, child: string) {
  const rel = path.relative(parent, child);
  return (
    rel === "" ||
    (!path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep))
  );
}
export function rootOf(input: string, store: string) {
  if (!path.isAbsolute(input)) throw Error("PATH");
  const root = fs.realpathSync.native(input);
  if (
    !fs.statSync(root).isDirectory() ||
    !path.basename(root) ||
    inside(store, root) ||
    inside(root, store) ||
    blocked.test(path.basename(root))
  )
    throw Error("PATH");
  return root;
}
export function identity(root: string) {
  const st = fs.lstatSync(root, { bigint: true });
  if (!st.isDirectory() || st.isSymbolicLink()) throw Error("PATH");
  return [st.dev, st.ino, st.birthtimeNs].join(":");
}
export function detect(root: string) {
  const names = fs.readdirSync(root);
  const tags: string[] = [];
  const markers = {
    "tsconfig.json": "TypeScript",
    "Cargo.toml": "Rust",
    "go.mod": "Go",
    "pyproject.toml": "Python",
    "requirements.txt": "Python",
    "pom.xml": "Java",
    "package.json": "Node.js",
    ".git": "Git",
  };
  for (const [file, tag] of Object.entries(markers))
    if (names.includes(file)) tags.push(tag);
  const file = path.join(root, "package.json");
  try {
    const stat = fs.lstatSync(file);
    if (
      stat.isFile() &&
      stat.size < 1048576 &&
      fs.realpathSync.native(file) === file
    ) {
      const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const key of ["react", "vue", "next", "vite", "electron", "svelte"])
        if (pkg.dependencies?.[key] || pkg.devDependencies?.[key])
          tags.unshift(key[0].toUpperCase() + key.slice(1));
    }
  } catch {
    /* Optional metadata */
  }
  return [...new Set(tags)].join(" · ");
}
export function scan(
  root: string,
  extra: string,
  save: (name: string, data: Buffer) => void,
  dirty?: Set<string>,
  indexed?: (name: string, stat: fs.Stats) => boolean,
) {
  const user = ignore().add(extra);
  let total = 0;
  function walk(
    dir: string,
    rules: { base: string; filter: ReturnType<typeof ignore> }[],
  ) {
    if (fs.realpathSync.native(dir) !== dir) throw Error("PATH");
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    if (entries.some((e) => e.name === ".gitignore" && e.isFile())) {
      const file = path.join(dir, ".gitignore");
      if (
        fs.realpathSync.native(file) !== file ||
        fs.statSync(file).size > 1048576
      )
        throw Error("PATH");
      rules = [
        ...rules,
        { base: dir, filter: ignore().add(fs.readFileSync(file, "utf8")) },
      ];
    }
    for (const e of entries) {
      if (
        blocked.test(e.name) ||
        e.isSymbolicLink() ||
        (!e.isDirectory() && !e.isFile())
      )
        continue;
      const file = path.join(dir, e.name);
      const relative = (base: string) =>
        path.relative(base, file).split(path.sep).join("/") +
        (e.isDirectory() ? "/" : "");
      if (dirty) {
        const name = relative(root).replace(/\/$/, "");
        if (
          !Array.from(dirty).some(
            (f) =>
              name === f ||
              name.startsWith(f + "/") ||
              (e.isDirectory() && f.startsWith(name + "/")),
          )
        )
          continue;
      }
      if (
        user.ignores(relative(root)) ||
        rules.some((r) => r.filter.ignores(relative(r.base)))
      )
        continue;
      const stat = fs.lstatSync(file);
      if (
        stat.isSymbolicLink() ||
        fs.realpathSync.native(file) !== file ||
        !inside(root, file)
      )
        throw Error("PATH");
      if (stat.isDirectory()) {
        walk(file, rules);
        continue;
      }
      if (!stat.isFile() || stat.nlink > 1) continue;
      if (stat.size > 32 * 1024 ** 2 || (total += stat.size) > 1024 ** 3)
        throw Error("LIMIT");
      if (indexed?.(relative(root), stat)) continue;
      const fd = fs.openSync(file, "r");
      let data: Buffer;
      try {
        const opened = fs.fstatSync(fd);
        if (
          !opened.isFile() ||
          opened.ino !== stat.ino ||
          opened.dev !== stat.dev ||
          opened.nlink !== 1 ||
          opened.size !== stat.size ||
          fs.realpathSync.native(file) !== file
        )
          throw Error("BUSY");
        data = Buffer.alloc(stat.size);
        let offset = 0;
        while (offset < data.length) {
          const n = fs.readSync(fd, data, offset, data.length - offset, null);
          if (!n) throw Error("BUSY");
          offset += n;
        }
      } finally {
        fs.closeSync(fd);
      }
      const after = fs.lstatSync(file);
      if (
        after.isSymbolicLink() ||
        after.size !== stat.size ||
        after.ctimeMs !== stat.ctimeMs ||
        after.ino !== stat.ino ||
        after.mtimeMs !== stat.mtimeMs ||
        data.length !== stat.size
      )
        throw Error("BUSY");
      save(relative(root), data);
    }
  }
  walk(root, []);
}
