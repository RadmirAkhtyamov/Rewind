import { useEffect, useState } from "react";
import { Download, Images } from "lucide-react";
import { sameProfile, type Report, type Step } from "../../regression";
import { Modal } from "../Modal";
import type { T } from "../ui";
import {
  durationLabel,
  outcomeLabel,
  profileLabel,
  reasonLabel,
  stepLabel,
} from "./labels";

export function StepLabel({ step, t }: { step: Step; t: T }) {
  return (
    <div className="regStepLabel">
      <strong>{stepLabel(step, t)}</strong>
      <code>
        {step.route}
        {"target" in step && ` · ${step.target.attribute}=${step.target.value}`}
      </code>
    </div>
  );
}
function Frame({
  project,
  report,
  hash,
  label,
  t,
}: {
  project: number;
  report: number;
  hash: string;
  label: string;
  t: T;
}) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true;
    let url = "";
    window.ark
      .regression({ op: "image", project, report, hash })
      .then((png) => {
        if (!active) return;
        if (png)
          url = URL.createObjectURL(
            new Blob([new Uint8Array(png)], { type: "image/png" }),
          );
        setUrl(url);
      })
      .catch(() => {
        if (active) setUrl("");
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [project, report, hash]);
  return (
    <figure>
      <figcaption>{label}</figcaption>
      {url ? (
        <img src={url} alt={label} />
      ) : (
        <span>
          {url === "" ? t("Кадр недоступен", "Frame unavailable") : "…"}
        </span>
      )}
    </figure>
  );
}
export function ReportView({
  report,
  baselines,
  project,
  t,
  busy,
  saveBaseline,
  exportReport,
}: {
  report: Report;
  baselines: Step[];
  project: number;
  t: T;
  busy: boolean;
  saveBaseline: (index: number) => void;
  exportReport: () => void;
}) {
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [confirm, setConfirm] = useState<number>();
  return (
    <section
      className="regPanel regReport"
      aria-label={t("Отчёт прогона", "Run report")}
    >
      <header className="regRow">
        <div>
          <h2>
            {report.scenario.name} · #{report.id}
          </h2>
          <p>
            {profileLabel(report.profile, t)} ·{" "}
            {durationLabel(report.duration, t)}
          </p>
        </div>
        <button disabled={busy} onClick={exportReport}>
          <Download />
          {t("Экспорт отчёта", "Export report")}
        </button>
      </header>
      <p className="regOutcome" data-outcome={report.outcome}>
        {outcomeLabel(report.outcome, t)}
      </p>
      <ol className="regSteps">
        {report.scenario.steps.map((step, index) => {
          const check = report.checks[index];
          const comparison = check.comparison;
          const liveBaseline = baselines[index];
          const canReplace =
            !!comparison &&
            !!liveBaseline &&
            liveBaseline.kind === "capture" &&
            liveBaseline.baseline === comparison.baseline &&
            comparison.current !== comparison.baseline &&
            sameProfile(report.profile, report.scenario.profile) &&
            (comparison.percent !== undefined || check.reason === "baseline");
          return (
            <li
              key={index}
              data-outcome={check.outcome}
              data-reason={check.reason}
            >
              <div className="regRow">
                <StepLabel step={step} t={t} />
                <div className="regOutcome">
                  {outcomeLabel(check.outcome, t)} ·{" "}
                  {durationLabel(check.duration, t)}
                </div>
              </div>
              {check.reason && <p>{reasonLabel(check.reason, t)}</p>}
              {comparison && (
                <>
                  <p className="regMetric">
                    {t("Различие", "Difference")}{" "}
                    {comparison.percent === undefined
                      ? "—"
                      : `${comparison.percent.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 4 })}%`}
                    {" · "}
                    {t("Порог", "Threshold")}{" "}
                    {comparison.threshold.toLocaleString(
                      document.documentElement.lang,
                    )}
                    %{" · "}
                    {t("Допуск канала", "Channel tolerance")}{" "}
                    {comparison.tolerance}/255
                  </p>
                  <div className="regRow regFrameActions">
                    <button
                      aria-expanded={!!expanded[index]}
                      onClick={() =>
                        setExpanded({ ...expanded, [index]: !expanded[index] })
                      }
                    >
                      <Images />
                      {expanded[index]
                        ? t("Скрыть кадры", "Hide frames")
                        : t("Показать кадры", "Show frames")}
                    </button>
                    {canReplace && (
                      <button disabled={busy} onClick={() => setConfirm(index)}>
                        {t("Обновить эталон", "Update baseline")}
                      </button>
                    )}
                  </div>
                  {expanded[index] && (
                    <div className="regFrames">
                      <Frame
                        project={project}
                        report={report.id}
                        hash={comparison.baseline}
                        label={t("Эталон", "Baseline")}
                        t={t}
                      />
                      <Frame
                        project={project}
                        report={report.id}
                        hash={comparison.current}
                        label={t("Текущий кадр", "Current frame")}
                        t={t}
                      />
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {confirm !== undefined && (
        <Modal
          t={t}
          heading={t("Обновление эталона", "Update baseline")}
          close={() => setConfirm(undefined)}
        >
          <div className="regConfirm">
            <p>
              {t(
                "Использовать текущий кадр как эталон этого шага для следующих прогонов?",
                "Use the current frame as this step’s baseline for future runs?",
              )}
            </p>
            <button
              className="primary"
              onClick={() => {
                saveBaseline(confirm);
                setConfirm(undefined);
              }}
            >
              {t("Подтвердить обновление", "Confirm update")}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
