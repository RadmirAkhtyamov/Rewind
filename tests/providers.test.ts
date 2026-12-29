import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {
  fresh,
  kinds,
  defaults,
  type Connection,
} from "../src/providers/model.ts";
import { exchange } from "../src/providers/network.ts";
import { Answer } from "../src/providers/stream.ts";
import { generate } from "../src/providers/adapters.ts";
import { config } from "../src/providers/validate.ts";
import {
  review,
  cost,
  budgets,
  mask,
  allowed,
} from "../src/providers/review.ts";
import { Store } from "../src/providers/store.ts";
const model = "fixture-v1",
  content = "Север 🧭",
  usage = { prompt_tokens: 18, completion_tokens: 5 };
const native = { input_tokens: 18, output_tokens: 5 };
const payloads = {
  chat: [
    { choices: [{ message: { content } }], usage },
    [
      { choices: [{ delta: { content, reasoning_content: "hidden" } }] },
      { choices: [], usage },
      "[DONE]",
    ],
  ],
  responses: [
    {
      output: [
        { type: "message", content: [{ type: "output_text", text: content }] },
      ],
      usage: native,
    },
    [
      { type: "response.output_text.delta", delta: content },
      { type: "response.completed", response: { usage: native } },
    ],
  ],
  ollama: [
    {
      message: { content, thinking: "hidden" },
      done: true,
      prompt_eval_count: 18,
      eval_count: 5,
    },
    [
      { message: { content } },
      {
        message: { content: "" },
        done: true,
        prompt_eval_count: 18,
        eval_count: 5,
      },
    ],
  ],
  messages: [
    { content: [{ type: "text", text: content }], usage: native },
    [
      { type: "message_start", message: { usage: { input_tokens: 18 } } },
      {
        type: "content_block_delta",
        delta: { type: "text_delta", text: content },
      },
      { type: "message_delta", usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ],
  ],
  gemini: Array(2).fill({
    candidates: [
      {
        content: {
          parts: [{ thought: true, text: "hidden" }, { text: content }],
        },
        finishReason: "STOP",
      },
    ],
    usageMetadata: { promptTokenCount: 18, candidatesTokenCount: 5 },
  }),
};
for (const kind of kinds)
  test(
    "Loopback fixture · " +
      kind +
      " · discovery, generation, SSE/NDJSON, cancellation, failures",
    async () => {
      const c: Connection = {
        ...fresh(kind),
        key: "memory",
        model,
        status: "configured",
        models: [],
      };
      const protocol = c.protocol,
        secret = randomUUID();
      let mode = "",
        requests = 0;
      const server = createServer(async (req, res) => {
        requests++;
        const chunks: Buffer[] = [];
        for await (const x of req) chunks.push(x);
        const body = Buffer.concat(chunks).toString();
        assert.ok(
          [
            req.headers.authorization,
            req.headers["x-goog-api-key"],
            req.headers["x-api-key"],
          ].some((x) => x?.includes(secret)),
        );
        assert.ok(!body.includes(secret));
        if (req.method === "GET") {
          assert.equal(body, "");
          assert.ok(
            req.url?.endsWith(protocol === "ollama" ? "/api/tags" : "/models"),
          );
          res.end(
            JSON.stringify({
              data: [{ id: model }],
              models: [{ name: model }],
            }),
          );
          return;
        }
        const j = JSON.parse(body);
        assert.equal(
          j.model ?? req.url!.split("/models/")[1].split(":")[0],
          model,
        );
        assert.ok(body.includes("instruction"));
        const [full, events] = payloads[protocol];
        if (mode === "hang") return;
        if (mode === "redirect") {
          res.writeHead(307, { Location: "/next" });
          res.end();
          return;
        }
        if (+mode) {
          res.writeHead(+mode);
          res.end("context_length_exceeded");
          return;
        }
        if (mode === "bad") {
          res.end("<html>");
          return;
        }
        if (mode === "normal") {
          res.end(JSON.stringify(full));
          return;
        }
        const wire = (Array.isArray(events) ? events : [events])
          .map(
            (e) =>
              (protocol === "ollama" ? "" : "data: ") +
              (typeof e === "string" ? e : JSON.stringify(e)) +
              (protocol === "ollama" ? "\n" : "\r\n\r\n"),
          )
          .join("");
        const buf = Buffer.from(wire),
          split = buf.indexOf(Buffer.from(content)) + 1;
        res.write(buf.subarray(0, split));
        setTimeout(() => {
          if (mode === "break") {
            res.write(buf.subarray(split));
            setTimeout(() => res.destroy(), 15);
          } else res.end(buf.subarray(split));
        }, 5);
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      c.base = "http://127.0.0.1:" + address.port;
      try {
        const ac = new AbortController();
        assert.equal((await exchange(c, secret, ac.signal))[0].id, model);
        for (const name of ["normal", "stream"]) {
          mode = name;
          c.gen.stream = name === "stream";
          const a = new Answer(protocol),
            pieces: string[] = [];
          const request = generate(c, model, "instruction");
          await exchange(c, secret, ac.signal, request, a, (s) =>
            pieces.push(s),
          );
          assert.equal(a.text, content);
          assert.deepEqual(a.counts, { input: 18, output: 5 });
          if (name === "stream") assert.ok(pieces.length);
        }
        const q = generate(c, model, "instruction");
        for (const [name, error] of Object.entries({
          "401": "auth",
          "403": "access",
          "429": "rate",
          "400": "context",
          "402": "quota",
          "503": "server",
          bad: "format",
          break: "interrupted",
          redirect: "unavailable",
        })) {
          mode = name;
          const n = requests;
          await assert.rejects(
            exchange(c, secret, ac.signal, q),
            new RegExp(error),
          );
          assert.equal(requests, n + 1);
        }
        mode = "hang";
        for (const reason of ["timeout", "cancel"]) {
          const controller = new AbortController();
          setTimeout(() => controller.abort(reason), 50);
          await assert.rejects(
            exchange(c, secret, controller.signal, q),
            new RegExp(reason),
          );
        }
      } finally {
        server.closeAllConnections();
        server.close();
      }
    },
  );
test("Credential binding, no plaintext fallback and budget continuity", async () => {
  const store = new Store(":memory:", {
    available: async () => false,
    encrypt: async () => Buffer.alloc(0),
    decrypt: async () => "",
  });
  const secret = randomUUID(),
    c = fresh("lm");
  await assert.rejects(
    store.configure({ op: "configure", config: c, secret }),
    /secure/,
  );
  const id = await store.configure({
    op: "configure",
    config: c,
    secret,
    temporary: true,
  });
  assert.equal(await store.key(store.get(id)), secret);
  assert.ok(!JSON.stringify(await store.state()).includes(secret));
  await assert.rejects(
    store.configure({
      op: "configure",
      config: { ...c, id, base: "https://example.org/v1" },
    }),
    /binding/,
  );
  store.remove(id);
  assert.equal(store.all().length, 0);
  const prefs = {
    ...defaults,
    per: 2,
    daily: 1,
    monthly: 1,
    projects: { 1: 1 },
  };
  assert.equal(budgets(store, prefs, 1, undefined).unknown, true);
  store.db
    .prepare("INSERT INTO spend VALUES(?,?,?,?)")
    .run("test", Date.now(), 1, 0.8);
  store.db.exec("DELETE FROM requests");
  assert.equal(budgets(store, prefs, 1, 0.3).blocked, true);
  assert.deepEqual(budgets(store, prefs, 1, 0.01).warnings, [
    "daily 80%",
    "monthly 80%",
    "project 80%",
  ]);
  store.db.close();
});
test("Strict destination, restricted project, scrub and hidden reasoning", () => {
  for (const base of [
    "http://example.org",
    "https://user:test@example.org",
    "http://127.0.0.1.example.org",
    "ftp://localhost",
    "https://example.org?x=1",
  ])
    assert.throws(() => config({ ...fresh("custom"), base }));
  const c: Connection = {
    ...fresh("lm"),
    key: "none",
    models: [],
    status: "configured",
  };
  assert.throws(() => allowed(defaults, c, [1]), /policy/);
  assert.throws(
    () =>
      allowed(
        { ...defaults, policy: "network", policies: { 2: "off" } },
        c,
        [1, 2],
      ),
    /policy/,
  );
  assert.throws(
    () =>
      allowed(
        { ...defaults, policy: "local" },
        { ...c, base: "https://example.org" },
        [1],
      ),
    /policy/,
  );
  assert.ok(
    !mask(
      "token=privateValue\nD:\\SecretDir\\file.ts\n/opt/SecretDir/main.ts",
    ).match(/privateValue|SecretDir/),
  );
  const a = new Answer("chat");
  a.text = "safe<thin";
  assert.equal(a.visible(""), "safe");
  a.text += "k>private</think>ok";
  assert.equal(a.visible(""), "safeok");
});

test("Rebuild before approval, per-project denial, confidential paths, model and byte caps", async () => {
  const store = new Store(":memory:", {
    available: async () => false,
    encrypt: async () => Buffer.alloc(0),
    decrypt: async () => "",
  });
  const id = await store.configure({
    op: "configure",
    config: { ...fresh("custom"), base: "https://example.org/v1", model },
  });
  const d = {
    id,
    model,
    selection: {
      from: { id: 1, shot: 1 },
      to: { id: 2, shot: 3 },
      files: ["src/Orbit.tsx"],
      symbol: "",
      depth: 1,
      omit: [],
      mode: "smart" as const,
      budget: 10000,
      template: "",
      instructions: "",
      profile: "",
      en: true,
    },
    extra: "token=privateValue",
  };
  const out = {
    prompt: "initial",
    costs: [
      { path: "src/Orbit.tsx", bytes: 120, chars: 120, group: 0, reason: "" },
    ],
    sections: [],
    tokens: 12,
    masked: 0,
    breakdown: [],
    skipped: 0,
  };
  const check = () => review(store, d, out, "").info;
  assert.throws(check, /policy/);
  store.save({ ...defaults, policy: "network", policies: { 1: "local" } });
  assert.throws(check, /policy/);
  store.save({ ...defaults, policy: "network", daily: 1 });
  const original = check();
  assert.equal(original.unknown, true);
  assert.ok(!original.body.includes("privateValue"));
  out.prompt += " updated";
  assert.notEqual(check().body, original.body);
  out.costs[0].path = ".env.local";
  assert.throws(check, /policy/);
  out.costs[0].path = "src/Orbit.tsx";
  store.save({ ...defaults, policy: "network", bytes: 10 });
  assert.throws(check, /limit/);
  store.save({ ...defaults, policy: "network", output: 500 });
  assert.throws(check, /limit/);
  assert.equal(
    cost({ input: 1, output: 2, source: "manual", date: 1 }, 1000000, 500000),
    2,
  );
  store.db.close();
});
