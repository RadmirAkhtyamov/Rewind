import type {
  Connection,
  Prefs,
  Draft,
  Price,
  Usage,
  Review,
} from "./model.ts";
import type { Store } from "./store.ts";
import { local, policyFor, ref } from "./model.ts";
import { generate } from "./adapters.ts";
import { check } from "./validate.ts";
import type { Output } from "../ai/model.ts";
import { estimate } from "../ai/scenarios.ts";
import { mask } from "../ai/privacy.ts";
export { mask } from "../ai/privacy.ts";
export function allowed(p: Prefs, c: Connection, ids: number[]) {
  check(c.enabled, "policy");
  for (const id of ids) {
    const policy = policyFor(p, id);
    check(
      policy === "network" || (policy === "local" && local(c.base)),
      "policy",
    );
  }
}
export function cost(price: Price | undefined, input: number, output: number) {
  if (price) return (price.input * input + price.output * output) / 1e6;
}
export function budgets(
  store: Store,
  p: Prefs,
  project: number,
  amount: number | undefined,
) {
  const now = new Date(),
    day = now.setHours(0, 0, 0, 0),
    month = now.setDate(1);
  const warnings: string[] = [];
  let unknown = false,
    blocked = false;
  for (const [key, limit, since] of [
    ["per", p.per, 0],
    ["daily", p.daily, day],
    ["monthly", p.monthly, month],
    ["project", p.projects[project], month],
  ] as const) {
    if (!limit) continue;
    const row = since
      ? store.db
          .prepare(
            "SELECT coalesce(sum(cost),0) as total,count(*)-count(cost) as missing FROM spend WHERE time>=? AND (?=0 OR project=?)",
          )
          .get(since, key === "project" ? project : 0, project)
      : undefined;
    const used = Number(row?.total || 0),
      ratio = (used + (amount ?? 0)) / limit;
    if (amount == null || Number(row?.missing)) unknown = true;
    if (used >= limit || ratio > 1) blocked = true;
    if (ratio >= 0.5)
      warnings.push(
        key + " " + (ratio >= 1 ? 100 : ratio >= 0.8 ? 80 : 50) + "%",
      );
  }
  return { warnings, unknown: unknown && p.hard, blocked: blocked && p.hard };
}
export function review(store: Store, d: Draft, out: Output, key: string) {
  const restore = "restore" in d;
  const c = store.get(d.id),
    p = store.settings(),
    project = restore ? d.restore.origin.project : d.selection.to.id,
    source = restore ? project : d.selection.from.id,
    model = d.model;
  allowed(p, c, [project, source]);
  const m = c.models.find((x) => x.id === model);
  check(
    !local(c.base) ||
      c.protocol !== "ollama" ||
      !/(?:-cloud|:cloud)$/.test(model) ||
      (p.policy === "network" &&
        [project, source].every((n) => policyFor(p, n) === "network")),
    "policy",
  );
  const files = out.costs.filter((x) => !x.reason).map((x) => x.path);
  if (
    !restore &&
    d.selection.oldPath &&
    d.selection.oldPath !== files[0] &&
    (out.sections[3]?.text || out.sections[5]?.text)
  )
    files.push(d.selection.oldPath);
  check(
    files.length &&
      files.every(
        (x) =>
          !/(?:^|\/)(?:\.env(?:\.|$)|\.ssh\/|credentials(?:\.|$)|secrets?\.(?:json|ya?ml)|id_rsa)|\.(pem|pfx|key|p12)$/i.test(
            x,
          ),
      ),
    "policy",
  );
  const input = restore
    ? out.prompt
    : mask(out.prompt + (d.extra.trim() ? "\n\n" + d.extra.trim() : ""));
  const request = generate(c, model, input);
  check(!key || !JSON.stringify([request, files]).includes(key), "key");
  const bytes = Buffer.byteLength(request.body),
    tokens = estimate(input),
    max = c.gen.limit;
  check(
    bytes <= p.bytes &&
      max <= p.output &&
      max <= (c.max || Infinity) &&
      max <= (m?.max || Infinity),
    "limit",
  );
  check(
    tokens <= c.gen.budget &&
      tokens + max <= (c.context || Infinity) &&
      tokens + (c.protocol === "gemini" ? 0 : max) <= (m?.context || Infinity),
    "context",
  );
  const price = p.tags[ref(c.id, model)]?.price || m?.price;
  const isLocal =
      local(c.base) &&
      !(c.protocol === "ollama" && /(?:-cloud|:cloud)$/.test(model)),
    amount = isLocal ? undefined : cost(price, tokens, max);
  const info: Omit<Review, "token"> = {
    local: isLocal,
    url: request.url,
    body: request.body,
    name: c.name,
    model,
    files,
    masked: input.match(/\[(?:MASKED|PATH)\]/g)?.length || 0,
    bytes,
    tokens,
    estimate: amount,
    ...(isLocal
      ? { unknown: false, blocked: false, warnings: [] }
      : budgets(store, p, project, amount)),
  };
  return { info, request, c, p, price, project, isLocal };
}
export function total(u: Usage) {
  if (u.local) return undefined;
  return (
    u.actual ??
    cost(
      u.price,
      (u.input ?? u.estimatedIn) + (u.written || 0),
      u.output ?? u.estimatedOut ?? 0,
    )
  );
}
