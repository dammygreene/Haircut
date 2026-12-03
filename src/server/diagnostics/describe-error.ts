import "server-only";

/**
 * Turns an error and its cause chain into a short diagnostic line. It keeps error names and codes
 * (ECONNRESET, 28P01, ...) and never includes connection strings, keys or request bodies, since
 * driver messages can echo them.
 */
/** Removes anything that looks like a URL, which can carry credentials or API keys. */
function redact(text: string): string {
  return text.replace(/\b(?:postgres(?:ql)?|https?|wss?):\/\/\S+/gi, "[redacted-url]");
}

export function describeError(err: unknown): string {
  const parts: string[] = [];
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth++) {
    if (cur instanceof Error) {
      const code = (cur as { code?: unknown }).code;
      const head = redact(cur.message.split("\nparams:")[0]!).slice(0, 200) || cur.name;
      parts.push(typeof code === "string" ? `${head} [${code}]` : head);
      cur = cur.cause;
    } else {
      parts.push(redact(String(cur)).slice(0, 120));
      break;
    }
  }
  return parts.join(" <- ");
}
