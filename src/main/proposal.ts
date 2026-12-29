import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import ignore from "ignore";
import { parse as html } from "parse5";
import { code, language, parse } from "../ai/parser.ts";
import { eligible } from "../ai/indexer.ts";
import { empty } from "../ai/model.ts";
import type {
  ProposalFile,
  ProposalIssue,
  RestorePolicy,
  RestoreProposal,
  RestoreTask,
} from "../ai/restoreModel.ts";
import { restorePath, restoreProposal } from "../ai/restoreProposal.ts";
import { mask } from "../ai/privacy.ts";
import { allowed, decode, digest, live } from "./safeFiles.ts";
import type { Engine } from "./engine.ts";

export type ProposalWork =
  | {
      op: "proposal-preview";
      task: RestoreTask;
      policy: RestorePolicy;
      raw: string;
    }
  | { op: "proposal-confirm" | "proposal-dismiss"; token: string };

type Edit = RestoreProposal["changes"][number]["edits"][number];
class InvalidEdit extends Error {
  readonly issue: ProposalIssue;
  constructor(issue: ProposalIssue) {
    super(issue.code);
    this.issue = issue;
  }
}

export function proposalIssue(error: unknown): ProposalIssue {
  if (error instanceof InvalidEdit) return error.issue;
  const code = error instanceof Error ? error.message.split(" ")[0] : "";
  return {
    code: [
      "BINARY",
      "PATH",
      "EXCLUDED",
      "CONFLICT",
      "SCOPE",
      "STALE",
      "INTEGRITY",
      "REPLACED",
      "LIMIT",
      "EPERM",
      "EACCES",
      "EBUSY",
    ].includes(code)
      ? code
      : "READ",
  };
}

export function replaceText(bytes: Buffer, edits: Edit[]) {
  const decoded = decode(bytes);
  const bom = decoded.startsWith("\uFEFF");
  const text = bom ? decoded.slice(1) : decoded;
  const prefix = bom ? 3 : 0;
  const endings = /\r\n|\r|\n/g;
  const defaultEnding = text.match(endings)?.[0] ?? "\n";
  const splitsEnding = (index: number) =>
    text[index - 1] === "\r" && text[index] === "\n";
  const ranges = edits
    .map(({ before, after }, index) => {
      const edit = index + 1;
      const start = text.indexOf(before);
      if (start < 0) throw new InvalidEdit({ code: "MISSING", edit });
      if (text.indexOf(before, start + 1) >= 0)
        throw new InvalidEdit({ code: "AMBIGUOUS", edit });
      const end = start + before.length;
      if (splitsEnding(start) || splitsEnding(end))
        throw new InvalidEdit({ code: "LINE_ENDING", edit });
      const originalEndings = before.match(endings) ?? [];
      let line = 0;
      const replacement = after.replace(
        endings,
        () =>
          originalEndings[line++] ?? originalEndings.at(-1) ?? defaultEnding,
      );
      if (replacement === before)
        throw new InvalidEdit({ code: "NO_CHANGE", edit });
      return { start, end, edit, before, after: replacement };
    })
    .sort((a, b) => a.start - b.start);
  let end = 0;
  const chunks: Buffer[] = [];
  const diff = ranges.map((range) => {
    const offset = prefix + Buffer.byteLength(text.slice(0, range.start));
    if (offset < end)
      throw new InvalidEdit({ code: "OVERLAP", edit: range.edit });
    chunks.push(bytes.subarray(end, offset), Buffer.from(range.after));
    end = offset + Buffer.byteLength(range.before);
    return { offset, before: range.before, after: range.after };
  });
  chunks.push(bytes.subarray(end));
  const result = Buffer.concat(chunks);
  if (!bom && result.subarray(0, 3).equals(Buffer.from("\uFEFF")))
    throw new InvalidEdit({ code: "BOM" });
  return { bytes: result, bom, diff };
}

function syntax(
  name: string,
  text: string,
  format: string,
): string | undefined {
  if (format === "html" || format === "htm") {
    let diagnostic: string | undefined;
    html(text, {
      onParseError: ({ code, startLine }) => {
        if (code !== "missing-doctype")
          diagnostic ??= "L" + startLine + " · " + code;
      },
    });
    return diagnostic;
  }
  if (format === "json" && !/(?:^|\/)[tj]sconfig[^/]*\.json$/i.test(name)) {
    try {
      JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      return "JSON";
    }
    return;
  }
  return parse(format, text).error;
}

