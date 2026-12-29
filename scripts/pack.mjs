import { brand } from "./branding.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { makeInstaller } from "./installer.mjs";
import pkg from "../package.json" with { type: "json" };

if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Packaging requires Windows x64");
const args = process.argv.slice(2);
const baseline = args[0] === "--baseline-0.8";
const installerCandidate = args[0] === "--installer-candidate";
if (args.length !== (baseline || installerCandidate ? 1 : 0))
  throw Error("PACK_ARGUMENTS");
const version = baseline ? "0.8.0" : pkg.version;
const legacy = baseline || installerCandidate;
const productName = legacy ? "ARK-Rewind" : pkg.build.productName;
const relativeExe = path.join("win-unpacked", productName + ".exe");
const relativeAsar = path.join("win-unpacked", "resources", "app.asar");
async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function copyAcceptedPayload(destination) {
  const source = path.resolve("release/1.0.0-yrEM44");
  const manifestPath = path.join(source, "artifacts.json");
  if (
    (await sha256(manifestPath)) !==
    "0a9554f0f81aec80ae983c7498c2af4ab28c49743e7e5e9c30e94077044c5ffa"
  )
    throw Error("Accepted 1.0 manifest does not match STATUS-1.0");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.version !== version) throw Error("Candidate version mismatch");
  const origin = path.join(source, "win-unpacked");
  if (fs.lstatSync(origin).isSymbolicLink())
    throw Error("Unexpected accepted payload path");
  const expected = new Map(
    manifest.files
      .filter(({ path }) => path.startsWith("win-unpacked/"))
      .map((file) => [file.path, file]),
  );
  for (const entry of fs.readdirSync(origin, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isDirectory()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const key = path.relative(source, file).split(path.sep).join("/");
    const record = expected.get(key);
    if (
      !entry.isFile() ||
      !record ||
      fs.statSync(file).size !== record.bytes ||
      (await sha256(file)) !== record.sha256
    )
      throw Error(`Accepted payload mismatch: ${key}`);
    expected.delete(key);
  }
  if (expected.size) throw Error("Accepted payload is incomplete");
  fs.cpSync(origin, destination, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
}

// electron-builder empties its destination. Always allocate a fresh directory.
fs.mkdirSync("release", { recursive: true });
const output = fs.mkdtempSync(
  `release/${version}-${baseline ? "install-fixture-" : installerCandidate ? "installer-ui-" : ""}`,
);
const exe = path.join(output, relativeExe);
const app = path.resolve(output, "win-unpacked");
if (baseline) {
  const source = "release/0.8.0-aLsx72";
  if (
    (await sha256(path.join(source, relativeExe))) !==
      "94204f8debeeac45f5dd324c9f7a8105cd5a82cc38a641f26574b8373ec5bf1f" ||
    (await sha256(path.join(source, relativeAsar))) !==
      "d2b384b91194d7f837b256ffba3d69cdbac005a896f5a9a2e0f7264fe9313f36"
  )
    throw Error("Accepted 0.8 payload does not match STATUS-0.8");
  fs.cpSync(path.join(source, "win-unpacked"), app, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
} else if (installerCandidate) {
  await copyAcceptedPayload(app);
} else {
  execFileSync(
    process.execPath,
    [
      "node_modules/electron-builder/cli.js",
      "--win",
      "dir",
      "--x64",
      "--publish",
      "never",
      "--config.electronDist=node_modules/electron/dist",
      "--config.directories.output=" + output,
    ],
    { stdio: "inherit" },
  );
  brand(exe, version);
}
const msi = await makeInstaller(
  app,
  path.resolve(output),
  version,
  productName,
);
const files = [];
for (const name of [
  path.basename(msi),
  ...fs
    .readdirSync(app, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(
        path.resolve(output),
        path.join(entry.parentPath, entry.name),
      ),
    )
    .sort(),
]) {
  const file = path.join(output, name);
  files.push({
    path: name.split(path.sep).join("/"),
    bytes: fs.statSync(file).size,
    sha256: await sha256(file),
  });
}
fs.writeFileSync(
  path.join(output, "artifacts.json"),
  JSON.stringify({ version, arch: "x64", files }, null, 2) + "\n",
  { flag: "wx" },
);
if (!baseline && !installerCandidate) {
  const latest = path.join(output, "latest.txt");
  fs.writeFileSync(latest, exe, { flag: "wx" });
  fs.renameSync(latest, "release/latest.txt");
}
console.log(path.resolve(exe));
console.log(msi);
