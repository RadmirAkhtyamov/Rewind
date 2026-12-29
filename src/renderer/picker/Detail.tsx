import { useEffect, useMemo, useState } from "react";
import {
  Copy,
  CodeXml,
  Link2,
  Unlink,
  History,
  Columns2,
  Network,
  Scan,
  Layers,
} from "lucide-react";
import type { Index, Version } from "../../ai/model";
import type {
  Candidate,
  Structure,
  Binding,
  Layout,
  ElementInfo as Node,
} from "../../picker/model";
import { selector } from "../../picker/geometry";
import { context } from "../ai/open";
import { scenarios } from "../../ai/scenarios";
import { date } from "../ui";
import { Dialog, SearchInput } from "../ark";
import { label, size } from "./Overlay";
import type { Props } from "./Picker";
import { Comparison, useTarget } from "./Comparison";

type DetailProps = Props & {
  extras: string[];
  node: Node;
  index?: Index;
  candidates: Candidate[];
  layout: Layout;
  structure: Structure;
  load: (v: Structure) => void;
};
export function Detail(props: DetailProps) {
  const {
    t,
    project,
    b,
    node,
    index,
    candidates,
    structure,
    layout,
    load,
    fail,
    openFile,
  } = props;
  const [query, search] = useState(""),
    [manual, edit] = useState(false),
    [choice, pick] = useState<{ path: string; name: string }>();
  const [copied, notify] = useState("");
  const top = candidates[0];
  const reasons: Record<string, string> = {
    tag: t("Тег", "Tag"),
    style: t("Связанный стиль", "Linked style"),
    class: t("Классы", "Classes"),
    structure: t("Вложенность", "Structure"),
    role: t("Роль", "Role"),
    parent: t("Родитель", "Parent"),
    component: t("Имя компонента", "Component hint"),
    name: t("Название", "Name"),
    map: "Source map",
    direct: t("Путь и строка", "Source location"),
    manual: t("Выбрано вручную", "Manually linked"),
    id: "ID",
  };
  const titles: Record<string, string> = {
    HIGH: t("Высокая уверенность", "High confidence"),
    EXACT: t("Прямая связь", "Direct link"),
    MEDIUM: t("Есть альтернативы", "Possible match"),
    LOW: t("Мало признаков", "Weak evidence"),
    MANUAL: t("Ваша привязка", "Your binding"),
    UNRESOLVED: t("Нет совпадения", "No match"),
  };
  const list = useMemo(
    () =>
      index?.units
        .filter((u) => u.kind !== "asset")
        .flatMap((u) => [
          { path: u.path, name: "" },
          ...u.symbols.map((s) => ({ path: u.path, name: s.name })),
        ]) || [],
    [index],
  );
  const results = manual
    ? list
        .filter((x) =>
          (x.path + " " + x.name)
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
        .slice(0, 100)
    : [];
  const best = top && index?.units.find((u) => u.path === top.path);
  async function save(mapping?: { path: string; name: string }) {
    const binding: Binding = {
      node: node.id,
      path: mapping?.path || "",
      name: mapping?.name || "",
      hash: index?.units.find((u) => u.path === mapping?.path)?.hash || "",
      area: node.id < 0 ? node.box : undefined,
    };
    await window.ark.run({ op: "binding", frame: b.id, binding });
    load({
      ...structure,
      bindings: [
        ...structure.bindings.filter((v) => v.node !== node.id),
        ...(mapping ? [binding] : []),
      ],
    });
    edit(false);
    pick(undefined);
  }
  function copy(text: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        notify(t("Скопировано", "Copied"));
        setTimeout(() => notify(""), 1400);
      })
      .catch(fail);
  }
  const confidence = top?.confidence || "UNRESOLVED";
  const confirmed = ["EXACT", "HIGH", "MANUAL"].includes(confidence);
  return (
    <>
      <div className="pickIntro">
        <div className="pickName">
          <b>{top?.name || label(node) || t("Область", "Region")}</b>
          {node.id > 0 && (
            <button
              title={t("Скопировать селектор", "Copy selector")}
              onClick={() => copy(selector(layout, node))}
            >
              <Copy />
            </button>
          )}
        </div>
        <code>
          {label(node) || "#" + -node.id} {node.role && " · " + node.role}
        </code>
        <p>
          {size(node.box)} px　 X {Math.round(node.box.x)}　 Y{" "}
          {Math.round(node.box.y)}
        </p>
        {node.classes.length > 1 && <code>{node.classes.join(" ")}</code>}
        {copied && <div role="status">{copied}</div>}
      </div>
      <details open className="pickSource">
        <summary>{t("Сопоставление", "Source mapping")}</summary>
        <div className="pickStatus" title={titles[confidence]}>
          <b>{confidence}</b>
          {titles[confidence]}
        </div>
        {top && (
          <>
            <div className="pickReason">
              {top.reasons.map((k) => (
                <span key={k}>{reasons[k]}</span>
              ))}
            </div>
            <div className="pickName">
              <code>
                {top.path}
                {top.last > 1 ? " · L" + top.line + "–" + top.last : ""}
              </code>
              <button
                title={t("Скопировать путь", "Copy path")}
                onClick={() => copy(top.path)}
              >
                <Copy />
              </button>
            </div>
          </>
        )}
        {best && (
          <button className="pickOpen" onClick={() => openFile(best.path)}>
            <CodeXml />
            {t("Открыть код", "Open source")}
          </button>
        )}
        {candidates.length > 1 && (
          <div className="pickAlternatives">
            {candidates.slice(1).map((v) => (
              <button
                key={v.path + v.name}
                onClick={() => {
                  pick(v);
                  edit(true);
                }}
                title={v.path}
              >
                {v.name || v.path} · {v.confidence}
              </button>
            ))}
          </div>
        )}
        {!confirmed && (
          <p>
            {top
              ? t(
                  "Для восстановления подтвердите кандидата или укажите связь вручную.",
                  "Confirm a candidate or link the source manually to start restore.",
                )
              : t(
                  "Чтобы подготовить восстановление, выделите область и свяжите её с файлом или компонентом этой точки через «Указать вручную».",
                  "To prepare a restore, select a region and use Link manually to select a file or component from this snapshot.",
                )}
          </p>
        )}
        <div className="pickActions">
          {top && !confirmed && (
            <button
              onClick={() => {
                pick(top);
                edit(true);
              }}
            >
              {t("Подтвердить кандидата", "Confirm candidate")}
            </button>
          )}
          <button
            className="manualLink"
            disabled={!list.length}
            onClick={() => edit(true)}
          >
            <Link2 />
            {t("Указать вручную", "Link manually")}
          </button>
          {structure.bindings.some((v) => v.node === node.id) && (
            <button
              title={t("Убрать связь", "Unlink")}
              onClick={() => save().catch(fail)}
            >
              <Unlink />
            </button>
          )}
        </div>
      </details>
      {manual && (
        <Dialog
          heading={t("Привязка элемента", "Link element")}
          close={() => edit(false)}
          t={t}
        >
          <div className="manualPicker">
            <p>
              {label(node) || t("Область", "Region")} · #{b.shot} ·{" "}
              {size(node.box)}
            </p>
            <SearchInput
              autoFocus
              value={query}
              placeholder={t(
                "Компонент или путь к файлу",
                "Component or file path",
              )}
              onChange={(e) => search(e.target.value)}
            />
            <div>
              {results.map((v, i) => (
                <button
                  key={i}
                  className={
                    choice?.path === v.path && choice?.name === v.name
                      ? "current"
                      : ""
                  }
                  onClick={() => pick(v)}
                >
                  <b>{v.name || t("Файл", "File")}</b>
                  <code>{v.path}</code>
                </button>
              ))}
            </div>
            <p>{choice && choice.path + " " + choice.name}</p>
            <button
              disabled={!choice}
              className="primary"
              onClick={() => save(choice).catch(fail)}
            >
              {t("Подтвердить привязку", "Confirm link")}
            </button>
          </div>
        </Dialog>
      )}
      {top && best && index && (
        <Source
          key={JSON.stringify([project, b.id, top.path, top.name])}
          {...props}
          c={top}
          index={index}
        />
      )}
    </>
  );
}
function Source(props: DetailProps & { c: Candidate; index: Index }) {
  const {
    project,
    b,
    c,
    t,
    frames,
    node,
    layout,
    mark,
    track,
    follow,
    choose,
    index,
    fail,
  } = props;
  const [text, preview] = useState(""),
    [trace, history] = useState<Version[]>(),
    [active, expand] = useState(!!track);
  const [problem, warning] = useState(false),
    [compare, show] = useState(false),
    [scenario, task] = useState(0);
  const options = Array.from(frames.values()).filter((f) => f.id !== b.id);
  const [target, to] = useState(options[0]?.shot || 0);
  const { other, match, pending, available } = useTarget(
    project,
    frames.get(target),
    c,
    node,
  );
  const canRestore = ["EXACT", "HIGH", "MANUAL"].includes(c.confidence);
  const unit = index.units.find((u) => u.path === c.path)!;
  const related = unit.edges;
  const styles = related.filter((p) => /\.s?css$/i.test(p));
  useEffect(() => {
    let valid = true;
    window.ark
      .run({ op: "source", id: project, shot: b.shot, path: c.path })
      .then((s) => {
        if (valid)
          preview(
            s.text
              .split("\n")
              .slice(c.line - 1, Math.min(c.last, c.line + 8))
              .join("\n"),
          );
      })
      .catch(fail);
    return () => {
      valid = false;
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    let valid = true;
    window.ark
      .ai({
        op: "trace",
        ref: { id: project, shot: b.shot },
        path: c.path,
        name: c.name,
      })
      .then((v) => {
        if (valid) {
          history(v);
          mark(v.filter((x) => x.path).map((x) => x.shot));
        }
      })
      .catch(fail);
    return () => {
      valid = false;
    };
  }, [active]);
  function start() {
    if (active) {
      expand(false);
      mark([]);
      follow();
      return;
    }
    expand(true);
    requestAnimationFrame(() =>
      document.querySelector(".pickTrace")?.scrollIntoView({ block: "start" }),
    );
    follow({ path: c.path, name: c.name, tag: node.tag, ident: node.ident });
  }
  const summary = (n: Node) =>
    size(n.box) +
    " px · x " +
    Math.round(n.box.x) +
    " y " +
    Math.round(n.box.y);
  function go(tab: number, shot = target, path = c.path) {
    warning(false);
    window.ark
      .ai({
        op: "index",
        ref: { id: project, shot },
        priority: path,
        force: false,
      })
      .then((destination) => {
        const u = destination.units.find((v) => v.path === path);
        if (
          !u ||
          (path === c.path &&
            c.name &&
            !u.symbols.some((s) => s.name === c.name))
        ) {
          show(false);
          warning(true);
          return;
        }
        const files = [
          path,
          ...props.extras.filter(
            (p) => p !== path && destination.units.some((u) => u.path === p),
          ),
        ];
        const details = [
          t("Визуальный выбор", "Visual selection") +
            " · " +
            c.confidence +
            " · #" +
            b.shot +
            " · " +
            summary(node),
          shot === target && shot
            ? match
              ? "#" + shot + " · " + summary(match)
              : t("Область B не подтверждена", "Region B unconfirmed")
            : "",
        ]
          .filter(Boolean)
          .join("\n");
        context({
          path,
          files,
          from: b.shot,
          shot,
          tab,
          symbol: path === c.path ? c.name : "",
          instructions: details,
          scenario,
        });
      })
      .catch(fail);
  }
  return (
    <>
      <div className="pickTools">
        <div className="pickDate">
          #{b.shot} · {date(b.time)}
        </div>
        <button
          className={"pickTrace " + (active ? "current" : "")}
          onClick={start}
        >
          <History />
          {t("Проследить изменения", "Trace changes")}
        </button>
        {active && trace?.length ? (
          <p className="lastKnown">
            {t("Последнее изменение", "Last change")} ·{" "}
            {date(trace.at(-1)!.time)}
          </p>
        ) : null}
        {active && (
          <div className="pickHistory">
            {!trace
              ? "…"
              : trace.map((v) => (
                  <button
                    key={v.shot}
                    className={b.shot === v.shot ? "current" : ""}
                    disabled={!v.path || !frames.has(v.shot)}
                    title={[date(v.time), v.path, ...v.style, ...v.delta].join(
                      "\n",
                    )}
                    onClick={() => {
                      follow({
                        path: v.path,
                        name: v.name,
                        tag: node.tag,
                        ident: node.ident,
                      });
                      choose(v.shot);
                    }}
                  >
                    #{v.shot}{" "}
                    {v.path
                      ? v.name || v.path
                      : v.alternatives.length
                        ? t("Неоднозначно", "Ambiguous")
                        : t("Не найден", "Not found")}{" "}
                    <span>
                      +{v.added} −{v.removed} {v.style.length ? "· CSS" : ""}
                    </span>
                  </button>
                ))}
            <button onClick={() => go(1, b.shot)}>
              {t("История кода", "Code history")}
            </button>
          </div>
        )}
        <label>
          {t("Сравнить с", "Compare with")}
          <select value={target} onChange={(e) => to(+e.target.value)}>
            {options.map((f) => (
              <option key={f.id} value={f.shot}>
                #{f.shot} · {date(f.time)}
              </option>
            ))}
            <option value={0}>{t("Рабочие файлы", "Working tree")}</option>
          </select>
        </label>
        {!!target && (
          <button
            className="pickCompare"
            disabled={pending}
            onClick={() => show(true)}
          >
            <Scan />
            {t("Сравнить элемент", "Compare element")}
          </button>
        )}
        <button onClick={() => go(2, 0)}>
          <Columns2 />
          {t("Сравнить с текущим кодом", "Compare with working code")}
        </button>
        {canRestore && (
          <button
            className="pickRestore"
            onClick={() =>
              context({
                project,
                restore: {
                  origin: {
                    project,
                    frame: b.id,
                    shot: b.shot,
                    node: node.id,
                    component: { path: c.path, name: c.name },
                  },
                  shot: target,
                },
              })
            }
          >
            <Network />
            {t("Восстановление компонента", "Component restore")}
          </button>
        )}
        <label>
          {t("Задача", "Task")}
          <select value={scenario} onChange={(e) => task(+e.target.value)}>
            {[0, 1, 2, 3, 4, 9].map((n) => (
              <option key={n} value={n}>
                {scenarios[n][t("ru", "en") === "ru" ? 0 : 1]}
              </option>
            ))}
          </select>
        </label>
        {(problem || available === false) && (
          <p>
            {t(
              "Файл в B не найден. Проверьте историю или выберите другую цель.",
              "File missing in B. Check history or change target.",
            )}
          </p>
        )}
        {props.extras.length > 0 && (
          <p>
            {t("Дополнительные файлы", "Additional files")} ·{" "}
            {props.extras.join(", ")}
          </p>
        )}
        <button
          className="primary pickAI"
          disabled={pending || available === false}
          onClick={() => go(3)}
        >
          <Network />
          {t("Подготовить задачу для ИИ", "Prepare AI task")}
        </button>
      </div>
      <details
        onToggle={(e) => {
          if (e.currentTarget.open)
            e.currentTarget.scrollIntoView({ block: "nearest" });
        }}
      >
        <summary>{t("Код", "Source")}</summary>
        <pre>{text || "…"}</pre>
      </details>
      <details>
        <summary>
          {t("Зависимости", "Dependencies")} · {related.length}
        </summary>
        {related.map((p) => (
          <button key={p} title={p} onClick={() => props.openFile(p)}>
            {p}
          </button>
        ))}
        <button onClick={() => go(3, b.shot)}>
          <Layers />
          {t("Граф", "Graph")}
        </button>
      </details>
      {compare && other && (
        <Comparison
          {...{ b, other, node, match, layout, styles, t, fail }}
          close={() => show(false)}
          go={(path) => go(2, target, path)}
        />
      )}
    </>
  );
}
