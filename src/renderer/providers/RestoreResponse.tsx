import { useState } from "react";
import { Download, FileDiff, ShieldCheck } from "lucide-react";
import { restoreProposal } from "../../ai/restoreProposal";
import type {
  RestoreBuild,
  RestoreOutput,
  RestoreProposal,
  ProposalInput,
} from "../../ai/restoreModel";
import { Button } from "../ark";
import type { T } from "../ui";
import { ApplyProposal } from "./ApplyProposal";

export type RestoreReply = {
  text: string;
  status: "complete" | "failed" | "running";
};
export type RestoreWorkspace = {
  selection: RestoreBuild;
  output: RestoreOutput;
  reply?: RestoreReply;
  setReply: (reply: RestoreReply | undefined) => void;
};

export function RestoreResponse({
  restore,
  manual,
  t,
}: {
  restore: RestoreWorkspace;
  manual: boolean;
  t: T;
}) {
  const { reply, setReply, output, selection } = restore;
  const [paste, edit] = useState("");
  const [message, notify] = useState<"" | "saved" | "error" | "applied">("");
  const [applyInput, preview] = useState<ProposalInput>();
  const [saving, wait] = useState(false);
  let issue = "",
    proposal: RestoreProposal | undefined;
  if (reply?.status === "complete") {
    try {
      proposal = restoreProposal(reply.text, output.task);
    } catch (e) {
      issue = e instanceof Error ? e.message : "FORMAT";
    }
  }
  const errors = {
    FORMAT: t(
      "Ответ не соответствует формату предложения.",
      "Response does not match the proposal format.",
    ),
    LIMIT: t("Ответ превышает 64 КиБ.", "Response exceeds 64 KiB."),
    SCOPE: t(
      "Ответ содержит неоднозначный, повторный или несогласованный путь.",
      "Response contains an ambiguous, duplicate or unapproved path.",
    ),
    STALE: t(
      "Ответ относится к другому заданию.",
      "Response belongs to a different task.",
    ),
  };
  async function save() {
    if (!reply || !proposal || saving) return;
    wait(true);
    notify("");
    try {
      if (
        await window.ark.saveRestore({
          selection,
          taskId: output.task.taskId,
          raw: reply.text,
        })
      )
        notify("saved");
    } catch {
      notify("error");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="restoreResponse">
      {manual && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            notify("");
            setReply({ text: paste, status: "complete" });
          }}
        >
          <label>
            {t("Вставьте ответ JSON", "Paste JSON response")}
            <textarea
              rows={5}
              value={paste}
              onChange={(event) => edit(event.target.value)}
            />
          </label>
          <Button type="submit" disabled={!paste.trim()}>
            <ShieldCheck /> {t("Проверить предложение", "Check proposal")}
          </Button>
        </form>
      )}
      {issue && (
        <p role="alert" className="pvError">
          {errors[issue as keyof typeof errors]}
        </p>
      )}
      {reply?.status === "failed" && (
        <p role="status">
          {t(
            "Ответ не завершён. Повторите запрос или вставьте полный ответ вручную.",
            "Response did not finish. Retry or paste a complete response manually.",
          )}
        </p>
      )}
      {proposal && (
        <section aria-label={t("Предлагаемые правки", "Proposed edits")}>
          <h3>{t("Предлагаемые правки", "Proposed edits")}</h3>
          <p>{proposal.summary}</p>
          {proposal.changes.length ? (
            <ul>
              {proposal.changes.map((change) => (
                <li key={change.path}>
                  <code>{change.path}</code>
                  <p>
                    {change.description} · {t("Замены", "Replacements")}{" "}
                    {change.edits.length}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t("Нет предложенных правок", "No file edits proposed")}</p>
          )}
          {proposal.questions.length > 0 && (
            <>
              <h4>{t("Открытые вопросы", "Open questions")}</h4>
              <ul>
                {proposal.questions.map((question, i) => (
                  <li key={i}>{question}</li>
                ))}
              </ul>
            </>
          )}
          <Button className="primary" loading={saving} onClick={save}>
            <Download /> {t("Экспорт предложения", "Export proposal")}
          </Button>
          {reply && !!proposal.changes.length && (
            <Button
              onClick={() =>
                preview({
                  selection,
                  taskId: output.task.taskId,
                  raw: reply.text,
                })
              }
            >
              <FileDiff /> {t("Предпросмотр записи", "Preview write")}
            </Button>
          )}
          {applyInput &&
            reply?.status === "complete" &&
            reply.text === applyInput.raw &&
            output.task.taskId === applyInput.taskId && (
              <ApplyProposal
                input={applyInput}
                t={t}
                close={() => preview(undefined)}
                done={() => {
                  preview(undefined);
                  notify("applied");
                }}
              />
            )}
          <p role="status">
            {message === "applied" &&
              t(
                "Предложение записано. Отмена доступна в Time Machine.",
                "Proposal written. Undo is available in Time Machine.",
              )}
            {message === "saved" &&
              t("Предложение сохранено", "Proposal saved")}
            {message === "error" &&
              t(
                "Экспорт не выполнен. Проверьте задание и выберите новый файл вне проекта.",
                "Export failed. Check the task and choose a new file outside the project.",
              )}
          </p>
        </section>
      )}
      {!!reply?.text && (
        <details open={reply.status === "running" || !!issue}>
          <summary>{t("Исходный ответ", "Raw response")}</summary>
          <pre tabIndex={0}>{reply.text}</pre>
        </details>
      )}
    </div>
  );
}
