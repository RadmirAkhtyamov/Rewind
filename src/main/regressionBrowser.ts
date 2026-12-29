import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { BrowserWindow, session } from "electron";
import {
  RegressionError,
  routePath,
  stepTimeout,
  type CaptureProfile,
  type Reason,
  type Target,
} from "../regression";
import { capturePng, emulate, stableCss } from "./capturePng";
import {
  binding,
  installRecorder,
  probe,
  settleScreenshot,
  worldName,
} from "./regressionDom";

type Options = {
  parent: BrowserWindow;
  origin: string;
  profile: CaptureProfile;
  title: string;
  onStep?: (kind: "click" | "visible", target: Target, route: string) => void;
  onRoute?: (route: string) => void;
  onNotice?: (reason?: Reason) => void;
  onClose?: (reason?: Reason) => void;
  onCancel?: () => void;
};
const editableMask =
  "input,textarea,select,[contenteditable]{opacity:0!important}";
const allowedTarget = (value: unknown): value is Target => {
  const target = value as Target | undefined;
  return (
    !!target &&
    ["id", "data-testid"].includes(target.attribute) &&
    typeof target.value === "string" &&
    /^[a-zA-Z_-][a-zA-Z0-9_:-]{0,62}$/.test(target.value) &&
    !/(token|password|api[-_]?key|secret|bearer|sessionid|^[\w-]{26,}$|\d{9})/i.test(
      target.value,
    )
  );
};

export class RegressionBrowser {
  private readonly partition = session.fromPartition(
    "ark-regression-" + randomUUID(),
    { cache: false },
  );
  private readonly abort = new AbortController();
  private readonly window: BrowserWindow;
  private readonly web: BrowserWindow["webContents"];
  private cleanup?: Promise<void>;
  private opening = false;
  private committed = "";
  private recordedRoute = "";
  private topFrame = "";

