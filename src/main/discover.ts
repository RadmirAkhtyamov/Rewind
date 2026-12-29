import type { Engine } from "./engine.ts";

// Only inspect a saved manifest. Never evaluate project scripts or follow redirects.
export async function discover(engine: Engine, id: number) {
  const origins = new Set<string>();
  const saved = engine.media?.config(id).origin;
  if (saved) origins.add(saved);
  function add(port: number) {
    if (port > 0 && port <= 65535)
      for (const host of ["127.0.0.1", "localhost"])
        origins.add("http://" + host + ":" + port);
  }
  try {
    const latest = engine.db
      .prepare("SELECT max(id) id FROM shots WHERE project=?")
      .get(id);
    const manifest = JSON.parse(
      String(
        engine.run({
          op: "read",
          id: Number(latest?.id),
          path: "package.json",
        }),
      ),
    );
    for (const command of [manifest.scripts?.dev, manifest.scripts?.start]) {
      if (typeof command === "string") {
        const match = command.match(
          /(?:^|\s)(?:--port[=\s]+|-p\s+|PORT=)(\d{1,5})\b/,
        );
        if (match) add(Number(match[1]));
      }
    }
  } catch {
    /* No readable package manifest. */
  }
  for (const port of [5173, 5174, 3000, 3001, 4200, 8080, 4173, 4321])
    add(port);
  const available = await Promise.all(
    [...origins].map(async (origin) => {
      try {
        const response = await fetch(origin, {
          method: "HEAD",
          redirect: "manual",
          signal: AbortSignal.timeout(1200),
        });
        return response.ok &&
          response.headers.get("content-type")?.includes("text/html")
          ? origin
          : "";
      } catch {
        return "";
      }
    }),
  );
  return available.filter(Boolean);
}
