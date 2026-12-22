// Triage with agent: an agent suggests a priority, labels and a project for a to-do; nothing is applied until you accept
// each suggestion. Pure: the worker keeps the suggestions in storage, the panel shows them with Accept and Dismiss.
import { agentPrompt, cleanTag, type Priority, type Todo } from './model'
import { promptLine } from './untrusted'

export const TRIAGE_KEY = 'triage.suggestions'
/** At most this many to-dos hold suggestions, and this many labels are suggested for one. */
export const TRIAGE_TODOS_MAX = 100
export const TRIAGE_TAGS_MAX = 5

export type Suggestion = { field: 'priority'; value: Priority } | { field: 'tag'; value: string } | { field: 'project'; value: string }
export type Suggestions = Record<string, Suggestion[]>

const PRIORITIES: readonly Priority[] = ['high', 'med', 'low']
const TAG = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]{0,29}$/u

/**
 * The suggestion in a `suggest` line's text (`priority=high`, `tag=bug`, `project=web`), or null: a priority is one of high, med
 * and low; a label is short and plain; a project must be one `projects` already holds, and comes back as it is named there.
 */
export function parseSuggestion(text: string, projects: readonly string[]): Suggestion | null {
  const match = /^\s*(priority|tag|label|project)\s*[=:]\s*(.+?)\s*$/i.exec(text)
  if (!match) return null
  const field = match[1].toLowerCase()
  const value = match[2].replace(/^["'#]+|["']+$/g, '').trim()
  if (field === 'priority') {
    const level = value.toLowerCase() === 'medium' ? 'med' : (value.toLowerCase() as Priority)
    return PRIORITIES.includes(level) ? { field: 'priority', value: level } : null
  }
  if (field === 'project') {
    const name = projects.find((p) => p.toLowerCase() === value.toLowerCase())
    return name ? { field: 'project', value: name } : null
  }
  const tag = value.toLowerCase().replace(/\s+/g, '-')
  // Only a label that accepting it can save: an update drops or rewrites one `cleanTag` changes.
  return TAG.test(tag) && cleanTag(tag) === tag ? { field: 'tag', value: tag } : null
}

export const parseTriage = (value: unknown): Suggestions => {
  const out: Suggestions = {}
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return out
  for (const [id, list] of Object.entries(value)) {
    if (!Array.isArray(list)) continue
    const kept = list.filter(
      (s): s is Suggestion =>
        typeof s === 'object' && s !== null && typeof s.value === 'string' && (s.field === 'priority' || s.field === 'tag' || s.field === 'project')
    )
    if (kept.length) out[id] = kept.map((s) => ({ field: s.field, value: s.value }) as Suggestion)
  }
  return out
}

const same = (a: Suggestion, b: Suggestion): boolean => a.field === b.field && a.value === b.value

/** `todo`'s suggestions with `add` added: one priority and one project (the newest wins), up to TRIAGE_TAGS_MAX labels, none the to-do has already. */
export function withSuggestion(all: Suggestions, todo: Pick<Todo, 'id' | 'priority' | 'tags' | 'project'>, add: Suggestion): Suggestions {
  if (add.field === 'priority' && todo.priority === add.value) return all
  if (add.field === 'tag' && todo.tags.includes(add.value)) return all
  if (add.field === 'project' && todo.project?.toLowerCase() === add.value.toLowerCase()) return all
  const old = all[todo.id] ?? []
  const kept = old.filter((s) => !(add.field !== 'tag' && s.field === add.field) && !same(s, add))
  if (add.field === 'tag' && kept.filter((s) => s.field === 'tag').length >= TRIAGE_TAGS_MAX) return all
  const next = { ...all, [todo.id]: [...kept, add] }
  const ids = Object.keys(next)
  for (const id of ids.slice(0, Math.max(0, ids.length - TRIAGE_TODOS_MAX))) delete next[id]
  return next
}

/** The list without `gone`: after Accept or Dismiss. */
export function withoutSuggestion(all: Suggestions, id: string, gone: Suggestion): Suggestions {
  const rest = (all[id] ?? []).filter((s) => !same(s, gone))
  const next = { ...all }
  if (rest.length) next[id] = rest
  else delete next[id]
  return next
}

/** What an agent asked to triage a to-do is told: not to do it, what it may suggest and from what, and the line that adds one suggestion. */
export function triageFooter(ref: string, inbox: string, known: { projects: readonly string[]; tags: readonly string[] }): string {
  return [
    'Triage this to-do and change no files; read the code or its history only when the title is not enough. Do not report this to-do done or stuck.',
    'Suggest only what is missing: a priority (high, med or low), up to 5 short labels, and a project.',
    known.projects.length ? `Projects to choose from: ${known.projects.map(promptLine).join(', ')}. Suggest no other project.` : 'There is no project to choose from: suggest none.',
    known.tags.length ? `Labels already in use, which you should prefer: ${known.tags.map(promptLine).join(', ')}.` : '',
    'Report each suggestion with one command, plain, no single quotes inside:',
    `echo 'suggest ${ref} priority=high' >> "${inbox}"`,
    `echo 'suggest ${ref} tag=bug' >> "${inbox}"`,
    `echo 'suggest ${ref} project=<one of the projects>' >> "${inbox}"`
  ]
    .filter(Boolean)
    .join('\n')
}

export function triagePrompt(todo: Todo, folder: string | null | undefined, footer: string): string {
  return `Triage this Dandori to-do: suggest its priority, labels and project; do not do it.\n\n${agentPrompt(todo, folder, footer)}`
}
