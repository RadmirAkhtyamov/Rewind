import type { Layout, ElementInfo, Rect } from "../picker/model.ts";
// Serialized into an isolated Chromium world. Keep all helpers local.
export function collect(width: number, height: number, ox: number, oy: number) {
  const nodes: ElementInfo[] = [];
  const state: Layout = {
    version: 1,
    width,
    height,
    viewport: [innerWidth, innerHeight],
    scroll: [scrollX, scrollY],
    origin: [ox, oy],
    dpr: devicePixelRatio,
    truncated: false,
    nodes,
  };
  const safe = (s: string) =>
    /^[a-zA-Z_-][a-zA-Z0-9_:./%-]{0,62}$/.test(s) &&
    !/(token|password|api[-_]?key|secret|bearer|sessionid|^[\w-]{26,}$|\d{9})/i.test(
      s,
    )
      ? s
      : "";
  const roles: Record<string, string> = {
    aside: "complementary",
    main: "main",
    article: "article",
    nav: "navigation",
    a: "link",
    button: "button",
    ul: "list",
    li: "listitem",
    img: "img",
    dialog: "dialog",
    form: "form",
    textarea: "textbox",
    select: "combobox",
    header: "banner",
    footer: "contentinfo",
  };
  const rect = (x: number, y: number, w: number, h: number) => ({
    x,
    y,
    width: w,
    height: h,
  });
  const clip = (b: Rect, c: Rect) => {
    const x = Math.max(b.x, c.x),
      y = Math.max(b.y, c.y);
    return rect(
      x,
      y,
      Math.min(b.x + b.width, c.x + c.width) - x,
      Math.min(b.y + b.height, c.y + c.height) - y,
    );
  };
  const box = (r: DOMRect) =>
    rect(r.x + scrollX - ox, r.y + scrollY - oy, r.width, r.height);
  let budget = 0,
    visited = 0;
  function walk(
    el: Element,
    parent: number,
    nth: number,
    limit: Rect,
    z: number,
    depth: number,
  ) {
    if (
      ++visited > 50000 ||
      depth > 128 ||
      nodes.length >= 15000 ||
      budget > 4500000
    ) {
      state.truncated = true;
      return;
    }
    const tag = safe(el.localName.toLowerCase()) || "element";
    if (
      [
        "script",
        "style",
        "head",
        "noscript",
        "template",
        "defs",
        "option",
      ].includes(tag)
    )
      return;
    const css = getComputedStyle(el);
    if (
      css.display === "none" ||
      Number(css.opacity) === 0 ||
      css.contentVisibility === "hidden"
    )
      return;
    if (css.position === "fixed") limit = rect(0, 0, width, height);
    const b = box(el.getBoundingClientRect());
    z += Number(css.zIndex) || 0;
    const rects: Rect[] = [];
    if (css.visibility === "visible" && b.width > 0 && b.height > 0) {
      const parts = el.getClientRects();
      for (let i = 0; i < Math.min(parts.length, 12); i++) {
        const r = clip(box(parts[i]), limit);
        if (r.width > 0 && r.height > 0) rects.push(r);
      }
    }
    if (rects.length) {
      const attr = (k: string) => safe(el.getAttribute(k) || "");
      const src = (
        el.getAttribute("data-ark-source") ||
        el.getAttribute("data-source") ||
        ""
      ).slice(0, 240);
      const classes: string[] = [];
      for (let i = 0; i < Math.min(16, el.classList.length); i++) {
        const cls = safe(el.classList[i]);
        if (cls) classes.push(cls);
      }
      const item: ElementInfo = {
        id: nodes.length + 1,
        parent,
        nth,
        tag,
        role: attr("role") || (Object.hasOwn(roles, tag) ? roles[tag] : ""),
        ident: attr("id"),
        classes,
        box: b,
        rects,
        z,
        hint: attr("data-component") || attr("data-ark-component"),
        source:
          /^(?:[\w-]+\/)*[\w.-]+\.(?:[jt]sx?|html?):[1-9]\d{0,6}(?::\d{1,7})?$/.test(
            src,
          ) && !/(secret|password|token|key=)/i.test(src)
            ? src
            : "",
      };
      budget +=
        190 +
        rects.length * 82 +
        classes.join(" ").length +
        item.source.length +
        item.ident.length;
      nodes.push(item);
      parent = item.id;
    }
    if (
      el !== document.documentElement &&
      el !== document.body &&
      css.display !== "contents"
    ) {
      const x = css.overflowX !== "visible",
        y = css.overflowY !== "visible";
      if (x || y)
        limit = clip(
          limit,
          rect(
            x ? b.x : 0,
            y ? b.y : 0,
            x ? b.width : width,
            y ? b.height : height,
          ),
        );
    }
    let index = 0;
    for (
      let child = el.firstElementChild;
      child;
      child = child.nextElementSibling
    ) {
      walk(child, parent, ++index, limit, z, depth + 1);
      if (visited > 50000 || budget > 4500000 || nodes.length >= 15000) {
        state.truncated = true;
        break;
      }
    }
  }
  walk(document.documentElement, 0, 1, rect(0, 0, width, height), 0, 0);
  return JSON.stringify(state);
}
