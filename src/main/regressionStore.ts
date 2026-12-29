import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { nativeImage } from "electron";
import { difference } from "../pixels";
import {
  channelTolerance,
  differenceThreshold,
  RegressionError,
  sameProfile,
  type Check,
  type Report,
  type ReportEntry,
  type Scenario,
} from "../regression";
import { transaction } from "./storage";

type Images = Map<string, Buffer>;
const budget = 512 * 1024 ** 2;
const sessionBudget = 48 * 1024 ** 2;
const digest = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

export function rememberPng(images: Images, png: Buffer) {
  const hash = digest(png);
  if (!images.has(hash)) {
    let bytes = png.length;
    for (const data of images.values()) bytes += data.length;
    if (bytes > sessionBudget) throw new RegressionError("limit");
    images.set(hash, png);
  }
  return hash;
}

export class RegressionStore {
  private readonly db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS scenarios(
        id INTEGER PRIMARY KEY, owner TEXT NOT NULL, json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS scenarios_owner ON scenarios(owner, id);
      CREATE TABLE IF NOT EXISTS reports(
        id INTEGER PRIMARY KEY, owner TEXT NOT NULL, scenario INTEGER NOT NULL,
        started INTEGER NOT NULL, outcome TEXT NOT NULL, json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS reports_owner ON reports(owner, scenario, id);
      CREATE TABLE IF NOT EXISTS images(hash TEXT PRIMARY KEY, png BLOB NOT NULL);
    `);
  }
  close() {
    this.db.close();
  }
  list(owner: string): Scenario[] {
    return this.db
      .prepare("SELECT json FROM scenarios WHERE owner=? ORDER BY id DESC")
      .all(owner)
      .map((row) => JSON.parse(String(row.json)));
  }
  scenario(owner: string, id: number): Scenario {
    const row = this.db
      .prepare("SELECT json FROM scenarios WHERE owner=? AND id=?")
      .get(owner, id);
    if (!row) throw new RegressionError("session");
    const scenario = JSON.parse(String(row.json)) as Scenario;
    if (scenario.version !== 1) throw new RegressionError("session");
    return scenario;
  }
  saveScenario(owner: string, draft: Omit<Scenario, "id">, images: Images) {
    return transaction(this.db, () => {
      const count = this.db
        .prepare("SELECT count(*) n FROM scenarios WHERE owner=?")
        .get(owner);
      if (Number(count?.n) >= 200) throw new RegressionError("limit");
      this.putImages(images);
      const { lastInsertRowid } = this.db
        .prepare("INSERT INTO scenarios(owner,json) VALUES(?, '')")
        .run(owner);
      const scenario = { ...draft, id: Number(lastInsertRowid) };
      this.db
        .prepare("UPDATE scenarios SET json=? WHERE id=?")
        .run(JSON.stringify(scenario), scenario.id);
      return scenario;
    });
  }
  reports(owner: string, scenario: number): ReportEntry[] {
    return this.db
      .prepare(
        "SELECT id,started,outcome FROM reports WHERE owner=? AND scenario=? ORDER BY id DESC",
      )
      .all(owner, scenario) as ReportEntry[];
  }
  report(owner: string, id: number): Report {
    const row = this.db
      .prepare("SELECT json FROM reports WHERE owner=? AND id=?")
      .get(owner, id);
    if (!row) throw new RegressionError("session");
    const report = JSON.parse(String(row.json)) as Report;
    if (report.version !== 1) throw new RegressionError("session");
    return report;
  }
  saveReport(owner: string, report: Report, images: Images) {
    return transaction(this.db, () => {
      this.putImages(images);
      const { lastInsertRowid } = this.db
        .prepare(
          "INSERT INTO reports(owner,scenario,started,outcome,json) VALUES(?,?,?,?,'')",
        )
        .run(owner, report.scenario.id, report.started, report.outcome);
      report.id = Number(lastInsertRowid);
      this.db
        .prepare("UPDATE reports SET json=? WHERE id=?")
        .run(JSON.stringify(report), report.id);
      return report.id;
    });
  }
  private putImages(images: Images) {
    const put = this.db.prepare("INSERT OR IGNORE INTO images VALUES(?,?)");
    for (const [hash, png] of images) put.run(hash, png);
    const used = this.db
      .prepare(
        "SELECT (page_count-freelist_count)*page_size AS bytes FROM pragma_page_count,pragma_freelist_count,pragma_page_size",
      )
      .get();
    if (Number(used?.bytes) > budget) throw new RegressionError("limit");
  }
  png(hash: string) {
    const row = this.db
      .prepare("SELECT png FROM images WHERE hash=?")
      .get(hash);
    const png = row?.png as Uint8Array | undefined;
    return png && digest(png) === hash ? Buffer.from(png) : undefined;
  }
  image(owner: string, id: number, hash: string) {
    const report = this.report(owner, id);
    if (
      !report.checks.some(
        ({ comparison }) =>
          comparison &&
          [comparison.baseline, comparison.current].includes(hash),
      )
    )
      throw new RegressionError("session");
    return this.png(hash);
  }
  replaceBaseline(owner: string, id: number, index: number) {
    transaction(this.db, () => {
      const report = this.report(owner, id);
      const scenario = this.scenario(owner, report.scenario.id);
      const step = scenario.steps[index];
      const candidate = report.checks[index]?.comparison;
      if (
        step?.kind !== "capture" ||
        !candidate ||
        step.baseline !== candidate.baseline ||
        !sameProfile(scenario.profile, report.profile) ||
        (candidate.percent === undefined &&
          report.checks[index].reason !== "baseline") ||
        !this.png(candidate.current)
      )
        throw new RegressionError("baseline");
      step.baseline = candidate.current;
      this.db
        .prepare("UPDATE scenarios SET json=? WHERE owner=? AND id=?")
        .run(JSON.stringify(scenario), owner, scenario.id);
    });
  }
  compare(
    baseline: string,
    current: string,
    png: Buffer,
    compatible: boolean,
  ): Omit<Check, "duration"> {
    const comparison: NonNullable<Check["comparison"]> = {
      baseline,
      current,
      threshold: differenceThreshold,
      tolerance: channelTolerance,
    };
    if (!compatible)
      return { comparison, outcome: "unavailable", reason: "profile" };
    const bytes = this.png(baseline);
    if (!bytes)
      return { comparison, outcome: "unavailable", reason: "baseline" };
    const a = nativeImage.createFromBuffer(bytes);
    const b = nativeImage.createFromBuffer(png);
    const sa = a.getSize(),
      sb = b.getSize();
    if (!sa.width || !sa.height)
      return { comparison, outcome: "unavailable", reason: "baseline" };
    if (sa.width !== sb.width || sa.height !== sb.height)
      return { comparison, outcome: "unavailable", reason: "profile" };
    // Both images are decoded by Chromium into the same premultiplied BGRA format.
    const view = (buffer: Buffer) =>
      new Uint8ClampedArray(
        buffer.buffer,
        buffer.byteOffset,
        buffer.byteLength,
      );
    comparison.percent =
      baseline === current
        ? 0
        : difference(view(a.toBitmap()), view(b.toBitmap()), channelTolerance)
            .percent;
    return {
      comparison,
      outcome: comparison.percent > differenceThreshold ? "visual" : "passed",
    };
  }
}
