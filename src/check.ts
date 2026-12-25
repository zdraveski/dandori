// A project's check command: it must pass before an agent's `done` ticks a to-do. Only the panel sets it, so no
// repo file, report or CLI request can name what runs. An agent can still change what the command itself does.
import { spawn } from 'node:child_process'
import { platform } from 'node:os'
import { cleanCheck, CHECK_MAX } from './check-command'
import { redactSecrets } from './redact'
import { UNSAFE_TEXT } from './untrusted'

export { cleanCheck, CHECK_MAX }

export const CHECKS_KEY = 'checks'
/** How much of the output is held while the command runs, and how much of its end a failure shows. */
const OUTPUT_KEPT = 4000
const TAIL_MAX = 200

/** A `done` waiting on its check. `cli`: it came from the agent CLI, with `by` as its `--by`. `status` and `project`: the to-do's when it was held. */
export type Pending = { id: string; cli: boolean; by: string | null; text: string; status: string; project: string }

/** You have moved the to-do since its `done`: back to Backlog or Ready, or to another project. The `done` no longer counts. */
export const overtaken = (pending: Pending, todo: { status: string; project: string | null }): boolean =>
  (todo.project ?? '') !== pending.project || (todo.status !== pending.status && (todo.status === 'backlog' || todo.status === 'ready'))
export type Outcome = { ok: true } | { ok: false; why: string }
const UNSAVED: Outcome = { ok: false, why: 'its result could not be saved; mark it done again' }
/** Where a to-do's check runs, or why it cannot; null when there is nothing left to check. */
export type Target = { command: string; cwd: string } | { why: string } | null

export const parsePending = (value: unknown): Pending[] =>
  Array.isArray(value)
    ? value.flatMap((item: unknown): Pending[] => {
        const r = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {}
        if (typeof r.id !== 'string' || !r.id) return []
        return [{ id: r.id, cli: r.cli === true, by: typeof r.by === 'string' ? r.by : null, text: typeof r.text === 'string' ? r.text : '', status: typeof r.status === 'string' ? r.status : '', project: typeof r.project === 'string' ? r.project : '' }]
      })
    : []

/** The end of a command's output as one short line, without terminal colour codes or hidden characters, and never from inside an emoji. */
export function tailOf(output: string): string {
  const cleaned = redactSecrets(output.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, ''))
  const lines = cleaned
    .split(/\r?\n|\r/)
    .map((l) => l.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(UNSAFE_TEXT, '').trim())
    .filter(Boolean)
  return lines.slice(-3).join(' | ').slice(-TAIL_MAX).replace(/^[\udc00-\udfff]/, '')
}

/** The process calls runCheck makes; tests swap spawn to inspect taskkill and pipes. */
export const checkProcess = { spawn }

/** Ends the command and everything it started: a shell's children outlive it otherwise. */
function killTree(pid: number, fallback: () => void = () => undefined): void {
  if (platform() === 'win32') {
    const runFallback = (): void => {
      try {
        fallback()
      } catch {
        // Already gone.
      }
    }
    try {
      checkProcess.spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', runFallback)
    } catch {
      runFallback()
    }
  } else
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // Already gone.
    }
}

