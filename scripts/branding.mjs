import fs from "node:fs";
import * as pe from "resedit";
import { containsRewindMark } from "../src/rewindMark.ts";

// Rasterize the shared Rewind mark at each shell icon size.
function icon(n) {
  const pixels = Buffer.alloc(40 + 4 * n * n + Math.ceil(n / 32) * 4 * n);
  pixels.writeUInt32LE(40);
  pixels.writeUInt32LE(n, 4);
  pixels.writeUInt32LE(n * 2, 8);
  pixels.writeUInt16LE(1, 12);
  pixels.writeUInt16LE(32, 14);
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++) {
      let alpha = 0;
      for (let j = 0; j < 4; j++)
        for (let k = 0; k < 4; k++) {
          const x = ((col + (k + 0.5) / 4) * 32) / n;
          const y = ((row + (j + 0.5) / 4) * 32) / n;
          if (containsRewindMark(x, y)) alpha++;
        }
      const offset = 40 + 4 * ((n - 1 - row) * n + col);
      pixels.set([249, 102, 148, Math.round((alpha * 255) / 16)], offset);
      if (!alpha)
        pixels[
          40 + 4 * n * n + (n - 1 - row) * Math.ceil(n / 32) * 4 + (col >> 3)
        ] |= 128 >> (col % 8);
    }
  return pe.Data.IconItem.from(pixels);
}
export function brand(file, version) {
  const exe = pe.NtExecutable.from(fs.readFileSync(file));
  const res = pe.NtExecutableResource.from(exe);
  const group = res.entries.find((e) => e.type === 14);
  pe.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    group.id,
    group.lang,
    [16, 24, 32, 48, 64, 128, 256].map(icon),
  );
  for (const info of pe.Resource.VersionInfo.fromEntries(res.entries)) {
    for (const lang of info.getAllLanguagesForStringValues()) {
      info.setStringValues(lang, {
        ProductName: "Rewind",
        FileDescription: "Rewind",
        InternalName: "Rewind",
        OriginalFilename: "Rewind.exe",
        CompanyName: "Radmir Akhtyamov",
      });
    }
    info.setFileVersion(version);
    info.setProductVersion(version);
    info.outputToResourceEntries(res.entries);
  }
  res.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
}
