import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { getBinFromUrl } from "app-builder-lib/out/binDownload.js";
import { writeInstallerUi } from "./installer-ui.mjs";

const toolset = "wix-4.0.0.5512.2";
const toolsetHash =
  "fe677fcd837b18c9b912985d91636bbd8a1e800c3b3a6a841b6f96e89624e839";
const xml = (s) =>
  s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const id = (s) => createHash("sha256").update(s).digest("hex").slice(0, 40);
const guid = (s, product) => {
  const h = id(product + " installer component:" + s);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

function payload(app, product, registryKey) {
  const refs = [];
  function tree(relative, directory) {
    const files = [];
    const folders = [];
    for (const entry of fs.readdirSync(path.join(app, relative), {
      withFileTypes: true,
    })) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        const sub = "d" + id(child);
        folders.push(
          `<Directory Id="${sub}" Name="${xml(entry.name)}">${tree(child, sub)}</Directory>`,
        );
      } else if (entry.isFile()) {
        files.push(child);
      } else throw Error("Unexpected installer payload entry " + child);
    }
    if (!files.length) return folders.join("\n");
    files.sort();
    const identity = JSON.stringify([relative, files]);
    const component = "c" + id(identity);
    refs.push(`<ComponentRef Id="${component}"/>`);
    return `<Component Id="${component}" Guid="${guid(identity, product)}">
      ${files.map((file) => `<File Id="f${id(file)}" Source="${xml(path.join(app, file))}"/>`).join("\n")}
      <RemoveFolder Id="r${id(relative)}" Directory="${directory}" On="uninstall"/>
      <RegistryValue Root="HKCU" Key="${xml(registryKey)}" Name="${component}" Type="integer" Value="1" KeyPath="yes"/>
    </Component>${folders.join("\n")}`;
  }
  const directories = tree("", "ArkAppDir");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">
  <Fragment><DirectoryRef Id="ArkAppDir">${directories}</DirectoryRef></Fragment>
  <Fragment><ComponentGroup Id="ApplicationFiles">${refs.join("\n")}</ComponentGroup></Fragment>
</Wix>`;
}

export async function makeInstaller(app, output, version, product) {
  const legacy = product === "ARK-Rewind";
  const registryKey = legacy
    ? "Software\\ARK\\ARK-Rewind\\Installer"
    : "Software\\Rewind\\Installer";
  const shortcutGuid = legacy
    ? "57026B3A-C6E9-466B-ACF2-E572549742EF"
    : guid("Start menu shortcut", product);
  const vendor = await getBinFromUrl(toolset, toolset + ".7z", toolsetHash);
  const work = fs.mkdtempSync(path.join(output, "wix-"));
  const msi = path.join(output, `${product}-${version}-x64.msi`);
  const manifest = path.join(import.meta.dirname, "installer.wxs");
  fs.writeFileSync(
    path.join(work, "payload.wxs"),
    payload(app, product, registryKey),
  );
  writeInstallerUi(work, "f" + id(product + ".exe"), legacy);
  const wix = (tool, args) =>
    execFileSync(path.join(vendor, tool + ".exe"), args, {
      cwd: work,
      stdio: "inherit",
    });
  wix("candle", [
    "-arch",
    "x64",
    "-ext",
    "WixUtilExtension",
    `-dVersion=${version}`,
    `-dProductName=${product}`,
    `-dAppId=${legacy ? "dev.ark.rewind" : "dev.rewind.app"}`,
    `-dRegistryKey=${registryKey}`,
    `-dShortcutGuid=${shortcutGuid}`,
    manifest,
    "payload.wxs",
    "installer-ui.wxs",
  ]);
  wix("light", [
    "-ext",
    "WixUtilExtension",
    "-ext",
    "WixUIExtension",
    "-loc",
    path.join(import.meta.dirname, "installer.wxl"),
    "-spdb",
    // The package explicitly rejects per-machine installation.
    "-sice:ICE91",
    "-out",
    msi,
    "installer.wixobj",
    "payload.wixobj",
    "installer-ui.wixobj",
  ]);
  return msi;
}
