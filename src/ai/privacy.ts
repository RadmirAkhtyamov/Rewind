// Conservative local patterns, not a proof of absence.
export function scrub(input: string) {
  return input
    .replace(
      /-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/gi,
      "[MASKED]",
    )
    .replace(
      /((?:api[_-]?key|access[_-]?key|password|passwd|secret|token|authorization|client[_-]?secret|auth[_-]?key|private[_-]?key|database[_-]?url)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60[^\x60]*\x60|[^\r\n,;]+)/gi,
      "$1[MASKED]",
    )
    .replace(
      /\b(?:bearer\s+\S+|sk-[\w-]{8,}|gh[pousr]_[\w-]{8,}|github_pat_\w+|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+|AIza[\w-]{25,})/gi,
      "[MASKED]",
    )
    .replace(/(?:[a-z]+:\/\/)[^\s/:]+:[^\s@]+@/gi, "[MASKED]@")
    .replace(
      /(?:[a-z]:[\\/]+(?:users|documents and settings)[\\/]+|\/(?:home|Users)\/)[^\\/\r\n"']+/gi,
      "~",
    )
    .replace(/[\w.+-]{1,128}@[\w.-]{1,255}\.[a-z]{2,}/gi, "[MASKED]");
}
export function mask(input: string) {
  return scrub(
    input.replace(
      /(?:file:\/+|[a-z]:[\\/]+|\\\\[^\\\s]+\\|(?<![\w.:/])\/(?=[\w.-]+\/))[^\r\n"'<>|]+/gi,
      "[PATH]",
    ),
  );
}