  constructor(private readonly options: Options) {
    const { parent, origin, profile, title } = options;
    const isolated = this.partition;
    isolated.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false),
    );
    isolated.setPermissionCheckHandler(() => false);
    isolated.setDisplayMediaRequestHandler((_request, callback) =>
      callback(null),
    );
    isolated.setSpellCheckerEnabled(false);
    isolated.on("will-download", this.download);
    isolated.webRequest.onBeforeRequest((request, callback) => {
      const allowed =
        this.sameOrigin(request.url) || request.url === "about:blank";
      callback({ cancel: !allowed });
      if (!allowed && request.resourceType === "mainFrame") this.fail("origin");
    });
    isolated.webRequest.onHeadersReceived((request, callback) =>
      callback({
        responseHeaders: {
          ...request.responseHeaders,
          // A separate CSP field preserves any policy supplied by the app.
          "content-security-policy": [
            ...Object.entries(request.responseHeaders || {})
              .filter(
                ([name]) => name.toLowerCase() === "content-security-policy",
              )
              .flatMap(([, values]) => values),
            `default-src ${origin} data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src ${origin}; form-action 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'; base-uri ${origin}`,
          ],
          "x-dns-prefetch-control": ["off"],
        },
      }),
    );
    this.window = new BrowserWindow({
      parent: options.onStep ? parent : undefined,
      show: false,
      skipTaskbar: true,
      autoHideMenuBar: true,
      useContentSize: true,
      title,
      width: profile.width,
      height: profile.height,
      webPreferences: {
        session: isolated,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        backgroundThrottling: false,
        disableDialogs: true,
        disableHtmlFullscreenWindowResize: true,
        spellcheck: false,
        devTools: false,
      },
    });
    const web = (this.web = this.window.webContents);
    this.window.removeMenu();
    this.window.on("page-title-updated", (event) => event.preventDefault());
    this.window.on("close", (event) => {
      event.preventDefault();
      this.options.onCancel?.();
      this.fail("session");
    });
    web.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
    if (options.onStep) {
      web.on("before-input-event", (event, input) => {
        if (
          this.opening ||
          input.control ||
          input.meta ||
          ![
            "Tab",
            "Enter",
            " ",
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "Home",
            "End",
            "PageUp",
            "PageDown",
            "Escape",
          ].includes(input.key)
        )
          event.preventDefault();
      });
      web.on("before-mouse-event", (event) => {
        if (this.opening) event.preventDefault();
      });
      web.on("did-finish-load", () => {
        if (!this.opening && this.committed)
          void this.recorderCommand(this.recorderSource).catch(() =>
            this.fail("session"),
          );
      });
    }
    web.setWindowOpenHandler(({ url }) => {
      this.fail(this.sameOrigin(url) ? "route" : "origin");
      return { action: "deny" };
    });
    web.on("will-frame-navigate", (event) => {
      if (!event.isMainFrame || !this.navigationAllowed(event.url))
        event.preventDefault();
    });
    web.on("will-redirect", (event) => {
      if (!event.isMainFrame || !this.navigationAllowed(event.url))
        event.preventDefault();
    });
    web.on("did-navigate", (_event, url, code) => {
      if (url === "about:blank") return;
      if (code < 200 || code >= 400) this.fail("offline");
      else this.arrive(url);
    });
    web.on("did-navigate-in-page", (_event, url, main) => {
      if (main) this.arrive(url);
    });
    web.on("did-fail-load", (_event, code, _message, _url, main) => {
      if (main && code !== -3) this.fail("offline");
    });
    web.on("render-process-gone", () => this.fail("session"));
    web.on("login", (event) => {
      event.preventDefault();
      this.fail("offline");
    });
  }

  private readonly download = (event: Electron.Event) => event.preventDefault();

  private sameOrigin(value: string) {
    try {
      const url = new URL(value);
      return (
        url.protocol === "http:" &&
        url.origin === this.options.origin &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }
  private path(value: string) {
    if (!this.sameOrigin(value)) throw new RegressionError("origin");
    const url = new URL(value);
    if (url.href !== url.origin + url.pathname)
      throw new RegressionError("route");
    return routePath(url.pathname);
  }
  private navigationAllowed(value: string) {
    try {
      this.path(value);
      return true;
    } catch (error) {
      this.fail(reasonOf(error));
      return false;
    }
  }
  private arrive(url: string) {
    if (url === "about:blank" || !this.navigationAllowed(url)) return;
    this.committed = this.path(url);
  }
  private recordArrival(url: string) {
    if (url === "about:blank" || !this.navigationAllowed(url)) return;
    const route = this.path(url);
    if (!this.opening && route !== this.recordedRoute)
      this.options.onRoute?.(route);
    this.recordedRoute = route;
  }
  private fail(reason: Reason) {
    if (this.abort.signal.aborted) return;
    // Let Chromium finish dispatching the current navigation/request event first.
    this.abort.abort(new RegressionError(reason));
    queueMicrotask(() => {
      void this.close();
      this.options.onClose?.(reason);
    });
  }
  async close() {
    if (this.cleanup) return this.cleanup;
    this.abort.abort(new RegressionError("session"));
    const isolated = this.partition;
    isolated.webRequest.onBeforeRequest((_request, callback) =>
      callback({ cancel: true }),
    );
    isolated.webRequest.onHeadersReceived(null);
    if (!this.window.isDestroyed()) this.window.destroy();
    isolated.removeListener("will-download", this.download);
    this.cleanup = Promise.allSettled([
      isolated.closeAllConnections(),
      isolated.clearStorageData(),
      isolated.clearCache(),
    ]).then(() => undefined);
    return this.cleanup;
  }
  focus() {
    if (!this.window.isDestroyed() && this.options.onStep) {
      this.window.show();
      this.window.focus();
    }
  }
  get route() {
    this.abort.signal.throwIfAborted();
    return this.path(this.web.getURL());
  }
  private evaluate<T>(expression: string): Promise<T> {
    return this.web.executeJavaScriptInIsolatedWorld(997, [
      { code: expression },
    ]);
  }
  private send(name: string, args?: Record<string, unknown>) {
    this.abort.signal.throwIfAborted();
    return this.web.debugger.sendCommand(name, args);
  }
  private async within<T>(
    action: () => Promise<T>,
    expired: () => Reason = () => "timeout",
  ) {
    const signal = this.abort.signal;
    signal.throwIfAborted();
    let timer: NodeJS.Timeout | undefined;
    let cancel: () => void = () => {};
    try {
      return await Promise.race([
        new Promise<never>((_, reject) => {
          cancel = () => reject(signal.reason);
          signal.addEventListener("abort", cancel, { once: true });
          timer = setTimeout(
            () => reject(new RegressionError(expired())),
            stepTimeout,
          );
        }),
        action(),
      ]);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
  }
  async start(route: string) {
    await this.within(async () => {
      await this.partition.setProxy({ mode: "direct" });
      await this.window.loadURL("about:blank");
      const { profile } = this.options;
      await emulate(
        this.web,
        profile,
        ["Mobile", "Tablet"].includes(profile.device),
      );
      await this.send("Emulation.setFocusEmulationEnabled", { enabled: true });
      await this.send("Page.enable");
      // Prevent the document from creating a peer connection outside HTTP.
      // Frames and workers are disabled by the response policy.
      await this.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `for (const name of ["RTCPeerConnection","webkitRTCPeerConnection"]) {
          Object.defineProperty(globalThis, name, { value: undefined, configurable: false });
        }`,
      });
      if (!this.options.onStep) return;
      await this.send("Runtime.enable");
      await this.send("Runtime.addBinding", {
        name: binding,
        executionContextName: worldName,
      });
      this.web.debugger.on("message", (_event, method, params) => {
        if (this.abort.signal.aborted) return;
        // Keep the click binding and navigation on the same CDP event stream.
        if (method === "Page.frameNavigated" && !params.frame.parentId) {
          this.topFrame = params.frame.id;
          this.recordArrival(
            params.frame.url + (params.frame.urlFragment || ""),
          );
          return;
        }
        if (
          method === "Page.navigatedWithinDocument" &&
          params.frameId === this.topFrame
        ) {
          this.recordArrival(params.url);
          return;
        }
        if (
          method !== "Runtime.bindingCalled" ||
          params.name !== binding ||
          typeof params.payload !== "string" ||
          params.payload.length > 750 ||
          this.opening
        )
          return;
        const event = JSON.parse(params.payload);
        if (event.reason === "target" || event.reason === "ambiguous") {
          this.options.onNotice?.(event.reason);
        } else if (
          ["click", "visible"].includes(event.kind) &&
          allowedTarget(event.target)
        ) {
          try {
            this.options.onStep?.(
              event.kind,
              event.target,
              routePath(event.route),
            );
          } catch (error) {
            this.fail(reasonOf(error));
          }
        }
      });
      await this.send("Page.addScriptToEvaluateOnNewDocument", {
        worldName,
        source: this.recorderSource,
      });
    });
    await this.open(route);
    if (this.options.onStep) this.focus();
    else {
      // Recording and playback use the same native Chromium compositor.
      this.window.showInactive();
      this.options.parent.moveTop();
    }
  }
  async open(route: string) {
    const wanted = this.options.origin + routePath(route);
    this.opening = true;
    try {
      await this.within(async () => {
        try {
          await this.window.loadURL(wanted);
        } catch {
          this.abort.signal.throwIfAborted();
          throw new RegressionError("offline");
        }
        if (this.web.getURL() !== wanted) throw new RegressionError("route");
        this.recordedRoute = route;
        if (this.options.onStep)
          await this.recorderCommand(this.recorderSource);
      });
    } finally {
      this.opening = false;
    }
  }
  private get recorderSource() {
    return `(${installRecorder.toString()})(payload => globalThis.${binding}(payload))`;
  }
  private async recorderCommand(expression: string) {
    const { frameTree } = await this.send("Page.getFrameTree");
    const { executionContextId } = await this.send("Page.createIsolatedWorld", {
      frameId: frameTree.frame.id,
      worldName,
    });
    const result = await this.send("Runtime.evaluate", {
      contextId: executionContextId,
      expression,
    });
    if (result.exceptionDetails) throw new RegressionError("session");
  }
  async pick() {
    await this.within(() =>
      this.recorderCommand("globalThis.arkPickVisible = true"),
    );
    this.focus();
  }
  private onRoute(route: string) {
    if (this.web.isLoadingMainFrame()) return false;
    return this.route === route;
  }
  async arriveAt(route: string) {
    await this.within(
      async () => {
        while (!this.onRoute(route))
          await wait(75, undefined, { signal: this.abort.signal });
      },
      () => "route",
    );
  }
  async check(target: Target, route: string, click: boolean) {
    if (!allowedTarget(target)) throw new RegressionError("target");
    let pending: Reason = "route";
    await this.within(
      async () => {
        while (true) {
          this.abort.signal.throwIfAborted();
          if (this.onRoute(route)) {
            let found: ReturnType<typeof probe>;
            try {
              found = await this.evaluate<ReturnType<typeof probe>>(
                `(${probe.toString()})(${JSON.stringify(target)},${click})`,
              );
            } catch {
              if (!this.onRoute(route)) continue;
              throw new RegressionError("session");
            }
            if (found === true) return;
            if (found === "ambiguous" || found === "target")
              throw new RegressionError(found);
            if (typeof found === "object" && this.onRoute(route)) {
              // Once coordinates are resolved there is exactly one dispatch attempt.
              await this.send("Input.dispatchMouseEvent", {
                type: "mousePressed",
                ...found,
                button: "left",
                clickCount: 1,
              });
              await this.send("Input.dispatchMouseEvent", {
                type: "mouseReleased",
                ...found,
                button: "left",
                clickCount: 1,
              });
              this.abort.signal.throwIfAborted();
              return;
            }
            pending = typeof found === "string" ? found : "route";
          }
          await wait(75, undefined, { signal: this.abort.signal });
        }
      },
      () => pending,
    );
  }
  async screenshot(route: string) {
    return this.within(async () => {
      while (!this.onRoute(route))
        await wait(75, undefined, { signal: this.abort.signal });
      const frame = this.web.mainFrame;
      let css: string | undefined;
      try {
        if (this.options.onStep)
          await this.recorderCommand("globalThis.arkPauseRecording = true");
        css = await this.web.insertCSS(stableCss + editableMask, {
          cssOrigin: "user",
        });
        if (!(await this.evaluate(`(${settleScreenshot.toString()})()`)))
          throw new RegressionError("capture");
        const { png } = await capturePng(this.web, this.options.profile);
        if (!this.onRoute(route) || this.web.mainFrame !== frame)
          throw new RegressionError("route");
        return png;
      } finally {
        if (!this.web.isDestroyed() && this.web.mainFrame === frame) {
          if (css) await this.web.removeInsertedCSS(css).catch(() => {});
          if (this.options.onStep)
            await this.recorderCommand(
              "globalThis.arkPauseRecording = false",
            ).catch(() => {});
        }
      }
    });
  }
}

export function reasonOf(error: unknown, fallback: Reason = "session"): Reason {
  return error instanceof RegressionError ? error.reason : fallback;
}
