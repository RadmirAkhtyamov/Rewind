import test from "node:test";
import assert from "node:assert/strict";
import { estimate, validate } from "../src/movie.ts";
import {
  duration,
  output,
  locate,
  preset,
  templates,
  type Clip,
} from "../src/renderer/studio/model.ts";
test("Studio maps nonuniform clips to exact frame positions", () => {
  const clips = [0.2, 0.7, 1.1].map((length) => ({ length }) as Clip);
  assert.equal(duration(clips), 2);
  assert.equal(locate(clips, 0.1999).index, 0);
  assert.equal(locate(clips, 0.2).index, 1);
  assert.equal(locate(clips, 0.9).index, 2);
  assert.equal(locate(clips, 2).index, 2);
  for (let i = 0; i < templates.length; i++) {
    const o = output({ clips, style: preset(i) });
    validate(o);
    assert.equal(o.count, 48);
    assert.ok(estimate(o) > 0);
  }
});
test("Studio bounds encoder input and refuses nonstandard formats", () => {
  const o = {
    width: 3840,
    height: 2160,
    format: "mp4",
    fps: 60,
    count: 1800,
    gpu: false,
    quality: 20,
  };
  validate(o);
  for (const bad of [
    { width: 123 },
    { height: 0 },
    { width: 4096, height: 4096 },
    { count: NaN },
    { fps: 12 },
    { quality: 55 },
    { format: "exe" },
    { count: 216001 },
  ])
    assert.throws(() => validate({ ...o, ...bad }), /FORMAT/);
});
