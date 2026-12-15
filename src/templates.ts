// Prompts you edit before Start, and templates you save for them. Only the panel reads or writes them.
import type { Todo } from './model'

export const TEMPLATES_KEY = 'templates'
export const TEMPLATES_MAX = 20
export const TEMPLATE_NAME_MAX = 60
export const PROMPT_MAX = 20_000

export type Template = { name: string; text: string }

export const parseTemplates = (value: unknown): Template[] =>
  (Array.isArray(value) ? value : [])
    .filter((t): t is Template => typeof t?.name === 'string' && !!t.name && typeof t.text === 'string')
    .map(({ name, text }) => ({ name: name.slice(0, TEMPLATE_NAME_MAX), text: text.slice(0, PROMPT_MAX) }))
    .slice(0, TEMPLATES_MAX)

/** `text` with `{ref}`, `{title}`, `{description}` and `{notes}` filled in from `todo`; anything else stays as typed. */
export const fillTemplate = (text: string, todo: Todo): string =>
  text.replace(/\{(ref|title|description|notes)\}/g, (_, key: 'ref' | 'title' | 'description' | 'notes') => (key === 'ref' ? todo.ref || todo.id : todo[key]))

/** A typed prompt as it is sent: without control characters. Null when it is empty or too long. */
export function cleanPrompt(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > PROMPT_MAX) return null
  const text = value.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim()
  return text || null
}
