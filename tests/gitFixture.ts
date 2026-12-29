import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
export function fixture() {
  const dir = fs.mkdtempSync(path.resolve(".test-branches-"));
  const root = path.join(dir, "Орбита"),
    vault = path.join(dir, "vault");
  fs.mkdirSync(root);
  const run = (...args: string[]) =>
    execFileSync("git", ["-C", root, "-c", "core.hooksPath=NUL", ...args], {
      windowsHide: true,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: "NUL",
        GIT_CONFIG_NOSYSTEM: "1",
      },
    });
  run("init", "--template=", "--initial-branch=main", "--object-format=sha1");
  const meta = path.join(root, ".git");
  const write = (name: string, text: string) =>
    fs.writeFileSync(path.join(root, name), text);
  const line = (n: number) =>
    "export const title = 'Орбита'\nexport const theme = '" +
    (n === 0 ? "light" : "night") +
    "'\n\nexport const columns = " +
    (n + 1) +
    "\n\nexport function layout() {\n  return columns * 24\n}\n";
  // Fixed loose objects, only inside this disposable repository. No Git commit command.
  const object = (type: string, data: Buffer) => {
    const bytes = Buffer.concat([
      Buffer.from(type + " " + data.length + "\0"),
      data,
    ]);
    const id = createHash("sha1").update(bytes).digest("hex");
    const folder = path.join(meta, "objects", id.slice(0, 2));
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, id.slice(2)), deflateSync(bytes));
    return id;
  };
  function seed() {
    const hashes: string[] = [];
    const messages = [
      "Начальная структура",
      "Тёмная тема",
      "Сетка карточек",
      "Адаптивная навигация",
      "Мобильная версия",
    ];
    for (let n = 0; n < 5; n++) {
      const blob = object("blob", Buffer.from(line(n)));
      const tree = object(
        "tree",
        Buffer.concat([
          Buffer.from("100644 layout.ts\0"),
          Buffer.from(blob, "hex"),
        ]),
      );
      const author =
        "Test Studio <test@example.invalid> " +
        (Math.floor(Date.now() / 1000) - 600 * (5 - n)) +
        " +0500";
      hashes.push(
        object(
          "commit",
          Buffer.from(
            "tree " +
              tree +
              "\n" +
              (n ? "parent " + hashes[n - 1] + "\n" : "") +
              "author " +
              author +
              "\ncommitter " +
              author +
              "\n\n" +
              messages[n] +
              "\n",
          ),
        ),
      );
    }
    for (const [name, n] of [
      ["heads/main", 3],
      ["heads/design", 4],
      ["remotes/origin/main", 2],
    ] as const) {
      const dest = path.join(meta, "refs", name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, hashes[n] + "\n");
    }
    run("config", "remote.origin.url", "git@github.com:example/orbit.git");
    run("read-tree", hashes[3]);
    write("layout.ts", line(3));
    return hashes;
  }
  return { dir, root, vault, meta, write, run, seed, line };
}
