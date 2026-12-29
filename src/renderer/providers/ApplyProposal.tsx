import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type {
  ProposalInput,
  ProposalIssue,
  ProposalPreview,
} from "../../ai/restoreModel";
import { Button, Dialog } from "../ark";
import { problem, type T } from "../ui";

function issueText({ code, edit, diagnostic }: ProposalIssue, t: T) {
  const messages: Record<string, string> = {
    MISSING: t(
      "Фрагмент before отсутствует.",
      "No match for the before fragment.",
    ),
    AMBIGUOUS: t(
      "У фрагмента before несколько совпадений.",
      "Multiple matches for the before fragment.",
    ),
    OVERLAP: t("Замены пересекаются.", "Replacement ranges overlap."),
    LINE_ENDING: t(
      "Замена делит разделитель CRLF.",
      "Replacement splits a CRLF line ending.",
    ),
    BOM: t("Замена добавляет BOM.", "Replacement adds a BOM."),
    NO_CHANGE: t(
      "Замена сохраняет исходные байты.",
      "Replacement leaves the bytes unchanged.",
    ),
    SYNTAX: t("Обнаружена синтаксическая ошибка.", "Syntax error detected."),
    BINARY: t(
      "Файл должен быть текстом UTF-8 до 512 КиБ.",
      "The file must be UTF-8 text up to 512 KiB.",
    ),
    SCOPE: t(
      "Путь за пределами согласованной области.",
      "Path is outside the approved scope.",
    ),
    PATH: t(
      "Путь не прошёл проверку, в том числе проверку ссылок.",
      "Path check failed, including link checks.",
    ),
    READ: t("Не удалось проверить файл.", "File could not be checked."),
    OFF: t(
      "Локальная обработка AI отключена для проекта.",
      "Local AI processing is disabled for this project.",
    ),
  };
  return [
    edit ? t("Замена", "Replacement") + " " + edit + " ·" : "",
    messages[code] ?? problem(code, t),
    diagnostic,
  ]
    .filter(Boolean)
    .join(" ");
}

function visibleText(text: string) {
  return text.replace(/\r\n|[\r\n\p{Cc}\p{Cf}]/gu, (character) => {
    if (character === "\r\n") return "⟨CRLF⟩\n";
    if (character === "\r") return "⟨CR⟩\n";
    if (character === "\n") return "⟨LF⟩\n";
    if (character === "\t") return "⟨TAB⟩";
    return (
      "⟨U+" +
      character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0") +
      "⟩"
    );
  });
}

export function ApplyProposal({
  input,
  t,
  close,
  done,
}: {
  input: ProposalInput;
  t: T;
  close: () => void;
  done: () => void;
}) {
  const [preview, show] = useState<ProposalPreview>();
  const [error, warn] = useState("");
  const [writing, wait] = useState(false);
  const [used, consume] = useState(false);
  useEffect(() => {
    let active = true;
    let token: string | undefined;
    function dismiss() {
      if (token)
        void window.ark.proposal({ op: "dismiss", token }).catch(() => {});
    }
    window.ark
      .proposal({ op: "preview", input })
      .then((result) => {
        token = result.token;
        if (active) show(result);
        else dismiss();
      })
      .catch((e) => {
        if (active) warn(String(e));
      });
    return () => {
      active = false;
      dismiss();
    };
  }, [input]);
  async function apply() {
    if (!preview?.token || used) return;
    consume(true);
    wait(true);
    try {
      await window.ark.proposal({ op: "confirm", token: preview.token });
      done();
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog
      heading={t("Предпросмотр записи предложения", "Preview proposal changes")}
      close={close}
      t={t}
      busy={writing}
    >
      <div className="proposalPreview">
        {error && (
          <p className="minus" role="alert">
            {issueText({ code: /\bOFF\b/.test(error) ? "OFF" : error }, t)}
          </p>
        )}
        {!preview && !error && (
          <p role="status">
            {t("Сверяем файлы на диске…", "Checking working files…")}
          </p>
        )}
        {preview && (
          <div className="proposalDetails">
            <h4>
              {preview.project.name} · {t("Точка", "Snapshot")} #
              {preview.source} → #{preview.target}
            </h4>
            <code className="proposalPath">{preview.project.root}</code>
            <p>
              {t(
                "Синтаксис проверяется локально. Оформление, навигацию и остальное поведение проверьте отдельно. Сохраните буферы редактора и приостановите внешнюю запись.",
                "Syntax is checked locally. Review appearance, navigation and other behavior separately. Save editor buffers and pause external writes.",
              )}
            </p>
            {!preview.token && (
              <p className="minus" role="alert">
                {t("Запись заблокирована.", "Writing is blocked.")}
              </p>
            )}
            {preview.files
              .filter((file) => file.diff || file.issue)
              .map((file) => (
                <section key={file.path} className="proposalFile">
                  <h4>
                    <code>{file.path}</code>
                  </h4>
                  {file.issue && (
                    <p className="minus" role="alert">
                      {issueText(file.issue, t)}
                    </p>
                  )}
                  {file.diff && (
                    <>
                      <p>
                        UTF-8{file.bom && " · BOM"} ·{" "}
                        {file.format?.toUpperCase()}
                        {!file.issue &&
                          " · " + t("Синтаксис проверен", "Syntax checked")}
                      </p>
                      <details>
                        <summary>SHA-256</summary>
                        <p className="proposalPath">
                          {t("На диске", "On disk")} <code>{file.before}</code>
                        </p>
                        <p className="proposalPath">
                          {t("Результат", "Result")} <code>{file.after}</code>
                        </p>
                      </details>
                      {file.diff.map(({ offset, before, after }) => (
                        <div className="proposalPatch" key={offset}>
                          <div>
                            {t("Смещение в байтах", "Byte offset")}{" "}
                            <code>{offset}</code>
                          </div>
                          <pre
                            tabIndex={0}
                            aria-label={t("На диске", "On disk")}
                            className="minus"
                          >
                            − {visibleText(before)}
                          </pre>
                          <pre
                            tabIndex={0}
                            aria-label={t("Будет записано", "Will be written")}
                            className="ok"
                          >
                            + {visibleText(after)}
                          </pre>
                        </div>
                      ))}
                    </>
                  )}
                </section>
              ))}
          </div>
        )}
        <div className="actions">
          <Button onClick={close} disabled={writing}>
            {t("Закрыть", "Close")}
          </Button>
          {preview?.token && !used && (
            <Button className="primary" onClick={apply}>
              <ShieldCheck /> {t("Подтвердить запись", "Confirm write")}
            </Button>
          )}
          {writing && (
            <span role="status">
              {t("Сохраняем изменения…", "Saving changes…")}
            </span>
          )}
        </div>
      </div>
    </Dialog>
  );
}
