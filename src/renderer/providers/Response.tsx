import { useState, type ReactNode } from "react";
import hljs from "highlight.js/lib/common";
import { Copy, Download } from "lucide-react";
import type { T } from "../ui";
export function ExportText({ text, t }: { text: string; t: T }) {
  const [note, set] = useState("");
  async function act(save: boolean) {
    try {
      if (save) {
        if (!(await window.ark.saveAI(text, "md"))) return;
      } else await window.ark.copyContext(text);
      set(t("Готово", "Done"));
    } catch {
      set(t("Не удалось сохранить", "Could not save"));
    }
  }
  return (
    <div className="pvRow">
      <button className="pvCopy" onClick={() => act(false)}>
        <Copy />
        {t("Копировать", "Copy")}
      </button>
      <button className="pvExport" onClick={() => act(true)}>
        <Download />
        {t("Сохранить Markdown", "Save Markdown")}
      </button>
      <small>{note}</small>
    </div>
  );
}
function Code({ language, body, t }: { language: string; body: string; t: T }) {
  const [note, set] = useState("");
  const html =
    body.length < 40000 && hljs.getLanguage(language)
      ? hljs.highlight(body, { language, ignoreIllegals: true }).value
      : "";
  return (
    <div className="pvCode">
      <div className="pvRow">
        <small>{language}</small>
        <button
          className="pvSnippet"
          onClick={() =>
            window.ark.copyContext(body).then(
              () => set(t("Скопировано", "Copied")),
              () => set(t("Ошибка", "Error")),
            )
          }
        >
          <Copy />
          {note || t("Копировать код", "Copy code")}
        </button>
      </div>
      {html ? (
        <pre dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre>{body}</pre>
      )}
    </div>
  );
}
function inline(s: string) {
  return s
    .split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g)
    .map((v, i) =>
      i % 2 ? (
        v.startsWith("**") ? (
          <b key={i}>{v.slice(2, -2)}</b>
        ) : (
          <code key={i}>{v.slice(1, -1)}</code>
        )
      ) : (
        v
      ),
    );
}
export function Markdown({ text, t }: { text: string; t: T }) {
  const nodes: ReactNode[] = [],
    lines = text.split(/\r?\n/);
  const cells = (s: string) =>
    s
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|");
  if (text.length > 100000) return <pre>{text}</pre>;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      key = i;
    if (/^\x60{3}/.test(line)) {
      const block: string[] = [];
      while (++i < lines.length && !/^\x60{3}/.test(lines[i]))
        block.push(lines[i]);
      nodes.push(
        <Code
          key={key}
          language={line.slice(3).trim().split(/\s/)[0]}
          body={block.join("\n")}
          t={t}
        />,
      );
    } else if (
      line.includes("|") &&
      /^[\s|:-]*---[\s|:-]*$/.test(lines[i + 1] || "")
    ) {
      const rows = [line];
      i++;
      while (lines[i + 1]?.includes("|")) rows.push(lines[++i]);
      nodes.push(
        <table key={key}>
          <tbody>
            {rows.map((r, j) => (
              <tr key={j}>
                {cells(r).map((x, k) => (
                  <td key={k}>{inline(x)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
    } else if (/^#{1,6} /.test(line))
      nodes.push(<h4 key={key}>{inline(line.replace(/^#+ /, ""))}</h4>);
    else if (/^[-*+] /.test(line))
      nodes.push(<li key={key}>{inline(line.slice(2))}</li>);
    else if (line) nodes.push(<div key={key}>{inline(line)}</div>);
  }
  return <div className="pvMarkdown">{nodes}</div>;
}
