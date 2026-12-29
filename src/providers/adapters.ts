import {
  capabilities,
  type Connection,
  type Model,
  type Protocol,
  type Kind,
  editable,
} from "./model.ts";
import { check, modelId } from "./validate.ts";
import { scrub } from "../ai/privacy.ts";
export type Json = Record<string, unknown>;
export const obj = (x: unknown): Json =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {};
export const arr = (x: unknown) => (Array.isArray(x) ? x.map(obj) : []);
export const str = (s: unknown) => (typeof s === "string" ? s : "");
export const num = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined;
const dollars = (n: unknown) =>
  typeof n === "string" && n.trim() ? num(+n) : num(n);
const clean = (s: unknown) => scrub(str(s)).slice(0, 200);
function models(c: Connection, raw: Json) {
  const protocol = c.protocol;
  const list =
    protocol === "gemini" || protocol === "ollama" ? raw.models : raw.data;
  check(Array.isArray(list), "format");
  const result: Model[] = [];
  for (const m of arr(list)) {
    const id = str(m.id || m.model || m.name).replace(/^models\//, "");
    try {
      if (!modelId(id)) continue;
    } catch {
      continue;
    }
    const info: Model = {
      id,
      name: clean(m.displayName || m.display_name || m.name) || id,
    };
    if (protocol === "gemini") {
      if (
        Array.isArray(m.supportedGenerationMethods) &&
        !m.supportedGenerationMethods.includes("generateContent")
      )
        continue;
      Object.assign(info, {
        context: num(m.inputTokenLimit),
        max: num(m.outputTokenLimit),
        reason: typeof m.thinking === "boolean" ? m.thinking : undefined,
      });
    }
    if (protocol === "messages") {
      info.context = num(m.max_input_tokens);
      info.max = num(m.max_tokens);
      const caps = obj(m.capabilities);
      for (const [field, k] of [
        ["image_input", "vision"],
        ["thinking", "reason"],
        ["structured_outputs", "structured"],
      ] as const) {
        const v = obj(caps[field]).supported;
        if (typeof v === "boolean") info[k] = v;
      }
    }
    if (protocol === "ollama") {
      const d = obj(m.details);
      info.info = [d.family, d.parameter_size, d.quantization_level]
        .map(clean)
        .filter(Boolean)
        .join(" · ");
    }
    if (c.kind === "router") {
      info.context = num(m.context_length);
      info.max = num(obj(m.top_provider).max_completion_tokens);
      const modes = obj(m.architecture).input_modalities;
      if (Array.isArray(modes)) info.vision = modes.includes("image");
      if (Array.isArray(m.supported_parameters)) {
        info.params = m.supported_parameters.map(clean);
        info.reason = info.params.some((x) =>
          ["reasoning", "include_reasoning"].includes(x),
        );
        info.structured = info.params.includes("structured_outputs");
      }
      const p = obj(m.pricing),
        input = dollars(p.prompt),
        output = dollars(p.completion);
      if (input != null && output != null && !dollars(p.request))
        info.price = {
          source: "OpenRouter",
          date: Date.now(),
          input: input * 1e6,
          output: output * 1e6,
        };
    }
    result.push(info);
  }
  check(!list.length || result.length || protocol === "gemini", "format");
  return result;
}
function headers(protocol: Protocol, key: string) {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (protocol === "messages") h["anthropic-version"] = "2023-06-01";
  if (key) {
    if (protocol === "messages") h["x-api-key"] = key;
    else if (protocol === "gemini") h["x-goog-api-key"] = key;
    else h.Authorization = "Bearer " + key;
  }
  return h;
}
export function generate(c: Connection, model: string, input: string) {
  check(modelId(model), "model");
  const g = c.gen,
    flags = capabilities(
      c,
      c.models.find((m) => m.id === model),
    ),
    stream = flags.stream && g.stream;
  const options: Json = {};
  if (flags.temperature && g.temperature != null)
    options.temperature = g.temperature;
  if (flags.top && g.top != null) options.top_p = g.top;
  const effort = (flags.effort && g.effort) || undefined;
  const messages = [{ role: "user", content: input }];
  const common = {
    model,
    stream: !flags.stream && c.protocol !== "ollama" ? undefined : stream,
  };
  function request(path: string, data: Json) {
    return { url: c.base + path, body: JSON.stringify(data), stream };
  }
  switch (c.protocol) {
    case "responses":
      return request("/responses", {
        ...common,
        input,
        store: false,
        max_output_tokens: g.limit,
        ...options,
        reasoning: effort ? { effort } : undefined,
      });
    case "messages":
      return request("/messages", {
        ...common,
        messages,
        max_tokens: g.limit,
        ...options,
      });
    case "gemini":
      return request(
        "/models/" +
          encodeURIComponent(model) +
          ":" +
          (stream ? "streamGenerateContent?alt=sse" : "generateContent"),
        {
          contents: [{ role: "user", parts: [{ text: input }] }],
          generationConfig: {
            maxOutputTokens: g.limit,
            temperature: options.temperature,
            topP: options.top_p,
          },
        },
      );
    case "ollama":
      return request("/api/chat", {
        ...common,
        messages,
        options: { num_predict: g.limit, ...options },
      });
    case "chat":
      return request("/chat/completions", {
        ...common,
        messages,
        max_tokens: g.limit,
        ...options,
        reasoning_effort: effort,
      });
  }
}
function adapter(kind: Kind) {
  return {
    kind,
    headers(c: Connection, key: string) {
      check(key || editable(kind), "key");
      return headers(c.protocol, key);
    },
    models(c: Connection, page = "") {
      const suffix = c.protocol === "ollama" ? "/api/tags" : "/models";
      return (
        c.base +
        suffix +
        (page
          ? "?" +
            (c.protocol === "gemini" ? "pageToken" : "after_id") +
            "=" +
            encodeURIComponent(page)
          : "")
      );
    },
    parse(c: Connection, data: Json) {
      const next =
        c.protocol === "gemini"
          ? str(data.nextPageToken)
          : c.protocol === "messages" && data.has_more
            ? str(data.last_id)
            : "";
      return { items: models(c, data), next };
    },
    generate,
  };
}
export const adapters = {
  openai: adapter("openai"),
  claude: adapter("claude"),
  gemini: adapter("gemini"),
  router: adapter("router"),
  deepseek: adapter("deepseek"),
  ollama: adapter("ollama"),
  lm: adapter("lm"),
  custom: adapter("custom"),
};
