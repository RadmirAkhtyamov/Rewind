import { useState } from "react";
import type { T } from "../ui";
import { modes, transitions, type Style } from "./model";
export function Inspector({
  s,
  update,
  t,
  fail,
}: {
  s: Style;
  update: (p: Partial<Style>) => void;
  t: T;
  fail: (e: unknown) => void;
}) {
  const [tab, set] = useState(0),
    [index, pick] = useState(0),
    l = s.layers[index];
  const layer = (p: Partial<typeof l>) =>
    update({
      layers: s.layers.map((item, i) =>
        i === index ? { ...item, ...p } : item,
      ),
    });
  function slider(
    name: string,
    v: number,
    change: (n: number) => void,
    max = 100,
    min = 0,
    step = 1,
  ) {
    return (
      <label>
        {name}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={v}
          onChange={(e) => change(+e.target.value)}
        />
        <code>{v}</code>
      </label>
    );
  }
  function choose(
    name: string,
    options: string[],
    v: number,
    fn: (v: number) => void,
  ) {
    return (
      <label>
        {name}
        <select value={v} onChange={(e) => fn(+e.target.value)}>
          {options.map((o, i) => (
            <option key={o} value={i}>
              {o}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function upload(key: "logo" | "image") {
    return (
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            if (f.size > 8000000 || !/^image\/(png|jpeg|webp)$/.test(f.type))
              throw Error("PNG/JPEG/WebP ≤ 8 MB");
            const img = await createImageBitmap(f);
            const pixels = img.width * img.height;
            img.close();
            if (pixels > 16000000) throw Error("16 MP");
            const r = new FileReader();
            r.onload = () => update({ [key]: String(r.result) });
            r.readAsDataURL(f);
          } catch (err) {
            fail(err);
          }
        }}
      />
    );
  }
  const labels = t(
    "Проект|Дата|День|Версия (# точки)|Ветка|Изменения|Файлы|Строки|Текст|Логотип|Rewind|Прогресс",
    "Project|Date|Day|Version (#)|Branch|Changes|Files|Lines|Text|Logo|Rewind|Progress",
  ).split("|");
  return (
    <div className="inspect6">
      <div className="row6">
        {[t("Стиль", "Style"), t("Слои", "Layers"), t("Вывод", "Output")].map(
          (n, i) => (
            <button
              key={i}
              className={tab === i ? "current" : ""}
              onClick={() => set(i)}
            >
              {n}
            </button>
          ),
        )}
      </div>
      {!tab ? (
        <>
          {choose(t("Режим", "Mode"), modes, s.mode, (mode) =>
            update({ mode }),
          )}
          {s.mode ? (
            <>
              <small>
                {t("Первый и последний кадр", "First and last frames")}
              </small>
              <input
                value={s.before}
                onChange={(e) => update({ before: e.target.value })}
              />
              <input
                value={s.after}
                onChange={(e) => update({ after: e.target.value })}
              />
            </>
          ) : (
            <>
              {choose(
                t("Переход", "Transition"),
                transitions,
                s.transition,
                (transition) => update({ transition }),
              )}
              {Boolean(s.transition) && (
                <>
                  {slider(
                    t("Время, с", "Seconds"),
                    s.fade,
                    (fade) => update({ fade }),
                    3,
                    0,
                    0.01,
                  )}
                  {slider(t("Сила", "Power"), s.power, (power) =>
                    update({ power }),
                  )}
                </>
              )}
            </>
          )}
          {slider(t("Плавность", "Easing"), s.ease, (ease) => update({ ease }))}
          <h4>{t("Композиция", "Composition")}</h4>
          {choose(
            t("Фон", "Background"),
            [
              t("Цвет", "Solid"),
              t("Градиент", "Gradient"),
              t("Рисунок", "Image"),
              t("Размытие", "Blur"),
            ],
            s.bg,
            (bg) => update({ bg }),
          )}
          {s.bg === 2 ? (
            upload("image")
          ) : (
            <div className="row6">
              {s.bg < 2 && (
                <input
                  type="color"
                  value={s.color}
                  onChange={(e) => update({ color: e.target.value })}
                />
              )}
              {s.bg === 1 && (
                <input
                  type="color"
                  value={s.end}
                  onChange={(e) => update({ end: e.target.value })}
                />
              )}
            </div>
          )}
          {choose(
            t("Окно", "Window"),
            ["—", "Browser", "macOS", "Windows"],
            s.chrome,
            (chrome) => update({ chrome }),
          )}
          {slider(t("Отступ", "Padding"), s.pad, (pad) => update({ pad }), 40)}
          {slider(
            t("Углы", "Radius"),
            s.radius,
            (radius) => update({ radius }),
            60,
          )}
          {slider(t("Тень", "Shadow"), s.shadow, (shadow) =>
            update({ shadow }),
          )}
          {slider(
            t("Масштаб", "Scale"),
            s.scale,
            (scale) => update({ scale }),
            200,
            20,
          )}
          {slider("X", s.x, (x) => update({ x }))}
          {slider("Y", s.y, (y) => update({ y }))}
        </>
      ) : tab === 1 ? (
        <>
          {choose(t("Слой", "Layer"), labels, index, pick)}
          <label>
            <input
              type="checkbox"
              checked={l.on}
              onChange={() => layer({ on: !l.on })}
            />
            {t("Показывать", "Visible")}
          </label>
          {index === 8 && (
            <input
              value={s.text}
              onChange={(e) => update({ text: e.target.value })}
            />
          )}
          {index === 9 && upload("logo")}
          {index === 7 && (
            <small>
              {t(
                "* Пропущены бинарные или сложные файлы",
                "* Binary or complex files omitted",
              )}
            </small>
          )}
          <select
            value={l.font}
            onChange={(e) => layer({ font: e.target.value })}
          >
            {["Segoe UI", "Consolas", "Georgia", "Arial"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <input
            type="color"
            value={l.color}
            onChange={(e) => layer({ color: e.target.value })}
          />
          {slider(
            t("Размер", "Size"),
            l.size,
            (size) => layer({ size }),
            18,
            1,
            0.1,
          )}
          {slider(t("Альфа", "Opacity"), l.opacity, (opacity) =>
            layer({ opacity }),
          )}
          {slider("X", l.x, (x) => layer({ x }))}
          {slider("Y", l.y, (y) => layer({ y }))}
          <h4>{t("В кадре", "Visible")}</h4>
          {s.layers.map(
            (v, i) =>
              v.on && (
                <button key={i} onClick={() => pick(i)}>
                  {labels[i]}
                </button>
              ),
          )}
        </>
      ) : (
        <>
          <select
            value=""
            onChange={(e) =>
              update(
                [
                  { width: 1920, height: 1080, fps: 30, format: "mp4" },
                  { width: 1080, height: 1920, fps: 30, format: "mp4" },
                  { width: 768, height: 432, fps: 24, format: "gif" },
                  { width: 1280, height: 720, fps: 24, format: "webm" },
                ][+e.target.value],
              )
            }
          >
            <option disabled value="">
              {t("Пресеты", "Presets")}
            </option>
            {["Full HD", "Shorts", "README", "Web"].map((x, i) => (
              <option key={x} value={i}>
                {x}
              </option>
            ))}
          </select>
          <label>
            {t("Формат", "Format")}
            <select
              id="format6"
              value={s.format}
              onChange={(e) => update({ format: e.target.value })}
            >
              {["mp4", "webm", "gif", "png"].map((k) => (
                <option key={k} value={k}>
                  {k.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <div className="row6">
            {[
              [16, 9],
              [9, 16],
              [1, 1],
              [4, 3],
            ].map(([a, b]) => (
              <button
                key={a}
                onClick={() => update({ width: a * 90, height: b * 90 })}
              >
                {a}:{b}
              </button>
            ))}
          </div>
          <div className="row6">
            {[720, 1080, 1440, 2160].map((n) => (
              <button
                key={n}
                onClick={() => {
                  const z = n / Math.min(s.width, s.height);
                  update({
                    width: Math.round((s.width * z) / 2) * 2,
                    height: Math.round((s.height * z) / 2) * 2,
                  });
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="row6">
            {(["width", "height"] as const).map((k) => (
              <input
                key={k}
                type="number"
                step={2}
                min={64}
                max={4096}
                value={s[k]}
                onChange={(e) => update({ [k]: +e.target.value })}
              />
            ))}
          </div>
          <label>
            FPS
            <select
              id="fps6"
              value={s.fps}
              onChange={(e) => update({ fps: +e.target.value })}
            >
              {[24, 30, 60].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          {slider(
            t("Качество", "Quality"),
            34 - s.quality,
            (n) => update({ quality: 34 - n }),
            20,
            2,
          )}
          {s.format === "mp4" && (
            <label>
              <input
                type="checkbox"
                checked={s.gpu}
                onChange={() => update({ gpu: !s.gpu })}
              />
              GPU · Auto
            </label>
          )}
          <small>
            {t(
              "Папка выбирается при экспорте. Проверьте конфиденциальные данные в кадре.",
              "Choose folder at export. Check frames for private details.",
            )}
          </small>
        </>
      )}
    </div>
  );
}
