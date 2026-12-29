import {
  restoreLimits,
  type RestoreProposal,
  type RestoreTask,
} from "./restoreModel.ts";

export function restorePath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.length <= 1024 &&
    path === path.normalize("NFC") &&
    path
      .split("/")
      .every(
        (part) =>
          part.length > 0 &&
          part.length <= 255 &&
          part === part.trim() &&
          !/[. ]$|[\\<>:"|?*%~\p{C}]/u.test(part) &&
          !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\.|$)/i.test(
            part,
          ),
      )
  );
}

function fields(
  value: unknown,
  names: string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((name) => Object.hasOwn(value, name))
  );
}

function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= max &&
    !/[\0\p{Cs}]/u.test(value) &&
    !!value.trim()
  );
}

// JSON.parse validates syntax first. Inspect the same tokens to reject repeated
// members that JSON.parse would silently discard.
function rejectDuplicateMembers(raw: string) {
  const stack: (Set<string> | undefined)[] = [];
  for (const token of raw.matchAll(/"(?:\\.|[^"\\])*"(\s*:)?|[{}\[\]]/gs)) {
    switch (token[0]) {
      case "{":
        stack.push(new Set());
        break;
      case "[":
        stack.push(undefined);
        break;
      case "}":
      case "]":
        stack.pop();
        break;
      default: {
        if (!token[1]) break;
        const key: string = JSON.parse(token[0].slice(0, -token[1].length));
        const members = stack.at(-1)!;
        if (members.has(key)) throw Error("FORMAT");
        members.add(key);
      }
    }
  }
}

export function restoreProposal(
  raw: string,
  task: RestoreTask,
): RestoreProposal {
  if (
    typeof raw !== "string" ||
    raw.length > restoreLimits.response ||
    new TextEncoder().encode(raw).length > restoreLimits.response
  )
    throw Error("LIMIT");
  let value: unknown;
  try {
    value = JSON.parse(raw);
    rejectDuplicateMembers(raw);
  } catch {
    throw Error("FORMAT");
  }
  if (
    !fields(value, ["version", "taskId", "summary", "changes", "questions"]) ||
    value.version !== 1 ||
    typeof value.taskId !== "string" ||
    !text(value.summary, 2000) ||
    !Array.isArray(value.changes) ||
    value.changes.length > restoreLimits.files ||
    !Array.isArray(value.questions) ||
    value.questions.length > 12 ||
    !value.questions.every((question) => text(question, 1000))
  )
    throw Error("FORMAT");
  if (value.taskId !== task.taskId) throw Error("STALE");
  const paths = new Set(task.files.map((file) => file.path));
  const seen = new Set<string>();
  for (const change of value.changes) {
    if (
      !fields(change, ["path", "description", "edits"]) ||
      !text(change.description, 1000) ||
      !Array.isArray(change.edits) ||
      !change.edits.length ||
      change.edits.length > restoreLimits.edits ||
      !change.edits.every(
        (edit) =>
          fields(edit, ["before", "after"]) &&
          text(edit.before, restoreLimits.edit) &&
          text(edit.after, restoreLimits.edit) &&
          edit.before !== edit.after,
      )
    )
      throw Error("FORMAT");
    if (!restorePath(change.path) || !paths.has(change.path))
      throw Error("SCOPE");
    const key = change.path.toLowerCase();
    if (seen.has(key)) throw Error("SCOPE");
    seen.add(key);
  }
  return value as RestoreProposal;
}
