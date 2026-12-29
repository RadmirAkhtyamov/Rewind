import type { Target } from "../regression";

export const worldName = "ark-regression";
export const binding = "__arkRegressionEvent";

// Runs in a named isolated world. The binding publishes only filtered metadata.
export function installRecorder(emit: (event: string) => void) {
  if (window !== window.top) return;
  const state = globalThis as typeof globalThis & {
    arkPickVisible?: boolean;
    arkPauseRecording?: boolean;
    arkRecorderInstalled?: boolean;
  };
  if (state.arkRecorderInstalled) return;
  state.arkRecorderInstalled = true;
  const selector = "input,textarea,select,[contenteditable]";
  const editing = (event: Event) =>
    event
      .composedPath()
      .some((part) => part instanceof Element && part.matches(selector));
  const suppress = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const type of ["beforeinput", "paste", "drop", "submit", "contextmenu"])
    addEventListener(type, suppress, true);
  for (const type of ["keydown", "keypress", "keyup"]) {
    addEventListener(
      type,
      (event) => {
        const key = event as KeyboardEvent;
        if (
          state.arkPauseRecording ||
          editing(event) ||
          key.ctrlKey ||
          key.metaKey ||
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
          ].includes(key.key)
        )
          suppress(event);
      },
      true,
    );
  }
  addEventListener("auxclick", suppress, true);
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup"])
    addEventListener(
      type,
      (event) => {
        if (state.arkPickVisible || state.arkPauseRecording) suppress(event);
      },
      true,
    );
  addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted) return;
      if (state.arkPauseRecording) {
        suppress(event);
        return;
      }
      const visible = !!state.arkPickVisible;
      if (visible) {
        state.arkPickVisible = false;
        suppress(event);
      }
      if (editing(event)) {
        suppress(event);
        if (visible) emit(JSON.stringify({ reason: "target" }));
        return;
      }
      const source = event.target;
      const marked = "[data-testid],[id]";
      const control = "button,a[href],[role=button],[role=link]";
      const el =
        source instanceof Element
          ? (!visible && source.closest(control)) || source.closest(marked)
          : null;
      if (
        visible &&
        !el?.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
        })
      ) {
        emit(JSON.stringify({ reason: "target" }));
        return;
      }
      let ambiguous = false;
      for (const attribute of ["data-testid", "id"]) {
        const value = el?.getAttribute(attribute) || "";
        if (
          !/^[a-zA-Z_-][a-zA-Z0-9_:-]{0,62}$/.test(value) ||
          /(token|password|api[-_]?key|secret|bearer|sessionid|^[\w-]{26,}$|\d{9})/i.test(
            value,
          )
        )
          continue;
        const matches = document.querySelectorAll(
          `[${attribute}="${CSS.escape(value)}"]`,
        );
        if (matches.length === 1 && matches[0] === el) {
          emit(
            JSON.stringify({
              kind: visible ? "visible" : "click",
              route: location.pathname,
              target: { attribute, value },
            }),
          );
          return;
        }
        ambiguous ||= matches.length > 1;
      }
      suppress(event);
      emit(JSON.stringify({ reason: ambiguous ? "ambiguous" : "target" }));
    },
    true,
  );
}

export function probe(target: Target, click: boolean) {
  const matches = document.querySelectorAll(
    `[${target.attribute}="${CSS.escape(target.value)}"]`,
  );
  if (!matches.length) return "missing";
  if (matches.length !== 1) return "ambiguous";
  const el = matches[0];
  if (el.closest("input,textarea,select,[contenteditable]")) return "target";
  if (
    !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
    ![...el.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0)
  )
    return "hidden";
  if (!click) return true;
  if (el.matches(":disabled") || el.closest('[aria-disabled="true"],[inert]'))
    return "hidden";
  let rect = el.getBoundingClientRect();
  if (
    rect.left < 0 ||
    rect.top < 0 ||
    rect.right > innerWidth ||
    rect.bottom > innerHeight
  ) {
    el.scrollIntoView({
      block: "center",
      inline: "center",
      behavior: "instant",
    });
    rect = el.getBoundingClientRect();
  }
  const left = Math.max(0, rect.left),
    right = Math.min(innerWidth, rect.right);
  const top = Math.max(0, rect.top),
    bottom = Math.min(innerHeight, rect.bottom);
  if (right <= left || bottom <= top) return "hidden";
  const x = (left + right) / 2,
    y = (top + bottom) / 2;
  if (!el.contains(document.elementFromPoint(x, y))) return "covered";
  return { x, y };
}

export async function settleScreenshot() {
  await document.fonts.ready;
  await Promise.all(
    [...document.images]
      .filter((img) => (img.currentSrc || img.src) && img.checkVisibility())
      .map((img) => {
        img.loading = "eager";
        return img.decode();
      }),
  );
  if ([...document.fonts].some((font) => font.status === "error")) return false;
  let previous = "";
  let stable = 0;
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 75));
    const state = [
      document.documentElement.scrollWidth,
      document.documentElement.scrollHeight,
      scrollX,
      scrollY,
      performance.getEntriesByType("resource").length,
    ].join("|");
    stable = state === previous ? stable + 1 : 0;
    if (stable >= 3 && document.fonts.status === "loaded") return true;
    previous = state;
  }
  return false;
}
