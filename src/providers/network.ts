import { adapters, generate } from "./adapters.ts";
import { local, type Connection, type Model } from "./model.ts";
import { Answer, read, parse, failure } from "./stream.ts";
import { check } from "./validate.ts";
export const errors = [
  "format",
  "auth",
  "access",
  "quota",
  "rate",
  "context",
  "server",
  "model",
  "parameter",
  "interrupted",
  "offline",
  "unavailable",
  "cancel",
  "timeout",
  "limit",
  "policy",
  "key",
  "secure",
  "budget",
  "unknown",
  "config",
  "address",
  "binding",
  "busy",
  "changed",
  "storage",
];
export function safeError(e: unknown, other = "config") {
  return e instanceof Error && errors.includes(e.message) ? e.message : other;
}
export async function exchange(
  c: Connection,
  key: string,
  signal: AbortSignal,
  request?: ReturnType<typeof generate>,
  answer = new Answer(c.protocol),
  notify?: (s: string) => void,
  transport: typeof fetch = fetch,
) {
  const api = adapters[c.kind],
    headers = api.headers(c, key),
    list: Model[] = [];
  let page = "",
    last = 0;
  try {
    for (let i = 0; i < 30; i++) {
      const response = await transport(request?.url ?? api.models(c, page), {
        method: request ? "POST" : "GET",
        headers,
        redirect: "error",
        signal,
        body: request?.body,
        credentials: "omit",
      });
      if (!response.ok)
        throw Error(
          failure(response.status, (await read(response)).slice(0, 2048)),
        );
      if (request) {
        if (request.stream) {
          await read(
            response,
            (raw) => {
              answer.accept(raw, true);
              if (Date.now() - last >= 60) {
                last = Date.now();
                notify?.(answer.visible(key));
              }
            },
            c.protocol === "ollama",
          );
        } else answer.accept(await read(response), false);
        check(answer.done, answer.text ? "interrupted" : "format");
        check(answer.visible(key, true).trim(), "format");
        return list;
      }
      const raw = await read(response);
      const json = parse(raw);
      check(!json.error, "format");
      const { items, next } = api.parse(c, json);
      check(!key || !JSON.stringify([items, next]).includes(key), "format");
      list.push(...items);
      check(list.length <= 20000, "limit");
      if (!next) return list;
      page = next;
    }
    throw Error("limit");
  } catch (e) {
    throw Error(
      signal.aborted
        ? signal.reason === "cancel"
          ? "cancel"
          : "timeout"
        : safeError(
            e,
            answer.text
              ? "interrupted"
              : local(c.base)
                ? "unavailable"
                : "offline",
          ),
    );
  }
}
