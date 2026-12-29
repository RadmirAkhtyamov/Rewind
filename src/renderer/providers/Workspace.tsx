import { useEffect, useRef, useState } from "react";
import {
  Send,
  Settings2,
  ShieldCheck,
  Square,
  ArrowDown,
  FileText,
} from "lucide-react";
import { Dialog } from "../ark";
import type { Selection, Output } from "../../ai/model";
import { ref, type Review, type Usage } from "../../providers/model";
import { Notice, channel, money, useProviders, type Props } from "./common";
import { ProviderSettings } from "./Settings";
import { ExportText, Markdown } from "./Response";
import { Stats } from "./Ledger";
import { RestoreResponse, type RestoreWorkspace } from "./RestoreResponse";
type WorkspaceMode =
  | { selection: Selection; restore?: undefined }
  | { selection?: undefined; restore: RestoreWorkspace };
export function Workspace({
  selection,
  restore,
  out,
  projects,
  t,
  close,
}: Props & WorkspaceMode & { out: Output; close: () => void }) {
  const { state, run, error, busy } = useProviders();
  const [settings, open] = useState(false),
    [choice, choose] = useState<{ id: string; model: string }>(),
    [extra, edit] = useState(""),
    [approval, review] = useState<Review>(),
    [accept, consent] = useState(false),
    [answer, render] = useState(""),
    [stats, usage] = useState<Usage>(),
    [follow, scroll] = useState(true),
    [response, view] = useState(!!restore?.reply);
  const pane = useRef<HTMLDivElement>(null),
    token = useRef("");
  const generating = busy === "send";
  useEffect(() => {
    const stop = window.ark.stream((id, s) => {
      if (id === token.current) render(s);
    });
    return () => {
      stop();
      if (token.current) void window.ark.provider({ op: "cancel" });
    };
  }, []);
  useEffect(() => {
    if (follow && response && pane.current)
      pane.current.scrollTop = pane.current.scrollHeight;
  }, [answer, follow, response]);
  const pid = restore?.selection.origin.project ?? selection!.to.id,
    p = state?.prefs,
    custom = choice || (restore ? undefined : p?.choices[pid]),
    c = state?.connections.find(
      (x) => x.id === (custom?.id ?? (restore ? "" : p?.active)),
    ),
    model = custom?.model ?? c?.model ?? "";
  async function prepare() {
    if (!c) return;
    consent(false);
    const r = await run({
      op: "review",
      draft: restore
        ? {
            id: c.id,
            model,
            restore: restore.selection,
            taskId: restore.output.task.taskId,
          }
        : { id: c.id, model, selection: selection!, extra },
    });
    review(r.review);
  }
  function dismiss() {
    void window.ark.provider({ op: "cancel" });
    review(undefined);
  }
  async function send(a: Review) {
    token.current = a.token;
    review(undefined);
    render("");
    usage(undefined);
    restore?.setReply(undefined);
    view(true);
    const r = await run({ op: "send", token: a.token, acceptUnknown: accept });
    token.current = "";
    render(r.text || "");
    if (restore)
      restore.setReply({
        text: r.text || "",
        status: r.error ? "failed" : "complete",
      });
    else if (r.error && !r.text) view(false);
    usage(r.usage);
  }
  return (
    <Dialog
      heading="AI Context · Workspace"
      t={t}
      close={() => {
        if (approval) dismiss();
        else close();
      }}
    >
      <div className="pv pvWorkspace">
        <div className="pvRow">
          <select
            aria-label={t("Провайдер", "Provider")}
            className="pvTarget"
            disabled={!!busy}
            value={c?.id || ""}
            onChange={(e) =>
              choose({
                id: e.target.value,
                model:
                  state?.connections.find((x) => x.id === e.target.value)
                    ?.model || "",
              })
            }
          >
            <option value="">{t("Вручную", "Manual")}</option>
            {state?.connections.map((x) => (
              <option disabled={!x.enabled} key={x.id} value={x.id}>
                {x.name} · {channel(t, x)}
              </option>
            ))}
          </select>
          {c && (
            <>
              <input
                aria-label="Model ID"
                list="pvModels"
                disabled={!!busy}
                placeholder="Model ID"
                value={model}
                onChange={(e) => choose({ id: c.id, model: e.target.value })}
              />
              <datalist id="pvModels">
                {c.models.map((x) => (
                  <option key={x.id} value={x.id}>
                    {p?.tags[ref(c.id, x.id)]?.alias || x.name}
                  </option>
                ))}
              </datalist>
            </>
          )}
          <button
            className="pvOpenSettings"
            disabled={!!busy}
            onClick={() => open(true)}
          >
            <Settings2 />
            {t("Настройки", "Settings")}
          </button>
        </div>
        <Notice t={t} error={error} />
        <div className="pvSplit">
          <div className="pvFiles">
            <strong>
              {t("Контекст", "Context")} · ≈ {out.tokens}
            </strong>
            {out.costs
              .filter((x) => !x.reason)
              .map((x) => (
                <small key={x.path}>
                  <FileText /> {x.path}
                </small>
              ))}
          </div>
          <div className="pvPaper">
            <div className="pvRow">
              <button
                className={!response ? "current" : ""}
                onClick={() => view(false)}
              >
                {t("Контекст", "Context")}
              </button>
              <button
                disabled={!restore && !answer && !stats && !generating}
                className={response ? "current" : ""}
                onClick={() => view(true)}
              >
                {generating
                  ? t("Генерация…", "Generating…")
                  : t("Ответ модели", "Response")}
              </button>
              {response && !restore && (
                <button
                  className={follow ? "current" : ""}
                  onClick={() => scroll(!follow)}
                >
                  <ArrowDown />
                  {t("Автопрокрутка", "Auto-scroll")}
                </button>
              )}
            </div>
            <div
              ref={pane}
              className="pvScroll"
              onWheel={(e) => {
                if (e.deltaY < 0) scroll(false);
              }}
            >
              {response ? (
                restore ? (
                  <RestoreResponse
                    restore={
                      generating
                        ? {
                            ...restore,
                            reply: { text: answer, status: "running" },
                          }
                        : restore
                    }
                    manual={!c && !generating}
                    t={t}
                  />
                ) : (
                  <Markdown text={answer} t={t} />
                )
              ) : (
                <pre>{out.prompt}</pre>
              )}
            </div>
            {stats && response && <Stats u={stats} t={t} />}
            {!restore && answer && response && !generating && (
              <ExportText text={answer} t={t} />
            )}
          </div>
        </div>
        {!restore && (
          <textarea
            disabled={!!busy}
            rows={2}
            placeholder={t(
              "Дополнительные инструкции…",
              "Additional instructions…",
            )}
            value={extra}
            onChange={(e) => edit(e.target.value)}
          />
        )}
        <div className="pvRow">
          <small style={{ flex: 1 }}>
            {c
              ? c.base
              : t(
                  "Выберите провайдера в настройках или сохраните контекст вручную",
                  "Choose a provider in settings or export context manually",
                )}
          </small>
          {generating ? (
            <button
              className="pvCancel"
              onClick={() => window.ark.provider({ op: "cancel" })}
            >
              <Square />
              {t("Остановить", "Stop")}
            </button>
          ) : (
            (!restore || c) && (
              <button
                className="primary pvReview"
                disabled={!c?.enabled || !model || !!busy}
                onClick={prepare}
              >
                <ShieldCheck />
                {stats
                  ? t("Повторить с проверкой", "Review and regenerate")
                  : t("Проверить запрос", "Review request")}
              </button>
            )
          )}
        </div>
        {settings && (
          <Dialog
            heading={t("Настройки ИИ", "AI settings")}
            close={() => {
              open(false);
              choose(undefined);
              void run({ op: "state" });
            }}
            t={t}
          >
            <ProviderSettings {...{ projects, t }} />
          </Dialog>
        )}
        {approval && (
          <Dialog
            heading={t("Подтверждение отправки", "Confirm request")}
            close={dismiss}
            t={t}
          >
            <div className="pv pvConsent">
              <div className="pvRow">
                <b>{approval.name}</b>
                <span className="pvPill">
                  {approval.local
                    ? t("Локальный адрес", "Loopback")
                    : t("Сеть", "Network")}
                </span>
                <code>{approval.model}</code>
              </div>
              <code>{approval.url}</code>
              <div className="pvFacts">
                {[
                  t("Файлы", "Files"),
                  t("Запрос", "Request"),
                  t("Токены", "Tokens"),
                  t("Оценка USD", "Estimated USD"),
                ].map((x, i) => (
                  <div key={x}>
                    <small>{x}</small>
                    {
                      [
                        approval.files.length,
                        approval.bytes + " B",
                        "≈ " + approval.tokens,
                        approval.local
                          ? t("Локально", "Local")
                          : money(approval.estimate),
                      ][i]
                    }
                  </div>
                ))}
              </div>
              <small>{approval.files.join(" · ")}</small>
              <div className="pvHint">
                {t(
                  "Проверьте код и возможные секреты. Масок",
                  "Check code and potential secrets. Masks",
                )}{" "}
                · {approval.masked} ·{" "}
                {p?.saveInput
                  ? t("Контекст сохранится", "Context retained")
                  : t("Без записи контекста", "Context not retained")}{" "}
                ·{" "}
                {p?.saveOutput
                  ? t("Ответ сохранится", "Response retained")
                  : t("Без записи ответа", "Response not retained")}
              </div>
              <strong>{t("Точное тело запроса", "Exact request body")}</strong>
              <pre tabIndex={0}>{approval.body}</pre>
              {approval.warnings.length > 0 && (
                <b className="pvError">
                  {t("Порог бюджета", "Budget threshold")} ·{" "}
                  {approval.warnings
                    .join(" · ")
                    .replace("per ", t("запрос ", "request "))
                    .replace("daily ", t("день ", "daily "))
                    .replace("monthly ", t("месяц ", "monthly "))
                    .replace("project ", t("проект ", "project "))}
                </b>
              )}
              {approval.unknown && (
                <label>
                  {t(
                    "Разрешаю запрос при неизвестных расходах",
                    "Allow request despite unknown charges",
                  )}
                  <input
                    type="checkbox"
                    checked={accept}
                    onChange={(e) => consent(e.target.checked)}
                  />
                </label>
              )}
              <Notice t={t} error={approval.blocked ? "budget" : ""} />
              <div className="pvRow">
                <button onClick={dismiss}>{t("Отмена", "Cancel")}</button>
                <button
                  className="primary pvSend"
                  disabled={approval.blocked || (approval.unknown && !accept)}
                  onClick={() => send(approval)}
                >
                  <Send />
                  {t("Отправить запрос", "Send request")}
                </button>
              </div>
            </div>
          </Dialog>
        )}
      </div>
    </Dialog>
  );
}
