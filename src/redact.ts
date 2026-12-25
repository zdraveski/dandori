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

/** `Authorization: Basic <base64>` header (case-insensitive). */
const BASIC_AUTH = /(?<![A-Za-z0-9_-])(Authorization\s*:\s*Basic\s+)[A-Za-z0-9+/=]{8,}/gi

/** Embedded credentials inside HTTP/database/service URLs (including empty usernames and `@` inside passwords). */
const URL_CREDS =
  /((?:https?|wss?|ftps?|sftp|postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^/\s:@"'<>]*:)[^\s/"'<>]+(@[^\s/@"'<>]+)/gi

/** URL whose password was already redacted by `URL_CREDS`. */
const REDACTED_URL = /^[a-z][a-z0-9+.-]*:\/\/[^/\s]*:\[redacted\]@/i

/** Single-line or multi-line PEM private keys. */
const PEM_KEY = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g

/** Key/value secret assignments (`api_key=val`, `DB_PASSWORD=val`, `GITHUB_TOKEN=val`, `password: val`, `"secret": "val"`, and JSON-escaped `\"token\": \"val\"`). */
const KV_SECRET =
  /((?:\\?"|')?(?:(?<![A-Za-z0-9])(?:api[_-]?key|apikey|api[_-]?token|secret(?:[_-]?(?:access[_-]?)?key)?|password|passwd|access[_-]?token|auth[_-]?token|refresh[_-]?token|private[_-]?key|client[_-]?secret)|(?<=[_-])token)\b(?:\\?"|')?\s*[:=]\s*)(?:\\"((?:\\(?!")|[^"\\\r\n]){8,})\\"|"((?:\\.|[^"\\\r\n]){8,})"|'([^'\r\n]{8,})'|([^\s"'\\&#,;}\]]{8,}))/gi

/** Best-effort masking of Bearer/Basic tokens, known API keys, URL passwords, PEM keys and secret assignments. */
export function redactSecrets(text: string): string {
  if (!text) return text
  let out = text.replace(PEM_KEY, REDACTED)
  out = out.replace(URL_CREDS, `$1${REDACTED}$2`)
  out = out.replace(BEARER, `$1${REDACTED}`)
  out = out.replace(BASIC_AUTH, `$1${REDACTED}`)
  for (const pattern of PREFIX_PATTERNS) out = out.replace(pattern, REDACTED)
  out = out.replace(
    KV_SECRET,
    (
      full,
      head: string,
      escVal: string | undefined,
      dqVal: string | undefined,
      sqVal: string | undefined,
      bareVal: string | undefined,
      offset: number,
      str: string
    ) => {
      const quote = escVal !== undefined ? '\\"' : dqVal !== undefined ? '"' : sqVal !== undefined ? "'" : ''
      const value = escVal ?? dqVal ?? sqVal ?? bareVal ?? ''
      if (PLACEHOLDER.test(value)) return full
      if (value === REDACTED || (!quote && value === '[redacted' && str[offset + full.length] === ']')) return full
      if (REDACTED_URL.test(quote ? value : str.slice(offset + head.length))) return full
      if (!quote && /:[ \t]+$/.test(head) && /^[a-z]+$/.test(value) && /^[ \t]+[A-Za-z]/.test(str.slice(offset + full.length))) return full
      return `${head}${quote}${REDACTED}${quote}`
    }
  )
  return out
}
