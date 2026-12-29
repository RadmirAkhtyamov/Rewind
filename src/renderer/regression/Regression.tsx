import { useEffect, useState } from "react";
import {
  Circle,
  Play,
  Square,
  Camera,
  MousePointer2,
  ExternalLink,
} from "lucide-react";
import {
  captureProfile,
  type Reason,
  type RegressionState,
  type Report,
  type ReportEntry,
  type Scenario,
} from "../../regression";
import type { Config, Device } from "../../visual";
import { problem, type T } from "../ui";
import { StepLabel, ReportView } from "./Report";
import { outcomeLabel, profileLabel, reasonLabel } from "./labels";
import "./regression.css";

const api = window.ark;
function errorLabel(error: unknown, t: T) {
  const reason = /Error: ([a-zA-Z]+)$/.exec(String(error))?.[1] as
    Reason | undefined;
  if (
    reason &&
    reason in
      {
        missing: 1,
        ambiguous: 1,
        hidden: 1,
        covered: 1,
        route: 1,
        offline: 1,
        origin: 1,
        originChanged: 1,
        timeout: 1,
        baseline: 1,
        profile: 1,
        capture: 1,
        limit: 1,
        target: 1,
        session: 1,
        storage: 1,
      }
  )
    return reasonLabel(reason, t);
  return problem(error, t);
}
export function Regression({
  id: project,
  t,
  lang,
  configure,
}: {
  id: number;
  t: T;
  lang: "ru" | "en";
  configure: () => void;
}) {
  const [config, setConfig] = useState<Config>();
  const [state, setState] = useState<RegressionState>({ mode: "idle" });
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [selected, select] = useState(0);
  const [entries, setEntries] = useState<ReportEntry[]>([]);
  const [reportId, selectReport] = useState(0);
  const [report, setReport] = useState<Report>();
  const [route, setRoute] = useState("/");
  const [device, setDevice] = useState<Device>("Laptop");
  const [nextRoute, setNextRoute] = useState("/");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const scenario = scenarios.find(({ id }) => id === selected);
  const ready = state.mode === "idle" && !busy;
  function notice(error: unknown) {
    setError(errorLabel(error, t));
  }
  useEffect(() => {
    let active = true;
    api
      .run({ op: "visual", id: project })
      .then(({ config }) => {
        if (!active) return;
        setConfig(config);
        setRoute(config.routes[0]);
        setDevice(config.devices[0]);
      })
      .catch((error) => {
        if (active) notice(error);
      });
    api
      .regression({ op: "list", project })
      .then((items) => {
        if (!active) return;
        setScenarios(items);
        select(items[0]?.id ?? 0);
      })
      .catch((error) => {
        if (active) notice(error);
      });
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const status = await api.regression({ op: "state", project });
        if (active) setState(status);
      } catch (error) {
        if (active) notice(error);
      } finally {
        if (active) timer = setTimeout(poll, 250);
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [project]);
  useEffect(() => {
    let active = true;
    setEntries([]);
    selectReport(0);
    if (selected)
      api
        .regression({ op: "reports", project, scenario: selected })
        .then((items) => {
          if (!active) return;
          setEntries(items);
          selectReport(items[0]?.id ?? 0);
        })
        .catch((error) => {
          if (active) notice(error);
        });
    return () => {
      active = false;
    };
  }, [project, selected, state.report]);
  useEffect(() => {
    let active = true;
    setReport(undefined);
    if (reportId)
      api
        .regression({ op: "report", project, report: reportId })
        .then((report) => {
          if (active) setReport(report);
        })
        .catch((error) => {
          if (active) notice(error);
        });
    return () => {
      active = false;
    };
  }, [project, reportId]);
  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await action();
      setState(await api.regression({ op: "state", project }));
    } catch (error) {
      notice(error);
    } finally {
      setBusy(false);
    }
  }
  function stop() {
    void act(() => api.regression({ op: "stop", project }));
  }
  const recording = state.mode === "recording";
  const review = state.mode === "review";
  const running = state.mode === "running";
  return (
    <section className="regression">
      <header className="regHeader">
        <h1>{t("Регрессия", "Regression")}</h1>
      </header>
      {(error || state.reason) && (
        <p className="notice" role="alert">
          {error || reasonLabel(state.reason!, t)}
        </p>
      )}
      {message && (
        <p className="regMessage" role="status">
          {message}
        </p>
      )}
      <div className="regGrid">
        <section className="regPanel regControls" aria-labelledby="reg-record">
          <h2 id="reg-record">{t("Запись сценария", "Record scenario")}</h2>
          {recording || review ? (
            <>
              {recording ? (
                <>
                  <p role="status">
                    {state.pending === "visible"
                      ? t(
                          "Выберите элемент в окне записи.",
                          "Select an element in the recording window.",
                        )
                      : state.pending === "capture"
                        ? t(
                            "Захватывается контрольный кадр…",
                            "Capturing checkpoint…",
                          )
                        : state.pending === "open"
                          ? t("Открывается маршрут…", "Opening route…")
                          : t("Запись идёт", "Recording")}
                  </p>
                  <div className="regActions">
                    <button
                      onClick={() =>
                        void api
                          .regression({ op: "focus", project })
                          .catch(notice)
                      }
                    >
                      <ExternalLink />
                      {t("Окно записи", "Recording window")}
                    </button>
                    <button onClick={stop}>
                      <Square />
                      {t("Остановить запись", "Stop recording")}
                    </button>
                  </div>
                  <div className="regActions">
                    <button
                      disabled={busy || !!state.pending}
                      onClick={() =>
                        void act(() =>
                          api.regression({ op: "visible", project }),
                        )
                      }
                    >
                      <MousePointer2 />
                      {t("Добавить проверку видимости", "Add visibility check")}
                    </button>
                    <button
                      disabled={busy || !!state.pending}
                      onClick={() =>
                        void act(() =>
                          api.regression({ op: "capture", project }),
                        )
                      }
                    >
                      <Camera />
                      {t("Добавить контрольный снимок", "Add checkpoint")}
                    </button>
                  </div>
                  <form
                    className="regActions"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void act(() =>
                        api.regression({
                          op: "open",
                          project,
                          route: nextRoute,
                        }),
                      );
                    }}
                  >
                    <label>
                      {t("Путь перехода", "Route path")}
                      <input
                        value={nextRoute}
                        maxLength={512}
                        onChange={(event) => setNextRoute(event.target.value)}
                      />
                    </label>
                    <button disabled={busy || !!state.pending || !nextRoute}>
                      {t("Перейти", "Navigate")}
                    </button>
                  </form>
                </>
              ) : (
                <form
                  className="regActions"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void act(async () => {
                      const saved = await api.regression({
                        op: "save",
                        project,
                        name,
                      });
                      setScenarios((items) => [saved, ...items]);
                      select(saved.id);
                      setName("");
                    });
                  }}
                >
                  <label>
                    {t("Название сценария", "Scenario name")}
                    <input
                      value={name}
                      maxLength={100}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </label>
                  <button className="primary" disabled={busy || !name.trim()}>
                    {t("Сохранить сценарий", "Save scenario")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void act(() => api.regression({ op: "discard", project }))
                    }
                  >
                    {t("Отбросить запись", "Discard recording")}
                  </button>
                </form>
              )}
              <ol
                className="regSteps"
                aria-label={t("Записанные шаги", "Recorded steps")}
              >
                {state.steps?.map((step, index) => (
                  <li key={index}>
                    <StepLabel step={step} t={t} />
                  </li>
                ))}
              </ol>
            </>
          ) : config?.origin ? (
            <>
              <code className="regOrigin">{config.origin}</code>
              <div className="regActions">
                <label>
                  {t("Стартовый маршрут", "Start route")}
                  <select
                    value={route}
                    onChange={(event) => setRoute(event.target.value)}
                  >
                    {config.routes.map((route) => (
                      <option key={route}>{route}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Профиль захвата", "Capture profile")}
                  <select
                    value={device}
                    onChange={(event) =>
                      setDevice(event.target.value as Device)
                    }
                  >
                    {config.devices.map((device) => (
                      <option key={device} value={device}>
                        {profileLabel(captureProfile(config, device), t)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                className="primary"
                disabled={!ready}
                onClick={() =>
                  void act(() =>
                    api.regression({
                      op: "start",
                      project,
                      route,
                      device,
                      lang,
                    }),
                  )
                }
              >
                <Circle />
                {t("Начать запись", "Start recording")}
              </button>
            </>
          ) : config ? (
            <>
              <p>
                {t(
                  "Укажите адрес запущенного локального сервера в настройках Visual History.",
                  "Set the address of a running local server in Visual History settings.",
                )}
              </p>
              <button onClick={configure}>
                {t("Настроить захват", "Configure capture")}
              </button>
            </>
          ) : (
            <p role="status">…</p>
          )}
        </section>
        <section
          className="regPanel regControls"
          aria-labelledby="reg-scenarios"
        >
          <h2 id="reg-scenarios">
            {t("Сохранённые сценарии", "Saved scenarios")}
          </h2>
          {scenario ? (
            <>
              <label>
                {t("Сценарий", "Scenario")}
                <select
                  aria-label={t("Сценарий", "Scenario")}
                  value={selected}
                  disabled={!ready}
                  onChange={(event) => select(+event.target.value)}
                >
                  {scenarios.map((scenario) => (
                    <option key={scenario.id} value={scenario.id}>
                      {scenario.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="regSummary">
                <code>{scenario.origin + scenario.start}</code> ·{" "}
                {profileLabel(scenario.profile, t)} · {scenario.steps.length}{" "}
                {t("шагов", "steps")}
              </p>
              {running ? (
                <div className="regActions">
                  <button onClick={stop}>
                    <Square />
                    {t("Остановить прогон", "Stop run")}
                  </button>
                  <span role="status">
                    {t("Выполняется шаг", "Running step")}{" "}
                    {(state.index ?? 0) + 1} / {scenario.steps.length}
                  </span>
                </div>
              ) : (
                <button
                  className="primary"
                  disabled={!ready}
                  onClick={() =>
                    void act(() =>
                      api.regression({
                        op: "run",
                        project,
                        scenario: selected,
                        lang,
                      }),
                    )
                  }
                >
                  <Play />
                  {t("Повторить сценарий", "Replay scenario")}
                </button>
              )}
              {!!entries.length && (
                <label>
                  {t("Отчёт прогона", "Run report")}
                  <select
                    aria-label={t("Отчёт прогона", "Run report")}
                    value={reportId}
                    onChange={(event) => selectReport(+event.target.value)}
                  >
                    {entries.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        #{entry.id} ·{" "}
                        {new Date(entry.started).toLocaleString(
                          document.documentElement.lang,
                        )}{" "}
                        · {outcomeLabel(entry.outcome, t)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          ) : (
            <p>
              {t(
                "Сохраните запись, чтобы повторить её здесь.",
                "Save a recording to replay it here.",
              )}
            </p>
          )}
        </section>
      </div>
      {report && scenario?.id === report.scenario.id && (
        <ReportView
          key={report.id}
          report={report}
          project={project}
          baselines={scenario.steps}
          t={t}
          busy={busy || running}
          saveBaseline={(index) =>
            void act(async () => {
              await api.regression({
                op: "baseline",
                project,
                report: report.id,
                index,
              });
              setScenarios(await api.regression({ op: "list", project }));
              setMessage(t("Эталон обновлён", "Baseline updated"));
            })
          }
          exportReport={() =>
            void act(async () => {
              if (
                await api.regression({
                  op: "export",
                  project,
                  report: report.id,
                })
              )
                setMessage(t("Отчёт сохранён", "Report saved"));
            })
          }
        />
      )}
    </section>
  );
}
