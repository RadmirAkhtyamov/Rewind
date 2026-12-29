import { obj, arr, str, num, type Json } from "./adapters.ts";
import type { Counts, Protocol } from "./model.ts";
import { check } from "./validate.ts";
export function failure(status: number, body: string) {
  if (status === 401) return "auth";
  if (status === 403) return "access";
  if (
    status === 402 ||
    /insufficient_quota|quota_exceeded|insufficient.balance|billing|credit.balance/i.test(
      body,
    )
  )
    return "quota";
  if (status === 429) return "rate";
  if (status >= 500) return "server";
  if (status === 404) return "model";
  if (
    /context_length|context.window|too many tokens|prompt is too long|context length|token limit|input token count/i.test(
      body,
    )
  )
    return "context";
  if (/api.key.invalid|invalid.api.key/i.test(body)) return "auth";
  return "parameter";
}
function count(u: Counts, data: Json) {
  const cached =
    obj(data.prompt_tokens_details).cached_tokens ??
    obj(data.input_tokens_details).cached_tokens ??
    data.cache_read_input_tokens ??
    data.cachedContentTokenCount ??
    data.prompt_cache_hit_tokens;
  const fields = {
    input:
      data.input_tokens ??
      data.prompt_tokens ??
      data.promptTokenCount ??
      data.prompt_eval_count,
    output:
      data.output_tokens ??
      data.completion_tokens ??
      data.candidatesTokenCount ??
      data.eval_count,
    cached,
    written: data.cache_creation_input_tokens,
    reasoning:
      obj(data.output_tokens_details).reasoning_tokens ??
      obj(data.completion_tokens_details).reasoning_tokens ??
      data.thoughtsTokenCount,
    actual: data.cost,
  };
  for (const [key, value] of Object.entries(fields))
    if (num(value) != null) Object.assign(u, { [key]: value });
}
function messages(items: unknown) {
  return arr(items)
    .filter((x) => x.type === "text" || x.type === "output_text")
    .map((x) => str(x.text))
    .join("");
}
export function parse(raw: string) {
  try {
    return obj(JSON.parse(raw));
  } catch {
    throw Error("format");
  }
}
export class Answer {
  counts: Counts = {};
  text = "";
  done = false;
  incomplete = false;
  protocol: Protocol;
  private structured: boolean;
  constructor(protocol: Protocol, structured = false) {
    this.protocol = protocol;
    this.structured = structured;
  }
  accept(raw: string, stream: boolean) {
    if (raw === "[DONE]" && this.protocol === "chat") {
      this.done = true;
      return;
    }
    const j = parse(raw);
    if (j.error || j.type === "error" || j.type === "response.failed")
      throw Error(failure(Number(obj(j.error).code), raw.slice(0, 2048)));
    let piece = "";
    switch (this.protocol) {
      case "chat": {
        const choice = arr(j.choices)[0];
        check(Array.isArray(j.choices) || j.usage, "format");
        piece = str(obj(stream ? choice?.delta : choice?.message).content);
        if (choice?.finish_reason === "length") this.incomplete = true;
        if (
          this.structured &&
          choice?.finish_reason &&
          choice.finish_reason !== "stop"
        )
          this.incomplete = true;
        count(this.counts, obj(j.usage));
        break;
      }
      case "responses": {
        const r = stream ? obj(j.response) : j;
        if (j.type === "response.output_text.delta") piece = str(j.delta);
        if (
          !stream ||
          j.type === "response.completed" ||
          j.type === "response.incomplete"
        ) {
          this.done = true;
          this.incomplete =
            r.status === "incomplete" ||
            j.type === "response.incomplete" ||
            (this.structured && r.status !== "completed");
          if (!this.text)
            piece = arr(r.output)
              .filter((x) => x.type === "message")
              .map((x) => messages(x.content))
              .join("");
          count(this.counts, obj(r.usage));
        }
        break;
      }
      case "messages": {
        const d = obj(j.delta);
        if (!stream) piece = messages(j.content);
        else if (j.type === "content_block_delta" && d.type === "text_delta")
          piece = str(d.text);
        if (j.type === "message_stop") this.done = true;
        if ((j.stop_reason ?? d.stop_reason) === "max_tokens")
          this.incomplete = true;
        if (this.structured) {
          const stop = j.stop_reason ?? d.stop_reason;
          if (stop && stop !== "end_turn" && stop !== "stop_sequence")
            this.incomplete = true;
        }
        count(this.counts, obj(obj(j.message).usage));
        count(this.counts, obj(j.usage));
        break;
      }
      case "gemini": {
        const choice = arr(j.candidates)[0];
        piece = arr(obj(choice?.content).parts)
          .filter((x) => !x.thought)
          .map((x) => str(x.text))
          .join("");
        if (choice?.finishReason) {
          this.done = true;
          this.incomplete = choice.finishReason !== "STOP";
        }
        count(this.counts, obj(j.usageMetadata));
        break;
      }
      case "ollama": {
        piece = str(obj(j.message).content);
        this.done = j.done === true;
        this.incomplete =
          j.done_reason === "length" ||
          (this.structured && !!j.done_reason && j.done_reason !== "stop");
        count(this.counts, j);
        break;
      }
    }
    if (!stream) this.done = true;
    this.text += piece;
    check(this.text.length <= 2000000, "limit");
  }
  visible(key: string, final = false) {
    // Buffer incomplete tags and the possible prefix of an echoed credential.
    let s = this.text;
    if (!this.structured) {
      if (!final) s = s.replace(/<[^>]*$/, "");
      s = s.replace(
        /<(think|thinking|reasoning|analysis)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
        "",
      );
    }
    if (key) {
      if (!final) {
        const start = Math.max(0, s.length - key.length + 1);
        for (let i = start; i < s.length; i++)
          if (key.startsWith(s.slice(i))) {
            s = s.slice(0, i);
            break;
          }
      }
      s = s.replaceAll(key, "[MASKED]");
    }
    return s;
  }
}
export async function read(
  response: Response,
  chunk?: (raw: string) => void,
  lines = false,
) {
  check(response.body, "format");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "",
    size = 0;
  const reader = response.body.getReader();
  function consume() {
    const parts = buffer.split(lines ? /\r?\n/ : /\r?\n\r?\n/);
    buffer = parts.pop()!;
    for (const line of parts) {
      const data = lines
        ? line.trim()
        : line
            .split(/\r?\n/)
            .filter((x) => x.startsWith("data:"))
            .map((x) => x.slice(5).trimStart())
            .join("\n");
      if (data) chunk?.(data);
    }
  }
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      check(size <= 12000000, "limit");
      buffer += decoder.decode(value, { stream: true });
      if (chunk) consume();
    }
    buffer += decoder.decode();
    if (chunk) {
      buffer += "\n\n";
      consume();
    }
    return buffer;
  } catch (e) {
    if (
      e instanceof TypeError &&
      (e as NodeJS.ErrnoException).code === "ERR_ENCODING_INVALID_ENCODED_DATA"
    )
      throw Error("format");
    throw e;
  } finally {
    await reader.cancel().catch(() => {});
  }
}
