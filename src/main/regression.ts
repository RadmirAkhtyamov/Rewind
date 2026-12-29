import { dialog, ipcMain, type BrowserWindow } from "electron";
import { isPrimaryFrame } from "./ipc";
import { writeFile } from "node:fs/promises";
import {
  captureProfile,
  maxImages,
  maxSteps,
  RegressionError,
  routePath,
  sameProfile,
  type Check,
  type Reason,
  type RegressionAction,
  type RegressionState,
  type Report,
  type Scenario,
} from "../regression";
import { local, type Config } from "../visual";
import { RegressionBrowser, reasonOf } from "./regressionBrowser";
import { RegressionStore, rememberPng } from "./regressionStore";

type Project = { owner: string; config: Config };
type Draft = {
  scenario: Omit<Scenario, "id">;
  images: Map<string, Buffer>;
  state: RegressionState;
};
type Recording = { owner: string; browser: RegressionBrowser; draft: Draft };
type Running = {
  owner: string;
  browser?: RegressionBrowser;
  stopped: boolean;
  state: RegressionState;
};
const functional = new Set<Reason>([
  "missing",
  "ambiguous",
  "hidden",
  "covered",
  "route",
]);

export function regression(
  win: BrowserWindow,
  file: string,
  projectConfig: (id: number) => Promise<Project>,
) {
  let storage: RegressionStore | undefined;
  let active: Recording | Running | undefined;
  const drafts = new Map<string, Draft>();
  const last = new Map<string, RegressionState>();
  const store = () => (storage ??= new RegressionStore(file));
  let closing = false;
  win.on("closed", () => {
    closing = true;
    void active?.browser?.close();
    storage?.close();
  });

  async function endRecording(recording: Recording, reason?: Reason) {
    if (active !== recording) return;
    const { owner, draft, browser } = recording;
    draft.state = {
      mode: draft.scenario.steps.length ? "review" : "idle",
      reason,
      steps: draft.scenario.steps,
    };
    if (draft.scenario.steps.length) drafts.set(owner, draft);
    else last.set(owner, draft.state);
    await browser.close();
    if (active === recording) active = undefined;
  }
  function append(recording: Recording, step: Scenario["steps"][number]) {
    if (active !== recording || recording.draft.state.mode !== "recording")
      return;
    const { scenario, state } = recording.draft;
    if (scenario.steps.length >= maxSteps) {
      void endRecording(recording, "limit");
      return;
    }
    scenario.steps.push(step);
    state.reason = undefined;
  }
  async function record(
    a: Extract<RegressionAction, { op: "start" }>,
    { owner, config }: Project,
  ) {
    if (active || drafts.has(owner)) throw new RegressionError("session");
    const origin = local(config.origin);
    const start = routePath(a.route);
    if (!config.routes.includes(start) || !config.devices.includes(a.device))
      throw new RegressionError("profile");
    const profile = captureProfile(config, a.device);
    const draft: Draft = {
      scenario: {
        version: 1,
        project: a.project,
        origin,
        start,
        profile,
        name: "",
        steps: [],
      },
      images: new Map(),
      state: { mode: "recording", pending: "open" },
    };
    draft.state.steps = draft.scenario.steps;
    const browser = new RegressionBrowser({
      parent: win,
      origin,
      profile,
      title:
        a.lang === "ru" ? "Rewind · Запись сценария" : "Rewind · Recording",
      onStep: (kind, target, route) => {
        if (draft.state.pending && draft.state.pending !== "visible") return;
        if (!route) return;
        draft.state.pending = undefined;
        append(recording, { kind, target, route });
      },
      onRoute: (route) => {
        if (draft.state.pending === "visible") draft.state.pending = undefined;
        append(recording, { kind: "arrive", route });
      },
      onNotice: (reason) => {
        if (draft.state.pending === "visible") draft.state.pending = undefined;
        draft.state.reason = reason;
      },
      onClose: (reason) => {
        void endRecording(recording, reason);
      },
    });
    const recording: Recording = { owner, draft, browser };
    active = recording;
    last.delete(owner);
    try {
      await browser.start(start);
      append(recording, { kind: "open", route: start });
      draft.state.pending = undefined;
    } catch (error) {
      await endRecording(recording, reasonOf(error));
    }
  }
  function currentRecord(owner: string) {
    if (
      !active ||
      active.owner !== owner ||
      !("draft" in active) ||
      active.draft.state.mode !== "recording" ||
      active.draft.state.pending
    )
      throw new RegressionError("session");
    return active;
  }
  async function recordAction(
    owner: string,
    a: Extract<RegressionAction, { op: "open" }> | "visible" | "capture",
  ) {
    const recording = currentRecord(owner);
    const { browser, draft } = recording;
    const { state, scenario, images } = draft;
    const operation = typeof a === "string" ? a : a.op;
    if (
      operation === "capture" &&
      scenario.steps.filter((step) => step.kind === "capture").length >=
        maxImages
    )
      throw new RegressionError("limit");
    state.pending = operation;
    state.reason = undefined;
    try {
      if (a === "visible") {
        await browser.pick();
        return;
      }
      if (a === "capture") {
        const route = browser.route;
        const png = await browser.screenshot(route);
        if (active === recording && state.mode === "recording")
          append(recording, {
            kind: "capture",
            route,
            baseline: rememberPng(images, png),
          });
      } else {
        const route = routePath(a.route);
        await browser.open(route);
        append(recording, { kind: "open", route });
      }
    } catch (error) {
      const reason = reasonOf(
        error,
        operation === "capture" ? "capture" : "session",
      );
      if (reason === "timeout" || reason === "offline" || reason === "origin")
        await endRecording(recording, reason);
      else if (active === recording) state.reason = reason;
    }
    state.pending = undefined;
  }

  async function run(
    owner: string,
    config: Config,
    scenario: Scenario,
    running: Running,
    lang: "ru" | "en",
  ) {
    const profile = captureProfile(config, scenario.profile.device);
    const images = new Map<string, Buffer>();
    const report: Report = {
      version: 1,
      id: 0,
      scenario,
      profile,
      started: Date.now(),
      duration: 0,
      outcome: "passed",
      checks: [],
    };
    try {
      for (const [index, step] of scenario.steps.entries()) {
        running.state.index = index;
        const start = performance.now();
        let result: Omit<Check, "duration"> = { outcome: "passed" };
        let halt = false;
        try {
          if (running.stopped) throw new RegressionError("session");
          if (!index) {
            if (config.origin !== scenario.origin)
              throw new RegressionError("originChanged");
            running.browser = new RegressionBrowser({
              parent: win,
              origin: scenario.origin,
              profile,
              title:
                lang === "ru" ? "Rewind · Повтор сценария" : "Rewind · Replay",
              onCancel: () => {
                running.stopped = true;
              },
            });
            await running.browser.start(scenario.start);
          } else {
            const browser = running.browser!;
            if (step.kind === "open") await browser.open(step.route);
            else if (step.kind === "arrive") await browser.arriveAt(step.route);
            else if (step.kind === "visible" || step.kind === "click")
              await browser.check(
                step.target,
                step.route,
                step.kind === "click",
              );
            else if (step.kind === "capture") {
              const png = await browser.screenshot(step.route);
              const current = rememberPng(images, png);
              result = store().compare(
                step.baseline,
                current,
                png,
                sameProfile(scenario.profile, profile),
              );
            }
          }
        } catch (error) {
          const reason = reasonOf(
            error,
            step.kind === "capture" ? "capture" : "session",
          );
          result = running.stopped
            ? { outcome: "stopped" }
            : {
                reason,
                outcome: functional.has(reason) ? "functional" : "unavailable",
              };
          halt = true;
        }
        report.checks.push({
          ...result,
          duration: Math.round(performance.now() - start),
        });
        if (
          halt ||
          (result.outcome === "unavailable" &&
            report.outcome !== "unavailable") ||
          (result.outcome === "visual" && report.outcome === "passed")
        )
          report.outcome = result.outcome;
        if (halt) break;
      }
    } finally {
      await running.browser?.close();
      if (active === running) active = undefined;
    }
    if (closing) return;
    for (let i = report.checks.length; i < scenario.steps.length; i++)
      report.checks.push({ outcome: "skipped", duration: 0 });
    report.duration = Date.now() - report.started;
    try {
      last.set(owner, {
        mode: "idle",
        report: store().saveReport(owner, report, images),
      });
    } catch (error) {
      last.set(owner, { mode: "idle", reason: reasonOf(error, "storage") });
    }
  }

  ipcMain.handle("regression", async (event, a: RegressionAction) => {
    if (closing || !isPrimaryFrame(win, event)) throw Error("FRAME");
    const { owner, config } = await projectConfig(a.project);
    const session = active?.owner === owner ? active : undefined;
    const draft = drafts.get(owner);
    switch (a.op) {
      case "list":
        return store().list(owner);
      case "state":
        return (
          draft?.state ??
          (session &&
            ("draft" in session ? session.draft.state : session.state)) ??
          last.get(owner) ?? { mode: "idle" }
        );
      case "start":
        return record(a, { owner, config });
      case "open":
        return recordAction(owner, a);
      case "visible":
      case "capture":
        return recordAction(owner, a.op);
      case "focus":
        session?.browser?.focus();
        return;
      case "stop":
        if (session && "draft" in session) await endRecording(session);
        else if (session?.state.mode === "running") {
          session.stopped = true;
          await session.browser?.close();
        }
        return;
      case "discard":
        drafts.delete(owner);
        last.delete(owner);
        return;
      case "save": {
        if (!draft || active?.owner === owner)
          throw new RegressionError("session");
        const name = a.name.trim();
        if (!name || name.length > 100) throw new RegressionError("session");
        const saved = store().saveScenario(
          owner,
          { ...draft.scenario, name },
          draft.images,
        );
        drafts.delete(owner);
        return saved;
      }
      case "run": {
        if (active || draft) throw new RegressionError("session");
        const scenario = store().scenario(owner, a.scenario);
        const running: Running = {
          owner,
          stopped: false,
          state: { mode: "running", index: 0 },
        };
        active = running;
        last.delete(owner);
        void run(owner, config, scenario, running, a.lang).catch(() => {
          if (active === running) active = undefined;
          if (!closing) last.set(owner, { mode: "idle", reason: "session" });
        });
        return;
      }
      case "reports":
        return store().reports(owner, a.scenario);
      case "report":
        return store().report(owner, a.report);
      case "image":
        return store().image(owner, a.report, a.hash);
      case "baseline":
        if (active) throw new RegressionError("session");
        return store().replaceBaseline(owner, a.report, a.index);
      case "export": {
        const report = store().report(owner, a.report);
        const result = await dialog.showSaveDialog(win, {
          defaultPath: `Rewind-Regression-${report.id}.json`,
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (result.canceled || !result.filePath) return false;
        if (!result.filePath.toLowerCase().endsWith(".json"))
          throw Error("PATH");
        const hashes = new Set(
          report.checks.flatMap(({ comparison }) =>
            comparison ? [comparison.baseline, comparison.current] : [],
          ),
        );
        const images = Object.fromEntries(
          [...hashes].map((hash) => [
            hash,
            store().png(hash)?.toString("base64") ?? null,
          ]),
        );
        await writeFile(
          result.filePath,
          JSON.stringify({ ...report, images }, null, 2) + "\n",
          { flag: "wx", flush: true },
        );
        return true;
      }
    }
  });
}
