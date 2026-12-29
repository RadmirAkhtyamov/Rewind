import { parentPort, workerData } from "node:worker_threads";
import { discover } from "./discover.ts";
import { Engine } from "./engine.ts";
import { Tracker } from "./tracker.ts";
import type { Request } from "../shared.ts";
import type { Job, Picture } from "../visual.ts";
import type { ProposalWork } from "./proposal.ts";
const engine = new Engine(workerData);
const port = parentPort!;
const update = () => port.postMessage({ update: true });
const pending = new Map<number, number>();
let manual = false;
engine.onShot = (id) => {
  const media = engine.media;
  if (!media) return;
  try {
    const job = media.job(id, manual);
    if (job) {
      pending.set(id, job.shot);
      port.postMessage({ job });
    }
  } catch {
    media.status(id, "CONFIG");
  }
};
const tracker = new Tracker(engine, update);
tracker.onChange = (id) => port.postMessage({ tree: id });
type Message = {
  seq: number;
  r: Request;
  work?: ProposalWork;
  finished?: { job: Job; pictures: Picture[]; error: string };
};
port.on("message", ({ seq, r, finished, work }: Message) => {
  const media = engine.media;
  if (finished) {
    const { job, pictures, error } = finished;
    if (!media || pending.get(job.id) !== job.shot) return;
    pending.delete(job.id);
    try {
      if (pictures.length) media.commit(job, pictures);
      media.status(
        job.id,
        error ? (pictures.length ? "partial:" : "") + error : "ready",
      );
    } catch (e) {
      media.status(
        job.id,
        ["STALE", "MEDIA_LIMIT"].find((code) => String(e).includes(code)) ??
          "MEDIA_DB",
      );
    }
    update();
    return;
  }
  if (work) {
    if (work.op === "proposal-preview") {
      // Keep parsers out of the startup path and run the actual plan synchronously.
      void import("./proposal.ts")
        .then(({ prepareProposal }) =>
          engine.restore.propose(work, prepareProposal),
        )
        .then(
          (value) => port.postMessage({ seq, value }),
          (e) => port.postMessage({ seq, error: String(e) }),
        );
      return;
    }
    try {
      if (work.op === "proposal-confirm")
        engine.restore.confirmProposal(work.token);
      else if (work.op === "proposal-dismiss")
        engine.restore.dismissProposal(work.token);
      port.postMessage({ seq });
    } catch (e) {
      port.postMessage({ seq, error: String(e) });
    } finally {
      if (work.op === "proposal-confirm") update();
    }
    return;
  }
  try {
    const previous = r.op === "settings" ? engine.settings() : undefined;
    let value;
    if (r.op === "detect") {
      void discover(engine, r.id).then(
        (value) => port.postMessage({ seq, value }),
        () => port.postMessage({ seq, error: "LOCAL" }),
      );
      return;
    }
    if (r.op === "launch") {
      Promise.resolve(engine.run(r)).then(
        (value) => port.postMessage({ seq, value }),
        () => port.postMessage({ seq, error: "EDITOR" }),
      );
      return;
    }
    if (r.op === "shoot") {
      if (!media?.config(r.id).origin) throw Error("LOCAL");
      manual = true;
      try {
        engine.capture(
          r.id,
          engine.settings().lang === "ru" ? "Снимок интерфейса" : "UI capture",
        );
      } finally {
        manual = false;
      }
    } else value = engine.run(r);
    if (r.op === "configure") {
      pending.delete(r.id);
      port.postMessage({ cancel: r.id });
    }
    if (r.op === "settings")
      tracker.sync(
        previous?.exclude !== r.value.exclude ||
          previous.delay !== r.value.delay,
      );
    if (
      ["active", "add", "archive", "removeVariant", "createVariant"].includes(
        r.op,
      )
    )
      tracker.sync();
    port.postMessage({ seq, value });
    if (
      ![
        "repo",
        "family",
        "metrics",
        "compareRefs",
        "refFile",
        "transfer",
        "visual",
        "regressionConfig",
        "frame",
        "elements",
        "binding",
        "reviewFrames",
        "plan",
        "undo",
        "inspect",
        "list",
        "history",
        "source",
        "tree",
        "read",
        "changes",
        "preview",
        "revisions",
        "verify",
        "export",
      ].includes(r.op)
    )
      update();
  } catch (e) {
    if (r.op === "apply") update();
    port.postMessage({ seq, error: String(e) });
  }
});
