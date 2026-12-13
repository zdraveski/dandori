// What the error bar says when a request fails.
import { esc } from './markdown'

/** The codes whose message was written for the user; any other failure's text is for whoever debugs it. */
const WORDED = new Set(['invalid_params', 'action_failed', 'conflict'])

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?…]$/.test(text) ? '' : '.'}`

/** `fallback`: the plain sentence for a failure with no worded message; `again`: the request can be sent twice without harm. */
export function failureHtml(error: unknown, fallback: string, again: boolean): string {
  const raw = error instanceof Error ? error.message : ''
  const code = (error as { code?: unknown } | null)?.code
  const worded = raw !== '' && typeof code === 'string' && WORDED.has(code)
  // Input the worker refused is refused again.
  const retry = again && code !== 'invalid_params' && code !== 'conflict' ? '<button class="text-btn" type="button" data-action="retry">Retry</button>' : ''
  const details = !worded && raw ? `<details><summary>Details</summary>${esc(raw)}</details>` : ''
  return `<span>${esc(worded ? sentence(raw) : fallback)}</span>${retry}${details}`
}
