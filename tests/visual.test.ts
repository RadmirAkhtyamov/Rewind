import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { difference } from "../src/pixels.ts";
import { defaults, validated, type Visual } from "../src/visual.ts";
import { Engine } from "../src/main/engine.ts";

const config = {
  ...defaults,
  auto: true,
  origin: "http://localhost:5173",
  quota: 1,
};
test("Capture accepts loopback HTTP only and bounded same-origin routes and profiles", () => {
  for (const origin of [
    "https://localhost",
    "http://localhost.example.com",
    "http://127.0.0.1:12@test.org",
    "http://localhost/route",
    "http://user:pass@localhost",
    "file:///tmp",
    "http://0.0.0.0",
  ])
    assert.throws(() => validated({ ...config, origin }));
  for (const route of [
    "http://localhost",
    "//other",
    "/\\evil",
    "/\t/other",
    "other",
  ])
    assert.throws(() => validated({ ...config, routes: [route] }));
  for (const fields of [
    { delay: -1 },
    { width: 0 },
    { quota: 0 },
    { scale: 99 },
    { devices: [] },
    { routes: Array(11).fill("/") },
  ])
    assert.throws(() => validated({ ...config, ...fields }));
  const ok = validated({
    ...config,
    origin: "http://[::1]:8080/",
    routes: ["/", "/", "/каталог"],
  });
  assert.equal(ok.origin, "http://[::1]:8080");
  assert.deepEqual(ok.routes, ["/", "/каталог"]);
});
test("Pixel Diff counts changed RGBA pixels once and respects the threshold boundary", () => {
  const a = new Uint8ClampedArray(16);
  const b = Uint8ClampedArray.from([
    0, 8, 0, 0, 0, 0, 9, 0, 240, 220, 210, 0, 0, 0, 0, 1,
  ]);
  const d = difference(a, b, 8);
  assert.equal(d.count, 2);
  assert.equal(d.percent, 50);
  assert.deepEqual([...d.out.slice(4, 8)], [251, 52, 112, 255]);
  assert.equal(difference(a, b, 0).percent, 100);
  assert.equal(difference(a, a, 0).count, 0);
  assert.throws(() => difference(a, b.slice(0, 8), 0));
});
test("Media dedup, stale preview, favorites, pin, quota rollback and restart preserve code", () => {
  const dir = fs.mkdtempSync(path.resolve(".test-media-"));
  const root = path.join(dir, "Проект"),
    vault = path.join(dir, "vault");
  fs.mkdirSync(root);
  const file = path.join(root, "page.ts");
  const e = new Engine(vault);
  const id = Number(e.run({ op: "add", path: root }));
  e.run({ op: "configure", id, config });
  const media = e.media!;
  const picture = {
    route: "/",
    device: "Laptop" as const,
    width: 1,
    height: 1,
    png: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApWlF3YAAAAASUVORK5CYII=",
      "base64",
    ),
    thumb: Buffer.from("thumbnail"),
  };
  const visual = () => e.run({ op: "visual", id }) as Visual;
  const take = (n: number) => {
    fs.writeFileSync(file, "v" + n);
    e.capture(id, "", true);
    return media.job(id)!;
  };
  for (let i = 1; i <= 4; i++) media.commit(take(i), [picture]);
  const { frames, used } = visual();
  assert.equal(used, picture.png.length + picture.thumb.length);
  assert.equal(frames.length, 4);
  e.run({ op: "pin", id: frames[3].shot });
  const review = () => e.run({ op: "reviewFrames", id, days: 0 }) as number[];
  const ids = review();
  assert.equal(ids.length, 3);
  e.run({ op: "favoriteFrame", id: frames[2].id });
  assert.throws(() => e.run({ op: "clearFrames", id, ids }), /STALE/);
  e.run({ op: "clearFrames", id, ids: review() });
  assert.equal(visual().frames.length, 2);
  assert.equal(visual().used, used);
  assert.equal((e.run({ op: "history", id }) as unknown[]).length, 4);
  const job = take(5);
  assert.throws(
    () => media.commit(job, [{ ...picture, png: Buffer.alloc(1048577) }]),
    /MEDIA_LIMIT/,
  );
  assert.equal(visual().used, used);
  fs.writeFileSync(file, "v6");
  assert.throws(() => media.commit(job, [picture]), /STALE/);
  e.db.close();
  const after = new Engine(vault);
  try {
    const restored = after.run({ op: "visual", id }) as Visual;
    assert.equal(restored.frames.length, 2);
    assert.equal(restored.frames[0].fav, 1);
    assert.equal(
      after.run({ op: "read", id: frames[0].shot, path: "page.ts" }),
      "v4",
    );
    assert.equal(fs.readFileSync(file, "utf8"), "v6");
    const plan = after.run({
      op: "preview",
      id,
      days: 0,
    }) as import("../src/shared.ts").Cleanup;
    assert.deepEqual(plan.ids, [frames[1].shot, frames[0].shot]);
    after.run({ op: "prune", plan });
    assert.equal((after.run({ op: "visual", id }) as Visual).frames.length, 2);
    assert.equal(
      after.run({ op: "read", id: frames[2].shot, path: "page.ts" }),
      "v2",
    );
    after.db
      .prepare("UPDATE media.images SET png=? WHERE hash=?")
      .run(Buffer.from("damaged"), frames[2].hash);
    assert.throws(
      () => after.run({ op: "frame", hash: frames[2].hash, thumb: false }),
      /INTEGRITY/,
    );
    after.run({ op: "pin", id: frames[3].shot });
    after.run({ op: "favoriteFrame", id: frames[2].id });
    const clear = after.run({ op: "reviewFrames", id, days: 0 }) as number[];
    after.run({ op: "clearFrames", id, ids: clear });
    assert.equal((after.run({ op: "visual", id }) as Visual).used, 0);
    assert.equal(
      after.run({ op: "read", id: frames[2].shot, path: "page.ts" }),
      "v2",
    );
  } finally {
    after.db.close();
  }
});
