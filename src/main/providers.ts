import { safeStorage, ipcMain, type BrowserWindow } from "electron";
import { isPrimaryFrame } from "./ipc";
import { randomUUID, createHash } from "node:crypto";
import type { Action, Draft, Result, Usage } from "../providers/model.ts";
import { Store } from "../providers/store.ts";
import { safeError, exchange } from "../providers/network.ts";
import { Answer } from "../providers/stream.ts";
import { check, prefs } from "../providers/validate.ts";
import { allowed, review, total } from "../providers/review.ts";
import type { Selection, Output } from "../ai/model.ts";
import type { RestoreBuild, RestoreOutput } from "../ai/restoreModel.ts";
import { estimate } from "../ai/scenarios.ts";
import { scrub } from "../ai/privacy.ts";
const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export function providers(
  win: BrowserWindow,
  path: string,
  build: (s: Selection) => Promise<Output>,
  buildRestore: (s: RestoreBuild) => Promise<RestoreOutput>,
) {
  let storage: Store | undefined,
    busy = false,
    controller: AbortController | undefined;
  let pending:
    { draft: Draft; token: string; hash: string; expires: number } | undefined;
  let expire: ReturnType<typeof setTimeout> | undefined;
  const forget = () => {
    clearTimeout(expire);
    pending = undefined;
  };
  win.once("closed", () => {
    forget();
    controller?.abort("cancel");
    if (!busy) storage?.db.close();
  });
  async function run(store: Store, a: Action): Promise<Result> {
    let id: string | undefined;
    const approval = pending;
    if (a.op !== "state") forget();
    switch (a.op) {
      case "state":
        break;
      case "prefs":
        store.save(
          prefs(
            a.prefs,
            store.all().map((c) => c.id),
          ),
        );
        break;
      case "configure":
        id = await store.configure(a);
        break;
      case "remove":
        store.remove(a.id);
        break;
      case "clear":
        store.db.exec("DELETE FROM requests");
        break;
      case "delete":
        store.db.prepare("DELETE FROM requests WHERE id=?").run(a.id);
        break;
      case "star": {
        const u = store.list().find((x) => x.id === a.id);
        check(u);
        store.db
          .prepare("UPDATE requests SET meta=? WHERE id=?")
          .run(JSON.stringify({ ...u, favorite: !u.favorite }), a.id);
        break;
      }
      case "detail": {
        const row = store.db
          .prepare("SELECT answer,body FROM requests WHERE id=?")
          .get(a.id);
        return {
          text: String(row?.answer || ""),
          body: String(row?.body || ""),
        };
      }
      case "discover": {
        const c = store.get(a.id);
        allowed(store.settings(), c, [0]);
        const abort = (controller = new AbortController());
        const timer = setTimeout(() => abort.abort(), c.gen.timeout * 1000);
        try {
          c.models = await exchange(c, await store.key(c), abort.signal);
          c.checked = c.updated = Date.now();
          c.status = "connected";
          store.update(c);
        } catch (e) {
          c.status = safeError(e);
          store.update(c);
          return { error: c.status, state: await store.state() };
        } finally {
          clearTimeout(timer);
        }
        break;
      }
      case "review":
      case "send": {
        const d = a.op === "review" ? a.draft : approval?.draft;
        check(
          d &&
            (a.op === "review" ||
              (approval &&
                a.token === approval.token &&
                Date.now() < approval.expires)),
          "changed",
        );
        const abort = (controller = new AbortController());
        const source = store.get(d.id);
        const key = await store.key(source);
        check(key || ["custom", "lm", "ollama"].includes(source.kind), "key");
        const out = await (
          "restore" in d
            ? buildRestore(d.restore).then(({ task, out }) => {
                check(task.taskId === d.taskId, "changed");
                return out;
              })
            : build(d.selection)
        ).catch(() => {
          throw Error("changed");
        });
        check(!abort.signal.aborted, "cancel");
        const { info, request, c, p, price, project, isLocal } = review(
          store,
          d,
          out,
          key,
        );
        const hash = digest(info);
        if (a.op === "review") {
          const token = randomUUID();
          pending = { token, hash, draft: d, expires: Date.now() + 300000 };
          expire = setTimeout(forget, 300000);
          return { review: { ...info, token } };
        }
        check(hash === approval?.hash, "changed");
        check(!info.blocked, "budget");
        check(!info.unknown || a.acceptUnknown === true, "unknown");
        const answer = new Answer(c.protocol, "restore" in d);
        const u: Usage = {
          id: randomUUID(),
          connection: c.id,
          name: c.name,
          project,
          model: d.model,
          local: isLocal,
          time: Date.now(),
          ms: 0,
          status: "running",
          estimatedIn: info.tokens,
          price,
        };
        const body = p.saveInput ? request.body : undefined;
        store.record(u, body);
        const timer = setTimeout(() => abort.abort(), c.gen.timeout * 1000);
        try {
          await exchange(c, key, abort.signal, request, answer, (s) => {
            if (!win.isDestroyed())
              win.webContents.send("provider-stream", a.token, s);
          });
          check(
            !abort.signal.aborted,
            abort.signal.reason === "cancel" ? "cancel" : "timeout",
          );
          u.status = answer.incomplete ? "interrupted" : "ok";
        } catch (e) {
          u.status = safeError(e);
        } finally {
          clearTimeout(timer);
        }
        const text = answer.visible(key, true);
        Object.assign(u, answer.counts);
        if (c.kind !== "router" || isLocal) delete u.actual;
        if (text) u.estimatedOut = estimate(text);
        u.ms = Date.now() - u.time;
        if (u.status === "ok" || u.actual != null || u.output != null)
          u.cost = total(u);
        if (
          [
            "auth",
            "rate",
            "offline",
            "unavailable",
            "access",
            "quota",
            "timeout",
            "server",
          ].includes(u.status)
        ) {
          c.status = u.status;
          store.update(c);
        } else if (u.status === "ok" && c.status !== "connected") {
          c.status = "connected";
          c.checked = Date.now();
          store.update(c);
        }
        store.record(u, body, p.saveOutput ? scrub(text) : undefined);
        return {
          usage: u,
          text,
          error: u.status === "ok" ? undefined : u.status,
          state: await store.state(),
        };
      }
    }
    return { state: await store.state(), id };
  }
  ipcMain.handle("providers", async (e, a: Action): Promise<Result> => {
    if (!isPrimaryFrame(win, e) || !a) return { error: "policy" };
    if (a.op === "cancel") {
      controller?.abort("cancel");
      forget();
      return {};
    }
    if (busy) return { error: "busy" };
    busy = true;
    try {
      storage ??= new Store(path, {
        available: async () =>
          (await safeStorage.isAsyncEncryptionAvailable()) &&
          (process.platform !== "linux" ||
            !["unknown", "basic_text"].includes(
              safeStorage.getSelectedStorageBackend(),
            )),
        encrypt: (s) => safeStorage.encryptStringAsync(s),
        decrypt: async (b) => (await safeStorage.decryptStringAsync(b)).result,
      });
      return await run(storage, a);
    } catch (e) {
      return { error: safeError(e, "storage") };
    } finally {
      busy = false;
      controller = undefined;
      if (win.isDestroyed()) storage?.db.close();
    }
  });
}
