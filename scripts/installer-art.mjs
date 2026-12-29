import { crc32, deflateSync } from "node:zlib";
import { containsRewindMark } from "../src/rewindMark.ts";

export const dialogWidth = 456;
export const dialogHeight = 235;

export const installerThemes = {
  Dark: {
    body: "#15151b",
    panel: "#19191f",
    raised: "#202028",
    line: "#30303a",
    track: "#484655",
    selected: "#30234a",
    text: "#bbb7ca",
    dim: "#bbb7ca",
    accent: "#ae90ff",
    mark: "#9c72fa",
    success: "#54d9ac",
    successBackground: "#16352f",
  },
  Light: {
    body: "#fcfbff",
    panel: "#f4f2fb",
    raised: "#ffffff",
    line: "#dfdceb",
    track: "#ccc6df",
    selected: "#ece5ff",
    text: "#171522",
    dim: "#59546b",
    accent: "#7134db",
    mark: "#7c3aed",
    success: "#057c5a",
    successBackground: "#dff4e9",
  },
};

function pngChunk(type, bytes) {
  const chunk = Buffer.alloc(12 + bytes.length);
  chunk.writeUInt32BE(bytes.length);
  chunk.write(type, 4, "ascii");
  bytes.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), 8 + bytes.length);
  return chunk;
}

// Keep words and controls in the MSI tables. The background contains only
// surfaces, the product mark, and small decorative step illustrations.
export function installerBackground(theme, stage, legacy = false) {
  const scale = 2;
  const width = dialogWidth * scale;
  const height = dialogHeight * scale;
  const stride = 1 + width * 3;
  const scanlines = Buffer.alloc(height * stride);

  function paint(x, y, w, h, color, contains) {
    const rgb = Buffer.from(color.slice(1), "hex");
    for (let row = y * scale; row < (y + h) * scale; row++) {
      for (let col = x * scale; col < (x + w) * scale; col++) {
        if (contains && !contains(col / scale, row / scale)) continue;
        const offset = row * stride + 1 + col * 3;
        scanlines[offset] = rgb[0];
        scanlines[offset + 1] = rgb[1];
        scanlines[offset + 2] = rgb[2];
      }
    }
  }

  function circle(x, y, radius, color) {
    paint(
      x - radius,
      y - radius,
      radius * 2,
      radius * 2,
      color,
      (px, py) => Math.hypot(px - x, py - y) <= radius,
    );
  }

  function stroke(points, color) {
    for (let index = 1; index < points.length; index++) {
      const [x, y] = points[index - 1];
      const [endX, endY] = points[index];
      const ticks = Math.ceil(2 * Math.hypot(endX - x, endY - y));
      for (let tick = 0; tick <= ticks; tick++) {
        const px = Math.round(x + ((endX - x) * tick) / ticks);
        const py = Math.round(y + ((endY - y) * tick) / ticks);
        circle(px, py, 1, color);
      }
    }
  }

  paint(0, 0, dialogWidth, dialogHeight, theme.body);
  paint(0, 0, dialogWidth, 36, theme.panel);
  paint(0, 36, 106, 156, theme.panel);
  paint(0, 192, dialogWidth, 43, theme.panel);
  paint(0, 36, dialogWidth, 1, theme.line);
  paint(106, 37, 1, 155, theme.line);
  paint(0, 192, dialogWidth, 1, theme.line);

  // Match the app's Windows icon.
  paint(13, 9, 20, 20, theme.mark, (px, py) => {
    if (!legacy)
      return containsRewindMark(((px - 13) * 32) / 20, ((py - 9) * 32) / 20);
    const x = Math.abs(((px - 13) * 33) / 20 - 16.5);
    const y = ((py - 9) * 33) / 20;
    return (
      (y >= 4 &&
        y <= 27 &&
        x <= 2.5 + (13 * (y - 4)) / 23 &&
        x >= (8.5 * (y - 12)) / 15) ||
      (y >= 18 && y <= 27 && x <= (5 * (y - 18)) / 9)
    );
  });

  paint(22, 63, 1, 48, theme.track);
  for (let index = 0; index < 3; index++) {
    const y = 63 + index * 24;
    const current = index === stage;
    const done = index < stage;
    if (current) paint(9, y - 10, 89, 20, theme.selected);
    circle(22, y, 7, current || done ? theme.accent : theme.track);
    circle(22, y, 6, current ? theme.selected : theme.panel);
    if (current) circle(22, y, 2, theme.accent);
    if (done)
      stroke(
        [
          [19, y],
          [21, y + 2],
          [25, y - 2],
        ],
        theme.accent,
      );
  }

  const iconColor = stage === 2 ? theme.success : theme.accent;
  paint(
    126,
    50,
    26,
    26,
    stage === 2 ? theme.successBackground : theme.selected,
  );
  if (stage === 0) {
    stroke(
      [
        [139, 55],
        [146, 59],
        [146, 67],
        [139, 71],
        [132, 67],
        [132, 59],
        [139, 55],
      ],
      iconColor,
    );
    stroke(
      [
        [132, 59],
        [139, 63],
        [146, 59],
      ],
      iconColor,
    );
    stroke(
      [
        [139, 63],
        [139, 71],
      ],
      iconColor,
    );
    paint(125, 139, 313, 37, theme.line);
    paint(126, 140, 311, 35, theme.raised);
  } else if (stage === 1) {
    stroke(
      [
        [139, 55],
        [139, 66],
      ],
      iconColor,
    );
    stroke(
      [
        [135, 62],
        [139, 66],
        [143, 62],
      ],
      iconColor,
    );
    stroke(
      [
        [132, 66],
        [132, 70],
        [146, 70],
        [146, 66],
      ],
      iconColor,
    );
  } else {
    stroke(
      [
        [132, 63],
        [137, 68],
        [146, 58],
      ],
      iconColor,
    );
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanlines)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
