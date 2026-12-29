import type { Jump } from "../../ai/model";
export const context = (detail: Jump & { project?: number } = {}) =>
  window.dispatchEvent(new CustomEvent("ark-analysis", { detail }));
