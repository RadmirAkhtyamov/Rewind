import { scrub } from "../ai/privacy.ts";
import {
  editable,
  kinds,
  local,
  registry,
  type Config,
  type Prefs,
  type Tag,
  type Policy,
} from "./model.ts";
export function check(value: unknown, code = "config"): asserts value {
  if (!value) throw Error(code);
}
function number(n: number, min = 0, max = 100000000) {
  check(Number.isFinite(n) && n >= min && n <= max);
  return n;
}
export function label(s: string, len = 120) {
  check(
    typeof s === "string" &&
      s.length <= len &&
      scrub(s) === s &&
      !/[\x00-\x1f]/.test(s),
  );
  return s.trim();
}
export function modelId(s: string) {
  check(typeof s === "string");
  check(
    !s ||
      (/^[a-zA-Z0-9_][a-zA-Z0-9_./:+@~-]{0,255}$/.test(s) &&
        !s.includes("..") &&
        !s.includes("//") &&
        scrub(s) === s),
  );
  return s;
}
export function config(c: Config): Config {
  const { kind, id, gen: g } = c;
  check(kinds.includes(kind));
  const [, fixed, protocol] = registry[kind];
  const raw = label(c.base, 500);
  check(
    /^https?:\/\/[^\\?#%\s@]+$/i.test(raw) && !raw.includes(".."),
    "address",
  );
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw Error("address");
  }
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  const base = url.href.replace(/\/+$/, "");
  check(
    url.protocol === "https:" || (url.protocol === "http:" && local(base)),
    "address",
  );
  check(editable(kind) || fixed === base, "address");
  check(
    kind === "custom"
      ? ["responses", "chat", "messages", "gemini", "ollama"].includes(
          c.protocol,
        )
      : protocol === c.protocol,
  );
  check(
    label(c.name) &&
      (!g.effort || ["low", "medium", "high"].includes(g.effort)),
  );
  return {
    id,
    kind,
    name: label(c.name),
    base,
    protocol: c.protocol,
    enabled: c.enabled === true,
    model: modelId(c.model),
    options: ["stream", "temperature", "top_p", "reasoning_effort"].filter(
      (k) => c.options.includes(k),
    ),
    context: Math.floor(number(c.context)),
    max: Math.floor(number(c.max)),
    gen: {
      profile: number(g.profile, 0, 4),
      budget: Math.floor(number(g.budget, 128)),
      timeout: number(g.timeout, 1, 1800),
      limit: Math.floor(number(g.limit, 1, 1000000)),
      stream: g.stream === true,
      temperature:
        g.temperature == null ? undefined : number(g.temperature, 0, 1),
      top: g.top == null ? undefined : number(g.top, 0.01, 1),
      effort: g.effort || undefined,
    },
  };
}
function map<T>(m: Record<number, T>, clean: (v: T) => T) {
  return Object.fromEntries(
    Object.entries(m).map(([k, v]) => {
      check(/^\d+$/.test(k));
      return [k, clean(v)];
    }),
  );
}
function policy(p: Policy) {
  check(["off", "local", "network"].includes(p));
  return p;
}
export function prefs(p: Prefs, ids: string[]): Prefs {
  const id = (s: string) => {
    check(s === "" || ids.includes(s));
    return s;
  };
  const tags: Record<string, Tag> = {};
  for (const [k, v] of Object.entries(p.tags)) {
    const [a, b] = JSON.parse(k);
    check(JSON.stringify([id(a), modelId(b)]) === k);
    tags[k] = {
      favorite: v.favorite === true,
      alias: label(v.alias || ""),
      price: v.price
        ? {
            source: "manual",
            date: number(v.price.date, 1, Date.now() + 60000),
            input: number(v.price.input),
            output: number(v.price.output),
          }
        : undefined,
    };
  }
  return {
    active: id(p.active),
    policy: policy(p.policy),
    policies: map(p.policies, policy),
    choices: map(p.choices, (v) => ({ id: id(v.id), model: modelId(v.model) })),
    projects: map(p.projects, (v) => number(v)),
    tags,
    saveInput: p.saveInput === true,
    saveOutput: p.saveOutput === true,
    hard: p.hard !== false,
    days: number(p.days, 1, 3650),
    bytes: number(p.bytes, 1, 8000000),
    output: number(p.output, 1, 1000000),
    daily: number(p.daily),
    monthly: number(p.monthly),
    per: number(p.per),
  };
}
