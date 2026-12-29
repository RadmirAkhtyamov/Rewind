import type { Selection } from "../ai/model.ts";
import type { RestoreBuild } from "../ai/restoreModel.ts";
export const registry = {
  openai: ["OpenAI", "https://api.openai.com/v1", "responses"],
  claude: ["Anthropic Claude", "https://api.anthropic.com/v1", "messages"],
  gemini: [
    "Google Gemini",
    "https://generativelanguage.googleapis.com/v1beta",
    "gemini",
  ],
  router: ["OpenRouter", "https://openrouter.ai/api/v1", "chat"],
  deepseek: ["DeepSeek", "https://api.deepseek.com", "chat"],
  ollama: ["Ollama", "http://127.0.0.1:11434", "ollama"],
  lm: ["LM Studio", "http://127.0.0.1:1234/v1", "chat"],
  custom: ["Custom API", "", "chat"],
} as const;
export type Kind = keyof typeof registry;
export const kinds = Object.keys(registry) as Kind[];
export type Protocol = (typeof registry)[Kind][2];
export const editable = (k: Kind) => ["ollama", "lm", "custom"].includes(k);
export function local(base: string) {
  try {
    return ["127.0.0.1", "[::1]", "localhost"].includes(new URL(base).hostname);
  } catch {
    return false;
  }
}
export type Price = {
  input: number;
  output: number;
  source: "manual" | "OpenRouter";
  date: number;
};
export type Model = {
  id: string;
  name?: string;
  context?: number;
  max?: number;
  vision?: boolean;
  stream?: boolean;
  reason?: boolean;
  structured?: boolean;
  price?: Price;
  params?: string[];
  info?: string;
};
export type Generation = {
  profile: number;
  budget: number;
  limit: number;
  timeout: number;
  stream: boolean;
  temperature?: number;
  top?: number;
  effort?: string;
};
export const standard: Generation = {
  profile: 1,
  budget: 16000,
  limit: 2048,
  timeout: 120,
  stream: true,
};
export type Config = {
  id: string;
  kind: Kind;
  name: string;
  base: string;
  protocol: Protocol;
  enabled: boolean;
  model: string;
  context: number;
  max: number;
  options: string[];
  gen: Generation;
};
export type Connection = Config & {
  key: "none" | "os" | "memory";
  status: string;
  checked?: number;
  models: Model[];
  updated?: number;
};
export function fresh(kind: Kind): Config {
  const [name, base, protocol] = registry[kind];
  return {
    id: "",
    kind,
    name,
    base,
    protocol,
    enabled: true,
    model: "",
    context: 0,
    max: 0,
    options: ["stream"],
    gen: { ...standard },
  };
}
export type Tag = { favorite?: boolean; alias?: string; price?: Price };
export type Choice = { id: string; model: string };
export type Policy = "off" | "local" | "network";
export type Prefs = {
  active: string;
  policy: Policy;
  policies: Record<number, Policy>;
  choices: Record<number, Choice>;
  tags: Record<string, Tag>;
  saveInput: boolean;
  saveOutput: boolean;
  days: number;
  bytes: number;
  output: number;
  per: number;
  daily: number;
  monthly: number;
  projects: Record<number, number>;
  hard: boolean;
};
export const defaults: Prefs = {
  active: "",
  policy: "off",
  policies: {},
  choices: {},
  tags: {},
  saveInput: false,
  saveOutput: false,
  days: 30,
  bytes: 1000000,
  output: 8192,
  per: 0,
  daily: 0,
  monthly: 0,
  projects: {},
  hard: true,
};
export const ref = (id: string, model: string) => JSON.stringify([id, model]);
export const policyFor = (p: Prefs, pid: number) =>
  [p.policy, p.policies[pid]].includes("off")
    ? "off"
    : [p.policy, p.policies[pid]].includes("local")
      ? "local"
      : "network";
export function capabilities(c: Config, m?: Model) {
  const params =
    c.kind === "router"
      ? m?.params || []
      : c.kind === "custom"
        ? c.options
        : ["ollama", "lm"].includes(c.kind)
          ? ["temperature", "top_p"]
          : [];
  return {
    stream: c.kind !== "custom" || params.includes("stream"),
    temperature: params.includes("temperature"),
    top: params.includes("top_p"),
    effort:
      ["chat", "responses"].includes(c.protocol) &&
      params.includes("reasoning_effort"),
  };
}
export type Counts = {
  input?: number;
  output?: number;
  cached?: number;
  written?: number;
  reasoning?: number;
  actual?: number;
};
export type Usage = Counts & {
  id: string;
  connection: string;
  name: string;
  model: string;
  project: number;
  local: boolean;
  time: number;
  ms: number;
  estimatedIn: number;
  estimatedOut?: number;
  cost?: number;
  price?: Price;
  status: string;
  favorite?: boolean;
  hasText?: boolean;
  hasBody?: boolean;
};
export type State = {
  connections: Connection[];
  prefs: Prefs;
  secure: boolean;
  usage: Usage[];
};
export type Draft = Choice &
  (
    | { selection: Selection; extra: string }
    | { restore: RestoreBuild; taskId: string }
  );
export type Review = {
  local: boolean;
  token: string;
  body: string;
  url: string;
  name: string;
  model: string;
  files: string[];
  masked: number;
  bytes: number;
  tokens: number;
  estimate?: number;
  warnings: string[];
  unknown: boolean;
  blocked: boolean;
};
export type Action =
  | { op: "state" }
  | {
      op: "configure";
      config: Config;
      secret?: string;
      temporary?: boolean;
      forget?: boolean;
    }
  | { op: "remove" | "discover" | "delete" | "star" | "detail"; id: string }
  | { op: "prefs"; prefs: Prefs }
  | { op: "review"; draft: Draft }
  | { op: "send"; token: string; acceptUnknown: boolean }
  | { op: "cancel" | "clear" };
export type Result = {
  error?: string;
  state?: State;
  review?: Review;
  text?: string;
  body?: string;
  usage?: Usage;
  id?: string;
};