export function prepareProposal(
  engine: Engine,
  root: string,
  { task, policy, raw }: Extract<ProposalWork, { op: "proposal-preview" }>,
  storedHash: (shot: number, name: string) => string | null,
) {
  const { db } = engine;
  const id = task.to.id;
  const project = db.prepare(
    "SELECT projects.name,variants.archived,variants.removed FROM projects LEFT JOIN variants USING(id) WHERE id=?",
  );
  const owns = db.prepare("SELECT 1 FROM shots WHERE project=? AND id=?");
  const frame = db.prepare(
    "SELECT hash FROM media.frames WHERE id=? AND project=? AND shot=?",
  );
  const policyCheck = () => {
    if (engine.settings().exclude !== policy.exclude || policy.privacy.off)
      throw Error("STALE");
    const privacyDb = new DatabaseSync(
      path.join(engine.location, "analysis.sqlite"),
      {
        readOnly: true,
      },
    );
    try {
      const saved = privacyDb
        .prepare("SELECT value FROM privacy WHERE id=?")
        .get(id);
      const privacy = saved ? JSON.parse(String(saved.value)) : empty;
      if (
        privacy.off !== policy.privacy.off ||
        privacy.exclude !== policy.privacy.exclude
      )
        throw Error("STALE");
    } finally {
      privacyDb.close();
    }
  };
  const scopeCheck = () => {
    const p = project.get(id);
    if (
      !p ||
      p.archived ||
      p.removed ||
      id !== task.from.id ||
      task.version !== 1 ||
      task.to.shot === task.from.shot ||
      !owns.get(id, task.from.shot) ||
      !owns.get(id, task.to.shot) ||
      frame.get(task.frame, id, task.from.shot)?.hash !== task.frameHash
    )
      throw Error("STALE");
    policyCheck();
    return { id, name: String(p.name), root };
  };
  const info = scopeCheck();
  const proposal = restoreProposal(raw, task);
  if (!proposal.changes.length) throw Error("EMPTY_PROPOSAL");
  const rules = ignore().add(policy.privacy.exclude);
  const changes = new Map(
    proposal.changes.map((change) => [change.path, change]),
  );
  const prepared = new Map<string, { before: Buffer; after: Buffer }>();
  const expectedPolicy = new Map<string, string>();
  const files: ProposalFile[] = [];
  function pathPolicy(name: string) {
    if (!restorePath(name) || !eligible(name, rules) || mask(name) !== name)
      throw Error("SCOPE");
    return allowed(root, name, policy.exclude);
  }
  function read(file: RestoreTask["files"][number]) {
    const name = file.path;
    if (
      storedHash(task.to.shot, name) !== file.targetHash ||
      (file.historical &&
        storedHash(task.from.shot, file.historical.path) !==
          file.historical.hash)
    )
      throw Error("INTEGRITY");
    const before = live(root, name);
    if (!before || digest(before) !== file.targetHash)
      throw Error("CONFLICT " + name);
    return before;
  }
  for (const file of task.files) {
    const name = file.path;
    const change = changes.get(name);
    const result: ProposalFile = { path: name };
    try {
      const before = read(file);
      expectedPolicy.set(name, pathPolicy(name));
      if (!change) continue;
      const format = language(name);
      if (!code.test(format)) throw Error("BINARY");
      const next = replaceText(before, change.edits);
      Object.assign(result, {
        before: digest(before),
        after: digest(next.bytes),
        bom: next.bom,
        format,
        diff: next.diff,
      });
      const diagnostic = syntax(name, decode(next.bytes), format);
      if (diagnostic) result.issue = { code: "SYNTAX", diagnostic };
      else if (result.before === result.after)
        result.issue = { code: "NO_CHANGE" };
      else prepared.set(name, { before, after: next.bytes });
    } catch (error) {
      result.issue = proposalIssue(error);
    }
    files.push(result);
  }
  function checkPath(name: string) {
    if (pathPolicy(name) !== expectedPolicy.get(name)) throw Error("STALE");
  }
  return {
    preview: {
      project: info,
      source: task.from.shot,
      target: task.to.shot,
      files,
    },
    prepared,
    check() {
      scopeCheck();
      for (const file of task.files) {
        read(file);
        checkPath(file.path);
      }
    },
    checkWrite(name: string) {
      policyCheck();
      checkPath(name);
    },
  };
}
