import { z } from "zod";

/** Unmodified official coding-agent CLIs shipped inside the personal Agent Sandbox. */
export const sandboxEngineIdSchema = z.enum(["claude", "codex", "agy"]);
export type SandboxEngineId = z.infer<typeof sandboxEngineIdSchema>;

export const sandboxIdSchema = z.uuid();
export type SandboxId = z.infer<typeof sandboxIdSchema>;

const bearerTokenPattern = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const jwtTokenPattern =
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const openCloudTokenPattern = /\boc_[A-Za-z0-9_-]{12,}/g;
const providerKeyPattern = /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g;
const githubTokenPattern =
  /\b(?:gh[pous]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g;

/**
 * Replaces NUL bytes and unpaired UTF-16 surrogates so serialized text never
 * causes PostgreSQL `text`/`jsonb` rejections.
 */
function sanitizeUtf16ForPostgres(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0) continue;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value.slice(i, i + 2);
        i += 1;
      } else {
        out += "\uFFFD";
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      out += "\uFFFD";
      continue;
    }
    out += value.charAt(i);
  }
  return out;
}

/**
 * Slices a string to at most `maxUnits` UTF-16 code units without splitting
 * surrogate pairs (e.g. emoji at a clip boundary) and without lone surrogates.
 */
export function clipUtf16Safe(value: string, maxUnits: number): string {
  if (maxUnits <= 0) return "";
  const safe = sanitizeUtf16ForPostgres(value);
  if (safe.length <= maxUnits) return safe;
  let end = maxUnits;
  const lastCode = safe.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return safe.slice(0, end);
}

/**
 * Narrow token-shaped redactor for persisted sandbox transcripts and tool summaries.
 * Strips NUL bytes and unpaired surrogates (rejected by PostgreSQL text/jsonb)
 * and replaces unmistakable credential tokens without mangling normal code
 * snippets such as `token: string`.
 */
export function redactSandboxTranscriptText(value: string): string {
  return sanitizeUtf16ForPostgres(value)
    .replace(bearerTokenPattern, "Bearer [REDACTED]")
    .replace(jwtTokenPattern, "[REDACTED_JWT]")
    .replace(openCloudTokenPattern, "[REDACTED]")
    .replace(providerKeyPattern, "[REDACTED_KEY]")
    .replace(githubTokenPattern, "[REDACTED_TOKEN]");
}
