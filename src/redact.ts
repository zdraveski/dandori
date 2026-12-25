// Best-effort secret masking for untrusted text written into notes, logs or repo .md files.
// Pattern lists cannot catch every secret format and never replace secret hygiene.

const REDACTED = '[redacted]'

/** Placeholder values that look like docs or examples rather than real credentials. */
const PLACEHOLDER = /^(?:<[^>\s]+>|\*{3,}|x{4,}|redacted|example(?:[_-].*)?|changeme|placeholder|dummy|fake|test(?:[_-].*)?|your[_-].*|process\.env\..+|\$\{?[A-Z_][A-Z0-9_]*\}?)$/i

/** Known token prefixes; every pattern requires a non-identifier boundary before it so normal words (e.g. task-implementation-plan) stay untouched. */
const PREFIX_PATTERNS: readonly RegExp[] = [
  /(?<![A-Za-z0-9_-])sk-(?:ant|proj|live|test|svcacct|org)-[A-Za-z0-9_-]{16,}/g,
  /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9]{20,}/g,
  /(?<![A-Za-z0-9_-])gh[pous]_[A-Za-z0-9]{20,}/g,
  /(?<![A-Za-z0-9_-])github_pat_[A-Za-z0-9_]{20,}/g,
  /(?<![A-Za-z0-9_-])xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /(?<![A-Za-z0-9_-])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/g,
  /(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{30,}/g
]

/** `Authorization: Bearer <token>` or bare `Bearer <token>` (case-insensitive). */
const BEARER = /(?<![A-Za-z0-9_-])((?:Authorization\s*:\s*)?Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi

/** Basic-auth password inside a URL (`https://user:pass@host`). */
const URL_CREDS = /(https?:\/\/[^/\s:@]+:)[^/\s@]+(@)/gi

/** Single-line or multi-line PEM private keys. */
const PEM_KEY = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g

/** Key/value secret assignments (`api_key=val`, `password: val`, `"secret": "val"`, and JSON-escaped `\"token\": \"val\"`). */
const KV_SECRET =
  /((?:\\?"|')?\b(?:api[_-]?key|apikey|secret(?:[_-]?key)?|password|passwd|access[_-]?token|auth[_-]?token|refresh[_-]?token|private[_-]?key|client[_-]?secret)\b(?:\\?"|')?\s*[:=]\s*(?:\\?"|')?)([^\s"'\\&#,;}\]]{8,})/gi

/** Best-effort masking of Bearer tokens, known API keys, URL passwords, PEM keys and secret assignments. */
export function redactSecrets(text: string): string {
  if (!text) return text
  let out = text.replace(PEM_KEY, REDACTED)
  out = out.replace(URL_CREDS, `$1${REDACTED}$2`)
  out = out.replace(BEARER, `$1${REDACTED}`)
  for (const pattern of PREFIX_PATTERNS) out = out.replace(pattern, REDACTED)
  out = out.replace(KV_SECRET, (full, head: string, value: string, offset: number, str: string) => {
    if (PLACEHOLDER.test(value)) return full
    if (value.includes('[redacted') && (value.includes('[redacted]') || str[offset + full.length] === ']')) return full
    return `${head}${REDACTED}`
  })
  return out
}