/** Runs `command` in a shell in `cwd`. `started` gets a way to end it early. */
export function runCheck(command: string, cwd: string, timeoutMs: number, started: (stop: () => void) => void = () => undefined): Promise<Outcome> {
  return new Promise((resolve) => {
    let output = ''
    let settled = false
    let exited = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let exitTimer: ReturnType<typeof setTimeout> | undefined
    let child: ReturnType<typeof spawn> | undefined
    const done = (outcome: Outcome): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(exitTimer)
      child?.stdout?.destroy()
      child?.stderr?.destroy()
      resolve(outcome)
    }
    const failed = (why: string): void => {
      const tail = tailOf(output)
      done({ ok: false, why: tail ? `${why}: ${tail}` : why })
    }
    try {
      child = checkProcess.spawn(command, [], { cwd, shell: true, windowsHide: true, detached: platform() !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
      const keep = (chunk: unknown): void => {
        output = (output + String(chunk)).slice(-OUTPUT_KEPT)
      }
      // Each pipe decodes as it reads, so a character split across two chunks stays whole.
      child.stdout?.setEncoding('utf8')
      child.stderr?.setEncoding('utf8')
      child.stdout?.on('data', keep)
      child.stderr?.on('data', keep)
      const kill = (): void => {
        if (settled || child?.pid === undefined) return
        // On Windows a pid that has exited may already be another program's, and its children cannot be found by it.
        if (platform() === 'win32' && exited) return
        killTree(child.pid, () => void (child as unknown as { kill?: (signal: string) => boolean } | undefined)?.kill?.('SIGKILL'))
      }
      const stop = (): void => {
        kill()
        done({ ok: false, why: 'it was ended' })
      }
      child.on('error', (error) => failed(`it did not start (${error.message})`))
      const ended = (code: number | null): void => (code === 0 ? done({ ok: true }) : failed(code === null ? 'it was ended' : `exit ${code}`))
      child.on('close', ended)
      // Something it started may hold the output open: a moment for the last of it, then that goes too.
      child.on('exit', (code) => {
        exited = true
        if (settled) return
        exitTimer = setTimeout(() => {
          if (settled) return
          if (platform() !== 'win32') kill()
          ended(code)
        }, 1000)
      })
      timer = setTimeout(() => {
        kill()
        failed(`it ran over ${Math.round(timeoutMs / 1000)} seconds`)
      }, timeoutMs)
      started(stop)
    } catch (error) {
      failed(`it did not start (${(error as Error).message})`)
    }
  })
}

export type ChecksDeps = {
  serial<T>(step: () => Promise<T>): Promise<T>
  read(): Promise<unknown>
  write(pending: Pending[]): Promise<void>
  /** Called inside `serial`. */
  target(pending: Pending): Promise<Target>
  /** Ticks the to-do, or says why not. Called inside `serial`. */
  settle(pending: Pending, outcome: Outcome): Promise<void>
  log(line: string): void
  timing: { ms: number }
}

/** The `done`s waiting on a check, run one at a time: two test runs in one folder trip over each other. */
export function createChecks(deps: ChecksDeps) {
  const waiting = new Map<string, Pending>()
  const unsettled = new Map<string, Pending>()
  let chain: Promise<void> = Promise.resolve()
  let stopCurrent: (() => void) | undefined
  let currentId: string | null = null
  let stopped = false
  const persist = (): Promise<void> => deps.write([...unsettled.values(), ...waiting.values()])

  const one = async (pending: Pending): Promise<void> => {
    if (stopped || waiting.get(pending.id) !== pending) return
    // A host that cannot answer fails the check, so the to-do does not wait for ever.
    const target = await deps.serial(() => deps.target(pending)).catch((error: unknown): Target => ({ why: error instanceof Error ? error.message : String(error) }))
    // Stopped or taken back while the host was asked: nothing is started.
    if (stopped || waiting.get(pending.id) !== pending) return
    const outcome: Outcome | null =
      target === null
        ? null
        : 'why' in target
          ? { ok: false, why: target.why }
          : await runCheck(target.command, target.cwd, deps.timing.ms, (stop) => {
              currentId = pending.id
              stopCurrent = stop
            })
    currentId = null
    stopCurrent = undefined
    await deps.serial(async () => {
      // A `stuck` since, or the worker stopping: this result counts for nothing.
      if (stopped || waiting.get(pending.id) !== pending) return
      // A host that cannot save the result: once more, and then the to-do is told that instead.
      for (const result of outcome ? [outcome, outcome, UNSAVED] : [])
        try {
          await deps.settle(pending, result)
          break
        } catch (error) {
          deps.log(`Could not save the result of a check: ${String(error)}`)
        }
      waiting.delete(pending.id)
      await persist()
    })
  }

  return {
    has: (id: string): boolean => waiting.has(id),
    /** Stores each new one and queues its check; a second `done` for a waiting to-do adds nothing. Call it inside `serial`. */
    add: async (entries: readonly Pending[]): Promise<void> => {
      const fresh = entries.filter((p) => !waiting.has(p.id) && !!waiting.set(p.id, p))
      if (!fresh.length) return
      const replaced = new Map<string, Pending>()
      for (const pending of fresh) {
        const old = unsettled.get(pending.id)
        if (old) {
          replaced.set(pending.id, old)
          unsettled.delete(pending.id)
        }
      }
      try {
        await persist()
      } catch (error) {
        // Not stored, so not queued either: left waiting, every later `done` of it would be swallowed.
        for (const pending of fresh) waiting.delete(pending.id)
        for (const [id, old] of replaced) unsettled.set(id, old)
        throw error
      }
      for (const pending of fresh) chain = chain.then(() => one(pending)).catch((error: unknown) => deps.log(`A check failed to finish: ${String(error)}`))
    },
    /** Call it inside `serial`. */
    drop: async (id: string): Promise<void> => {
      const wasWaiting = waiting.delete(id)
      const wasUnsettled = unsettled.delete(id)
      if (!wasWaiting && !wasUnsettled) return
      if (currentId === id) stopCurrent?.()
      await persist()
    },
    /** At the worker's start: a check cut off by a restart is not run again unasked. */
    restore: (): Promise<void> =>
      deps.serial(async () => {
        const left = parsePending(await deps.read())
        if (!left.length) return
        for (const pending of left) {
          if (waiting.has(pending.id)) continue
          try {
            await deps.settle(pending, { ok: false, why: 'Dandori or Orca restarted during it; mark it done again' })
            unsettled.delete(pending.id)
          } catch (error) {
            deps.log(`Could not settle a restarted check: ${String(error)}`)
            if (!waiting.has(pending.id)) unsettled.set(pending.id, pending)
          }
        }
        await persist()
      }),
    stop: (): void => {
      stopped = true
      stopCurrent?.()
    }
  }
}
