import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import ignore from "ignore";
import { parts } from "./export.ts";
import { inside } from "./files.ts";

export type Content = Buffer | null;
export const digest = (data: Content) =>
  data === null ? null : createHash("sha256").update(data).digest("hex");
export function decode(data: Content) {
  if (!data) return "";
  if (data.length > 512 * 1024 || data.includes(0)) throw Error("BINARY");
  try {
    return new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(
      data,
    );
  } catch {
    throw Error("BINARY");
  }
}
function stat(file: string) {
  const s = fs.lstatSync(file, { throwIfNoEntry: false });
  if (s && (s.isSymbolicLink() || fs.realpathSync.native(file) !== file))
    throw Error("PATH");
  return s;
}
export function resolveFile(root: string, name: string, create = false) {
  const steps = parts(name);
  if (!stat(root)?.isDirectory()) throw Error("PATH");
  let dir = root;
  for (const part of steps.slice(0, -1)) {
    dir = path.join(dir, part);
    if (!inside(root, dir)) throw Error("PATH");
    let s = stat(dir);
    if (!s && create) {
      fs.mkdirSync(dir);
      s = stat(dir);
    }
    if (s && !s.isDirectory()) throw Error("PATH");
  }
  const file = path.join(dir, steps.at(-1)!);
  if (!inside(root, file)) throw Error("PATH");
  return file;
}

export function allowed(root: string, name: string, exclude: string) {
  const steps = parts(name);
  const user = ignore().add(exclude);
  const policy: (string | null)[] = [];
  let dir = root;
  for (let n = 0; n < steps.length; n++) {
    const config = path.join(dir, ".gitignore");
    const s = stat(config);
    if (s && (!s.isFile() || s.nlink !== 1 || s.size > 1048576))
      throw Error("PATH");
    const bytes = s
      ? live(root, steps.slice(0, n).concat(".gitignore").join("/"))
      : null;
    if (s && !bytes) throw Error("CONFLICT " + name);
    policy.push(digest(bytes));
    const rules = bytes ? ignore().add(bytes.toString("utf8")) : undefined;
    for (let j = n; j < steps.length; j++) {
      const suffix = j === steps.length - 1 ? "" : "/";
      if (
        user.ignores(steps.slice(0, j + 1).join("/") + suffix) ||
        rules?.ignores(steps.slice(n, j + 1).join("/") + suffix)
      )
        throw Error("EXCLUDED " + name);
    }
    dir = path.join(dir, steps[n]);
  }
  return JSON.stringify(policy);
}
export function live(root: string, name: string): Content {
  const file = resolveFile(root, name);
  const s = stat(file);
  if (!s) return null;
  if (!s.isFile() || s.nlink !== 1) throw Error("PATH");
  if (s.size > 32 * 1024 ** 2) throw Error("LIMIT");
  const fd = fs.openSync(file, "r");
  try {
    const opened = fs.fstatSync(fd);
    if (
      opened.ino !== s.ino ||
      opened.dev !== s.dev ||
      opened.size !== s.size ||
      opened.nlink !== 1 ||
      !stat(file)
    )
      throw Error("CONFLICT " + name);
    const bytes = fs.readFileSync(fd);
    const after = stat(file);
    if (
      !after ||
      after.ino !== s.ino ||
      after.ctimeMs !== s.ctimeMs ||
      bytes.length !== s.size
    )
      throw Error("CONFLICT " + name);
    return bytes;
  } finally {
    fs.closeSync(fd);
  }
}

// A crash can leave both names of an exclusively published file on NTFS.
export function finishPublication(root: string, name: string, scratch: string) {
  if (!/^[a-f0-9-]{36}$/.test(scratch)) throw Error("INTEGRITY");
  const file = resolveFile(root, name);
  const target = stat(file);
  if (!target?.isFile() || target.nlink !== 2) return;
  const temp = path.join(path.dirname(file), ".ark-" + scratch + ".tmp");
  const staged = stat(temp);
  if (
    staged?.isFile() &&
    staged.nlink === 2 &&
    staged.ino === target.ino &&
    staged.dev === target.dev
  )
    fs.unlinkSync(temp);
}
export function writeChecked(
  root: string,
  name: string,
  expected: string | null,
  data: Content,
  check: () => void,
  scratch = randomUUID() as string,
) {
  check();
  if (digest(live(root, name)) !== expected) throw Error("CONFLICT " + name);
  const file = resolveFile(root, name, true);
  const temp = path.join(path.dirname(file), ".ark-" + scratch + ".tmp");
  const validate = () => {
    check();
    if (digest(live(root, name)) !== expected) throw Error("CONFLICT " + name);
  };
  validate();
  if (data === null) {
    // Only undo can remove a file previously created by ARK. Preserve a raced edit.
    if (expected === null) return;
    fs.renameSync(file, temp);
    if (digest(fs.readFileSync(temp)) !== expected) {
      if (!fs.existsSync(file)) fs.linkSync(temp, file);
      throw Error("CONFLICT " + temp);
    }
    fs.unlinkSync(temp);
    return;
  }
  const mode = stat(file)?.mode ?? 0o600;
  const fd = fs.openSync(temp, "wx", mode);
  try {
    try {
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (!stat(temp)?.isFile() || digest(fs.readFileSync(temp)) !== digest(data))
      throw Error("INTEGRITY");
    validate();
    if (expected === null) fs.linkSync(temp, file);
    else fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}
