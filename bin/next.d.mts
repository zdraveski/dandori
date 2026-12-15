// Types of next.mjs for the worker (src/run.ts).
import type { Todo } from '../src/model'

export function childrenOf(all: readonly Todo[], parentId: string): Todo[]
export function nextStep(kids: readonly Todo[], list: readonly Todo[]): { review: Todo[]; doing: Todo | null; free: Todo | null; skipped: string[] }
