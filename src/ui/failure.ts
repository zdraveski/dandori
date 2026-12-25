// What the error bar says when a request fails.
import { esc } from './markdown'

/** The codes whose message was written for the user; any other failure's text is for whoever debugs it. */
const WORDED = new Set(['invalid_params', 'action_failed', 'conflict'])

/** Permission-denied codes: show recovery instructions inline instead of hiding them under Details. */
const PERMISSION_CODES = new Set(['capability_denied', 'consent_required', 'not_permitted'])

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?…]$/.test(text) ? '' : '.'}`

const DISMISS = '<button class="icon-btn error-dismiss" type="button" data-action="error-dismiss" aria-label="Dismiss error" title="Dismiss"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg></button>'

/** `fallback`: the plain sentence for a failure with no worded message; `again`: the request can be sent twice without harm. */
export function failureHtml(error: unknown, fallback: string, again: boolean): string {
  const raw = error instanceof Error ? error.message : ''
  const code = (error as { code?: unknown } | null)?.code
  const worded = raw !== '' && typeof code === 'string' && WORDED.has(code)
  const permission = typeof code === 'string' && PERMISSION_CODES.has(code)
  const text = worded
    ? sentence(raw)
    : permission
      ? /permission|orca/i.test(raw)
        ? sentence(raw)
        : `${fallback} Allow Dandori its permissions in Orca, then try again.`
      : fallback
  // Input the worker refused is refused again.
  const retry = again && code !== 'invalid_params' && code !== 'conflict' ? '<button class="text-btn" type="button" data-action="retry">Retry</button>' : ''
  const details = !worded && !permission && raw ? `<details><summary>Details</summary>${esc(raw)}</details>` : ''
  return `<div class="error-body"><span>${esc(text)}</span>${retry}${details}</div>${DISMISS}`
}

/** Plain message wrapped with the same dismiss control as a request failure. */
export const errorBannerHtml = (message: string): string => `<div class="error-body"><span>${esc(message)}</span></div>${DISMISS}`
