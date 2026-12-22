// Types of next.mjs for the worker (src/run.ts, src/amend.ts).
import type { Todo } from '../src/model'

export const WAIT: string
export const BLOCK: string
export function splitHead(notes: string): { head: string[]; body: string[] }

export function childrenOf(all: readonly Todo[], parentId: string): Todo[]
export function nextStep(kids: readonly Todo[], list: readonly Todo[]): { review: Todo[]; doing: Todo | null; free: Todo | null; skipped: string[] }
export function stepAfter(kids: readonly Todo[], doneId: string, list: readonly Todo[], againId?: string): { free: Todo | null; skipped: string[] }
