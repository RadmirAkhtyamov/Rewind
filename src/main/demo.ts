import fs from "node:fs";
import path from "node:path";
import { BrowserWindow, nativeImage } from "electron";
import { Engine } from "./engine";

const milestones = [
  "Каркас страницы",
  "Цвета и типографика",
  "Сетка маршрутов",
  "Каталог экспедиций",
  "Фильтры и даты",
  "Новый сезон",
];
function page(i: number) {
  const places = ["Алтай", "Карелия", "Камчатка", "Байкал", "Урал", "Кавказ"];
  const tones = [
    "#6D908B",
    "#DE9675",
    "#6879AC",
    "#9A8379",
    "#A8A97A",
    "#A86B62",
  ];
  return `<!doctype html>
<html lang="ru">
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<title>Атлас / Путешествия</title>
<style>
body { margin: 44px 68px; color: #233434; background: ${i ? "#f6f5ee" : "#fff"}; font: 20px "Segoe UI"; }
header,nav,section { display:flex; align-items:center; gap:30px }
header { justify-content:space-between; padding-bottom:24px; border-bottom:1px solid #ccc }
strong { font-size:30px; letter-spacing:4px }
h1 { font: 72px Georgia; letter-spacing:-3px; margin:40px 0 30px }
main { display:grid; gap:22px; grid-template-columns: repeat(${i < 2 ? 2 : 3},1fr) }
article { position:relative; overflow:hidden; background:#ddd; border-radius:${i > 2 ? 18 : 0}px; height:200px }
article b { position:absolute; bottom:22px; left:22px; font-size:28px; color:white }
section { margin-bottom:30px; font-size:17px }
em { background:#23463E; color:white; padding:10px 24px; border-radius:24px; font-style:normal }
</style>
<header><strong>△ АТЛАС</strong><nav>Маршруты　 Журнал　 О нас</nav></header>
<h1>${i === 5 ? "Откройте север заново" : "Путешествия по России"}</h1>
${i >= 4 ? "<section><em>Все маршруты</em>Пешком　 На воде　 В горах　　 Июнь — сентябрь</section>" : ""}
<main>
${places
  .slice(0, i === 5 ? 6 : i + 1)
  .map(
    (name, k) => `<article>
<svg viewBox="0 0 400 205" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
<rect width="400" height="205" fill="${i ? tones[k] : "#aaa"}"/>
<circle cx="${300 - k * 29}" cy="68" r="37" fill="#ffe2aa"/>
<path fill="#243533" opacity=".38" d="M0 94 L104 ${24 + 12 * k} L222 130 L330 58 L400 117 V205 H0Z"/>
<path fill="#102226" opacity=".64" d="M0 140 Q140 ${88 + k * 15} 226 142 T400 104 V205 H0Z"/>
</svg>
<b>${name}</b>
</article>`,
  )
  .join("\n")}
</main></html>`;
}
// Only bundled static markup is rendered. Never reopen a user-edited file.
export async function seedDemo(profile: string) {
  const vault = path.join(profile, "vault");
  if (fs.existsSync(path.join(vault, "history.sqlite"))) return;
  const engine = new Engine(vault);
  const view = new BrowserWindow({
    show: false,
    width: 1366,
    height: 768,
    useContentSize: true,
    webPreferences: {
      offscreen: true,
      partition: "ark-tutorial",
      sandbox: true,
      nodeIntegration: false,
      javascript: false,
      backgroundThrottling: false,
    },
  });
  try {
    const dir = path.join(
      fs.mkdtempSync(path.join(profile, "sample-")),
      "Атлас · Demo",
    );
    fs.mkdirSync(dir);
    // Extract the artwork and reusable styles into real project files for exploration.
    const final = page(5);
    const images = [
      "altay",
      "karelia",
      "kamchatka",
      "baikal",
      "ural",
      "kavkaz",
    ];
    fs.mkdirSync(path.join(dir, "assets", "images"), { recursive: true });
    fs.mkdirSync(path.join(dir, "src", "styles"), { recursive: true });
    const write = (name: string, text: string) =>
      fs.writeFileSync(path.join(dir, name), text, { flag: "wx" });
    Array.from(final.matchAll(/<svg[\s\S]*?<\/svg>/g)).forEach(([svg], i) =>
      write(
        "assets/images/" + images[i] + ".svg",
        svg.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '),
      ),
    );
    write("src/styles/reset.css", "* { box-sizing: border-box }\n");
    write(
      "src/styles/variables.css",
      ":root { --ink: #233434; --paper: #f6f5ee }\n",
    );
    write(
      "src/styles/main.css",
      '@import "./reset.css";\n@import "./variables.css";\n' +
        final
          .split("<style>")[1]
          .split("</style>")[0]
          .replace("#233434", "var(--ink)")
          .replace("#f6f5ee", "var(--paper)"),
    );
    write(
      "README.md",
      "# Атлас · Demo\n\nШесть этапов создания каталога маршрутов. Исходные иллюстрации в assets/images, стили последней версии в src/styles. Страница автономная.",
    );
    const id = engine.run({ op: "add", path: dir }) as number;
    const web = view.webContents;
    await view.loadURL("about:blank");
    web.debugger.attach("1.3");
    await web.debugger.sendCommand("Emulation.setDeviceMetricsOverride", {
      width: 1366,
      height: 768,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const [i, label] of milestones.entries()) {
      const html = page(i);
      const file = path.join(dir, "index.html");
      if (
        i &&
        (fs.realpathSync.native(dir) !== dir ||
          fs.lstatSync(file).isSymbolicLink() ||
          fs.readFileSync(file, "utf8") !== page(i - 1))
      )
        throw Error("CHANGED");
      const next = path.join(dir, "next.html");
      fs.writeFileSync(next, html, { flag: "wx" });
      fs.renameSync(next, file);
      engine.capture(id, label);
      const shot = Number(
        engine.db
          .prepare("SELECT max(id) id FROM shots WHERE project=?")
          .get(id)?.id,
      );
      await view.loadURL(
        "data:text/html;charset=utf-8," + encodeURIComponent(html),
      );
      const { data } = await web.debugger.sendCommand(
        "Page.captureScreenshot",
        {
          format: "png",
          fromSurface: true,
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: 1366, height: 768, scale: 1 },
        },
      );
      const image = nativeImage.createFromBuffer(Buffer.from(data, "base64"));
      if (image.isEmpty()) throw Error("DEMO");
      const store = engine.media!;
      store.commit({ id, shot, config: store.config(id) }, [
        {
          width: 1366,
          height: 768,
          device: "Laptop",
          route: "/",
          png: image.toPNG(),
          thumb: image.resize({ width: 360 }).toPNG(),
        },
      ]);
    }
  } finally {
    view.destroy();
    engine.db.close();
  }
}
