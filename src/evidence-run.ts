// Worker-only runner for on-demand Review evidence: read-only local git diff/untracked files and optional gh pr view.
// Never imported by the panel (uses node:child_process). Always shell: false, --no-ext-diff, non-interactive env, bounded output and timeout.
import { spawn, type ChildProcess } from 'node:child_process'
import { platform } from 'node:os'
import { parsePrJson, parseShortstat, parseUntracked, safeRef, type Evidence, type PrInfo } from './evidence'

const OUTPUT_MAX = 64 * 1024
const GIT_TIMEOUT_MS = 2500
const GH_TIMEOUT_MS = 4000

const SAFE_ENV = (): Record<string, string | undefined> => ({
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  GIT_OPTIONAL_LOCKS: '0',
  GH_PROMPT_DISABLED: '1',
  NO_COLOR: '1'
})

function killTree(pid: number): void {
  if (platform() === 'win32') spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined)
  else
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // Already gone.
    }
}

type ExecResult = { ok: true; stdout: string } | { ok: false }

export type EvidenceRunner = {
  collect(cwd: string, options?: { includePr?: boolean; now?: number }): Promise<Evidence | null>
  stopAll(): void
}

/** Creates an evidence runner that tracks active child processes so `deactivate()` can terminate them cleanly. */
export function createEvidenceRunner(): EvidenceRunner {
  const active = new Set<() => void>()
  let gen = 0

  const execArgv = (cmd: string, args: readonly string[], cwd: string, timeoutMs: number, myGen: number): Promise<ExecResult> =>
    new Promise((resolve) => {
      if (myGen !== gen) return resolve({ ok: false })
      let stdout = ''
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      let exitTimer: ReturnType<typeof setTimeout> | undefined
      let child: ChildProcess | undefined
      const finish = (result: ExecResult): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        clearTimeout(exitTimer)
        active.delete(stop)
        resolve(result)
      }
      const stop = (): void => {
        if (child?.pid !== undefined) killTree(child.pid)
        finish({ ok: false })
      }
      try {
        child = spawn(cmd, args, {
          cwd,
          shell: false,
          windowsHide: true,
          detached: platform() !== 'win32',
          stdio: ['ignore', 'pipe', 'pipe'],
          env: SAFE_ENV()
        })
        active.add(stop)
        child.stdout?.setEncoding('utf8')
        child.stdout?.on('data', (chunk: unknown) => {
          const text = String(chunk)
          if (stdout.length < OUTPUT_MAX) stdout += text.slice(0, OUTPUT_MAX - stdout.length)
        })
        // Drain stderr so a noisy tool never blocks on a full pipe.
        child.stderr?.on('data', () => undefined)
        child.on('error', () => finish({ ok: false }))
        const ended = (code: number | null): void => finish(code === 0 ? { ok: true, stdout } : { ok: false })
        child.on('close', ended)
        child.on('exit', (code) => {
          exitTimer = setTimeout(() => {
            if (settled) return
            if (platform() !== 'win32') stop()
            child?.stdout?.destroy()
            child?.stderr?.destroy()
            ended(code)
          }, 1000)
        })
        timer = setTimeout(() => {
          stop()
          finish({ ok: false })
        }, timeoutMs)
      } catch {
        finish({ ok: false })
      }
    })

  const resolveBase = async (cwd: string, myGen: number): Promise<string | null> => {
    if (myGen !== gen) return null
    const sym = await execArgv('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], cwd, GIT_TIMEOUT_MS, myGen)
    if (myGen !== gen) return null
    if (sym.ok) {
      const ref = safeRef(sym.stdout)
      if (ref) return ref
    }
    for (const candidate of ['main', 'master']) {
      if (myGen !== gen) return null
      const has = await execArgv('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${candidate}`], cwd, GIT_TIMEOUT_MS, myGen)
      if (has.ok) return candidate
    }
    return null
  }

  const collect = async (cwd: string, options: { includePr?: boolean; now?: number } = {}): Promise<Evidence | null> => {
    const myGen = gen
    const head = await execArgv('git', ['rev-parse', '--abbrev-ref', 'HEAD'], cwd, GIT_TIMEOUT_MS, myGen)
    if (myGen !== gen) return null
    if (!head.ok) {
      // Unborn repo (0 commits) fails rev-parse HEAD; check if it is still a git work tree.
      const inside = await execArgv('git', ['rev-parse', '--is-inside-work-tree'], cwd, GIT_TIMEOUT_MS, myGen)
      if (myGen !== gen || !inside.ok || inside.stdout.trim() !== 'true') return null
      const [cached, untrackedOut] = await Promise.all([
        execArgv('git', ['diff', '--no-ext-diff', '--shortstat', '--cached'], cwd, GIT_TIMEOUT_MS, myGen),
        execArgv('git', ['ls-files', '--others', '--exclude-standard'], cwd, GIT_TIMEOUT_MS, myGen)
      ])
      if (myGen !== gen) return null
      const stat = cached.ok ? parseShortstat(cached.stdout) : null
      if (!stat) return null
      const untracked = untrackedOut.ok ? parseUntracked(untrackedOut.stdout) : 0
      return { files: stat.files, added: stat.added, removed: stat.removed, untracked, dirty: stat.files > 0 || untracked > 0, branch: null, base: null, pr: null, prChecked: options.includePr === true, checkedAt: options.now ?? Date.now() }
    }
    const rawBranch = head.stdout.trim()
    const branch = rawBranch && rawBranch !== 'HEAD' ? rawBranch : null
    const [wtDiff, untrackedOut, base] = await Promise.all([
      execArgv('git', ['diff', '--no-ext-diff', '--shortstat', 'HEAD'], cwd, GIT_TIMEOUT_MS, myGen),
      execArgv('git', ['ls-files', '--others', '--exclude-standard'], cwd, GIT_TIMEOUT_MS, myGen),
      resolveBase(cwd, myGen)
    ])
    if (myGen !== gen) return null
    const wtStat = wtDiff.ok ? parseShortstat(wtDiff.stdout) : null
    if (!wtStat) return null
    const untracked = untrackedOut.ok ? parseUntracked(untrackedOut.stdout) : 0
    let files = wtStat.files
    let added = wtStat.added
    let removed = wtStat.removed
    let dirty = files > 0 || untracked > 0

    // Base branch name stripped of origin/ for comparison against local branch.
    const baseShort = base?.replace(/^origin\//, '') ?? null
    if (!dirty && branch && base && branch !== base && branch !== baseShort) {
      const checked = safeRef(base)
      if (checked) {
        const brDiff = await execArgv('git', ['diff', '--no-ext-diff', '--shortstat', `${checked}...HEAD`], cwd, GIT_TIMEOUT_MS, myGen)
        if (myGen !== gen) return null
        const brStat = brDiff.ok ? parseShortstat(brDiff.stdout) : null
        if (brStat && brStat.files > 0) {
          files = brStat.files
          added = brStat.added
          removed = brStat.removed
          dirty = false
        }
      }
    }

    let pr: PrInfo | null = null
    const prChecked = options.includePr === true
    if (prChecked && branch && branch !== base && branch !== baseShort) {
      const gh = await execArgv('gh', ['pr', 'view', '--json', 'number,url,state,isDraft'], cwd, GH_TIMEOUT_MS, myGen)
      if (myGen !== gen) return null
      if (gh.ok) pr = parsePrJson(gh.stdout)
    }

    return { files, added, removed, untracked, dirty, branch, base: baseShort, pr, prChecked, checkedAt: options.now ?? Date.now() }
  }

  return {
    collect,
    stopAll() {
      gen++
      for (const stop of [...active]) stop()
      active.clear()
    }
  }
}
