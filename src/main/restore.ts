import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Engine } from "./engine.ts";
import type { RestorePlan, RestoreEntry, RestoreState } from "../shared.ts";
import { checkedRoot } from "./capture.ts";
import {
  allowed,
  live,
  digest,
  decode,
  writeChecked,
  finishPublication,
  type Content,
} from "./safeFiles.ts";
import type { Transfer } from "./transfer.ts";
import { partial } from "../delta.ts";
import type { prepareProposal, ProposalWork } from "./proposal.ts";
import type { ProposalPreview } from "../ai/restoreModel.ts";

type Journal = {
  backup: number;
  items: string;
  phase: "applying" | "done" | "undoing";
};
type Plan = RestorePlan & {
  id: number;
  root: string;
  exclude: string;
  log?: Journal;
  transfer?: Transfer;
  proposal?: ReturnType<typeof prepareProposal>;
  proposalUndo?: boolean;
};
type JournalItem = RestoreEntry & { scratch?: string; proposal?: boolean };
function stored(db: DatabaseSync, shot: number, path: string): Content {
  const row = db
    .prepare(
      "SELECT hash,data FROM files LEFT JOIN objects USING(hash) WHERE shot=? AND path=?",
    )
    .get(shot, path);
  if (!row) return null;
  if (!row.data || digest(row.data as Buffer) !== row.hash)
    throw Error("INTEGRITY");
  return Buffer.from(row.data as Uint8Array);
}
function entry(
  path: string,
  before: Content,
  after: Content,
  conflict: boolean,
): RestoreEntry {
  let binary = false;
  try {
    decode(before);
    decode(after);
  } catch {
    binary = true;
  }
  return {
    path,
    before: digest(before),
    after: digest(after),
    oldSize: before?.length ?? 0,
    newSize: after?.length ?? 0,
    conflict,
    binary,
  };
}
export class Restore {
  private current?: Plan;
  private engine: Engine;
  private db: DatabaseSync;
  constructor(engine: Engine) {
    this.engine = engine;
    this.db = engine.db;
  }
  private journal(id: number) {
    return this.db
      .prepare("SELECT * FROM restore_log WHERE project=?")
      .get(id) as unknown as Journal | undefined;
  }
  state(id: number): RestoreState | undefined {
    const log = this.journal(id);
    if (log) return { backup: log.backup, pending: log.phase !== "done" };
  }
  private latest(id: number) {
    return Number(
      this.db.prepare("SELECT max(id) id FROM shots WHERE project=?").get(id)
        ?.id,
    );
  }
  private root(id: number) {
    return checkedRoot(this.db, this.engine.location, id);
  }
  propose(
    input: Extract<ProposalWork, { op: "proposal-preview" }>,
    prepare: typeof prepareProposal,
  ): ProposalPreview {
    this.current = undefined;
    const { id, shot } = input.task.to;
    const root = this.root(id);
    const log = this.journal(id);
    if (log && log.phase !== "done") throw Error("PENDING");
    const proposal = prepare(this.engine, root, input, (point, path) =>
      digest(stored(this.db, point, path)),
    );
    if (proposal.preview.files.some((file) => file.issue))
      return proposal.preview;
    const token = randomUUID();
    const entries = Array.from(proposal.prepared, ([path, { before, after }]) =>
      entry(path, before, after, false),
    );
    this.current = {
      id,
      root,
      exclude: input.policy.exclude,
      log,
      proposal,
      shot,
      token,
      entries,
      skipped: [],
      undo: false,
    };
    return { ...proposal.preview, token };
  }
  dismissProposal(token: string) {
    if (this.current?.proposal && this.current.token === token)
      this.current = undefined;
  }
  confirmProposal(token: string) {
    return this.apply(token, false, undefined, true);
  }
  plan(
    id: number,
    shot: number,
    paths?: string[],
    undo = false,
    transfer?: Transfer,
  ): RestorePlan {
    this.current = undefined;
    const root = this.root(id);
    const log = this.journal(id);
    const exclude = this.engine.settings().exclude;
    const entries: RestoreEntry[] = [];
    const skipped: string[] = [];
    let proposalUndo = false;
    if (undo) {
      if (!log) throw Error("STALE");
      shot = log.backup;
      if (
        !this.db
          .prepare(
            "SELECT 1 FROM shots WHERE id=? AND project=? AND automatic=0",
          )
          .get(shot, id)
      )
        throw Error("INTEGRITY");
      const items = JSON.parse(log.items) as JournalItem[];
      proposalUndo = items.some((item) => item.proposal === true);
      for (const item of items) {
        if (log.phase === "applying" && item.before === null && item.scratch)
          finishPublication(root, item.path, item.scratch);
        const before = live(root, item.path);
        const after = stored(this.db, shot, item.path);
        if (digest(after) !== item.before) throw Error("INTEGRITY");
        if (digest(before) === item.before) continue;
        if (digest(before) !== item.after) {
          if (log.phase === "done" && !proposalUndo)
            throw Error("CONFLICT " + item.path);
          skipped.push(item.path);
          continue;
        }
        entries.push(entry(item.path, before, after, false));
      }
    } else {
      if (log && log.phase !== "done") throw Error("PENDING");
      if (
        !transfer &&
        !this.db
          .prepare("SELECT 1 FROM shots WHERE project=? AND id=?")
          .get(id, shot)
      )
        throw Error("STALE");
      const latest = this.latest(id);
      const names =
        paths ??
        this.db
          .prepare("SELECT path FROM files WHERE shot=?")
          .all(shot)
          .map((r) => String(r.path));
      const seen = new Set<string>();
      const previous = this.db.prepare(
        "SELECT hash FROM files WHERE shot=? AND path=?",
      );
      for (const path of names) {
        const key = path.toLowerCase();
        if (seen.has(key)) throw Error("PATH");
        seen.add(key);
        const after = transfer?.data.get(path) ?? stored(this.db, shot, path);
        if (!after) throw Error("STALE");
        const before = live(root, path);
        if (digest(before) === digest(after)) continue;
        allowed(root, path, exclude);
        entries.push(
          entry(
            path,
            before,
            after,
            !!transfer?.conflicts.has(path) ||
              (previous.get(latest, path)?.hash ?? null) !== digest(before),
          ),
        );
      }
    }
    if (!entries.length && !undo) throw Error("IDENTICAL");
    const plan = {
      token: randomUUID(),
      entries,
      shot,
      undo,
      skipped,
      proposalUndo,
    };
    this.current = { ...plan, id, root, exclude, log, transfer };
    return structuredClone(plan);
  }
  private get(token: string) {
    const p = this.current;
    if (
      !p ||
      p.token !== token ||
      this.root(p.id) !== p.root ||
      this.engine.settings().exclude !== p.exclude
    )
      throw Error("STALE");
    return p;
  }
  private pair(p: Plan, e: RestoreEntry): [Content, Content] {
    const old = live(p.root, e.path);
    const target =
      p.proposal?.prepared.get(e.path)?.after ??
      p.transfer?.data.get(e.path) ??
      stored(this.db, p.shot, e.path);
    if (digest(old) !== e.before || digest(target) !== e.after)
      throw Error("CONFLICT " + e.path);
    return [old, target];
  }
  inspect(token: string, path: string) {
    const p = this.get(token);
    const item = p.entries.find((e) => e.path === path);
    if (!item) throw Error("STALE");
    return this.pair(p, item).map(decode);
  }
  apply(
    token: string,
    accept: boolean,
    hunks?: number[],
    proposalConfirmed = false,
  ) {
    const p = this.get(token);
    if (Boolean(p.proposal) !== proposalConfirmed) throw Error("REQUEST");
    this.current = undefined;
    const { id, root, entries, undo, proposal } = p;
    const sourceOnly = !!(proposal || p.proposalUndo);
    if (JSON.stringify(this.journal(id)) !== JSON.stringify(p.log))
      throw Error("STALE");
    if (
      (p.skipped.length ||
        entries.some((e) => e.conflict || e.after === null)) &&
      !accept
    )
      throw Error("CONFLICT");
    if (
      hunks &&
      (undo ||
        proposal ||
        entries.length !== 1 ||
        !entries[0].before ||
        !entries[0].after)
    )
      throw Error("REQUEST");
    for (const item of entries) {
      this.pair(p, item);
      if (!undo) allowed(root, item.path, p.exclude);
    }
    if (!entries.length && undo) {
      this.db.prepare("DELETE FROM restore_log WHERE project=?").run(id);
      return;
    }
    p.transfer?.check();
    proposal?.check();
    const ru = this.engine.settings().lang === "ru";
    this.engine.capture(
      id,
      undo
        ? ru
          ? "Перед отменой"
          : "Before undo"
        : proposal
          ? ru
            ? "Перед применением предложения AI"
            : "Before applying AI proposal"
          : ru
            ? "Перед восстановлением"
            : "Before restore",
      false,
      undefined,
      sourceOnly,
    );
    const backup = this.latest(id);
    let fragment: Buffer | undefined;
    for (const item of entries) {
      const [before, after] = this.pair(p, item);
      if (digest(stored(this.db, backup, item.path)) !== item.before)
        throw Error("EXCLUDED " + item.path);
      if (hunks) {
        fragment = Buffer.from(partial(decode(before), decode(after), hunks));
        item.after = digest(fragment);
      }
    }
    // The protected snapshot and journal must both be durable before the first write.
    p.transfer?.check();
    proposal?.check();
    const batch = entries.map((item) => ({
      ...item,
      scratch: randomUUID(),
      ...(proposal && { proposal: true }),
    }));
    if (undo)
      this.db
        .prepare("UPDATE restore_log SET phase='undoing' WHERE project=?")
        .run(id);
    else
      this.db
        .prepare("INSERT OR REPLACE INTO restore_log VALUES(?,?,?,'applying')")
        .run(id, backup, JSON.stringify(batch));
    for (const item of batch) {
      const bytes =
        fragment ??
        proposal?.prepared.get(item.path)?.after ??
        p.transfer?.data.get(item.path) ??
        stored(this.db, p.shot, item.path);
      if (digest(bytes) !== item.after) throw Error("INTEGRITY");
      writeChecked(
        root,
        item.path,
        item.before,
        bytes,
        () => {
          if (this.root(id) !== root) throw Error("PATH");
          if (!undo && !proposal) allowed(root, item.path, p.exclude);
          proposal?.checkWrite(item.path);
        },
        item.scratch,
      );
      if (digest(live(root, item.path)) !== item.after)
        throw Error("CONFLICT " + item.path);
    }
    this.engine.capture(
      id,
      undo
        ? ru
          ? "Отмена восстановления"
          : "Restore undone"
        : p.transfer
          ? (ru ? "Перенос из проекта " : "Transfer from project ") +
            p.transfer.from
          : (proposal
              ? ru
                ? "Применено предложение AI"
                : "Applied AI proposal"
              : ru
                ? "Восстановление"
                : "Restored") +
            " #" +
            p.shot,
      false,
      undefined,
      sourceOnly,
    );
    if (sourceOnly) {
      const result = this.latest(id);
      for (const item of entries)
        if (
          digest(stored(this.db, result, item.path)) !== item.after ||
          digest(live(root, item.path)) !== item.after
        )
          throw Error("CONFLICT " + item.path);
    }
    this.db
      .prepare(
        undo
          ? "DELETE FROM restore_log WHERE project=?"
          : "UPDATE restore_log SET phase='done' WHERE project=?",
      )
      .run(id);
  }
}
