import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { platform, tmpdir } from 'node:os'
import { afterEach, assert, test } from 'orca/testing'
import { createCommandRunner, createEvidenceRunner } from './evidence-run'

const dirs: string[] = []
const runner = createEvidenceRunner()

afterEach(async () => {
  runner.stopAll()
  while (dirs.length) {
    const d = dirs.pop()!
    await rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})

const gitEnv = (): Record<string, string | undefined> => ({
  ...process.env,
  GIT_CONFIG_GLOBAL: platform() === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0'
})

const git = (cwd: string, args: readonly string[]): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      cwd,
      shell: false,
      windowsHide: true,
      env: gitEnv(),
      stdio: 'ignore'
    })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`git ${args.join(' ')} exited ${code}`))))
  })

test('evidence runner returns null outside git repos and handles unborn, dirty, untracked and branch diffs', async () => {
  const nonGit = await mkdtemp(`${tmpdir()}/dandori-ev-nongit-`)
  dirs.push(nonGit)
  assert.equal(await runner.collect(nonGit), null)

  const repo = await mkdtemp(`${tmpdir()}/dandori-ev-repo-`)
  dirs.push(repo)
  await git(repo, ['init', '-b', 'main'])
  await writeFile(`${repo}/new.txt`, 'hello\n')
  const unborn = await runner.collect(repo, { now: 10 })
  assert.ok(unborn && unborn.untracked === 1 && unborn.dirty === true && unborn.branch === null)

  await git(repo, ['add', 'new.txt'])
  await git(repo, ['commit', '-m', 'init'])
  const clean = await runner.collect(repo, { now: 20 })
  assert.ok(clean && clean.files === 0 && clean.untracked === 0 && clean.dirty === false && clean.branch === 'main')

  // Untracked + modified files on a feature branch.
  await git(repo, ['checkout', '-b', 'feat/demo'])
  await writeFile(`${repo}/new.txt`, 'hello\nworld\n')
  await writeFile(`${repo}/extra.txt`, 'x\n')
  const dirty = await runner.collect(repo, { now: 30 })
  assert.ok(dirty && dirty.files === 1 && dirty.added === 1 && dirty.untracked === 1 && dirty.dirty === true && dirty.branch === 'feat/demo')

  // Committed branch delta against main.
  await git(repo, ['add', 'new.txt', 'extra.txt'])
  await git(repo, ['commit', '-m', 'work'])
  const committed = await runner.collect(repo, { now: 40 })
  assert.ok(committed && committed.files === 2 && committed.added === 2 && committed.untracked === 0 && committed.dirty === false && committed.base === 'main')
})

test('evidence runner disables core.fsmonitor from repo .git/config', async () => {
  const repo = await mkdtemp(`${tmpdir()}/dandori-ev-fsm-`)
  dirs.push(repo)
  await git(repo, ['init', '-b', 'main'])
  await writeFile(`${repo}/file.txt`, 'one\n')
  await git(repo, ['add', 'file.txt'])
  await git(repo, ['commit', '-m', 'init'])
  await writeFile(`${repo}/file.txt`, 'one\ntwo\n')

  const marker = `${repo}/fsmonitor-ran.txt`.replace(/\\/g, '/')
  await git(repo, ['config', 'core.fsmonitor', `node -e "require('node:fs').writeFileSync('${marker}','1')"`])

  const ev = await runner.collect(repo, { now: 50 })
  assert.ok(ev && ev.files === 1 && ev.added === 1 && ev.dirty === true)
  assert.equal(existsSync(marker), false)
})

test('evidence runner handles a repo containing a file named HEAD and non-English locale env vars', async () => {
  const repo = await mkdtemp(`${tmpdir()}/dandori-ev-head-`)
  dirs.push(repo)
  await git(repo, ['init', '-b', 'main'])
  await writeFile(`${repo}/HEAD`, 'not a ref\n')
  await git(repo, ['add', 'HEAD'])
  await git(repo, ['commit', '-m', 'init'])
  await writeFile(`${repo}/HEAD`, 'not a ref\nchanged\n')

  const prev = { LC_ALL: process.env.LC_ALL, LANG: process.env.LANG, LANGUAGE: process.env.LANGUAGE }
  process.env.LC_ALL = 'de_DE.UTF-8'
  process.env.LANG = 'de_DE.UTF-8'
  process.env.LANGUAGE = 'de'
  try {
    const dirty = await runner.collect(repo, { now: 60 })
    assert.ok(dirty && dirty.files === 1 && dirty.added === 1 && dirty.dirty === true)

    await git(repo, ['checkout', '-b', 'feat/head-file'])
    await git(repo, ['add', 'HEAD'])
    await git(repo, ['commit', '-m', 'update HEAD file'])
    const committed = await runner.collect(repo, { now: 70 })
    assert.ok(committed && committed.files === 1 && committed.added === 1 && committed.dirty === false && committed.base === 'main')
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})

test('command runner preserves exit-0 output when a descendant holds stdout open, and forces C locale', async () => {
  const proc = createCommandRunner({ exitGraceMs: 150 })
  const dir = await mkdtemp(`${tmpdir()}/dandori-ev-proc-`)
  dirs.push(dir)
  try {
    // Child writes stdout, spawns a short-lived grandchild inheriting stdio, and exits 0.
    // On Windows `detached: true` is needed so the grandchild inherits the pipe handle past parent exit;
    // on POSIX keeping the same process group lets `killTree(-pid)` terminate the grandchild on exitTimer.
    const script =
      "const { spawn } = require('node:child_process');" +
      "const bg = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1500)'], { detached: process.platform === 'win32', stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });" +
      'bg.unref();' +
      "process.stdout.write([process.env.LC_ALL, process.env.LANG, process.env.LANGUAGE].join(','));" +
      'process.exit(0);'
    const prev = { LC_ALL: process.env.LC_ALL, LANG: process.env.LANG, LANGUAGE: process.env.LANGUAGE }
    process.env.LC_ALL = 'de_DE.UTF-8'
    process.env.LANG = 'de_DE.UTF-8'
    process.env.LANGUAGE = 'de'
    try {
      const started = Date.now()
      const res = await proc.exec('node', ['-e', script], dir, 5000)
      const elapsed = Date.now() - started
      assert.deepEqual(res, { ok: true, stdout: 'C,C,C' })
      // Must resolve via exitTimer (~150ms after child exit) rather than waiting for the 1500ms grandchild.
      assert.ok(elapsed >= 150 && elapsed < 1300, `expected exitTimer resolution, took ${elapsed}ms`)
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  } finally {
    proc.stopAll()
  }
})

test('command runner resolves { ok: false } cleanly on timeout and stopAll()', async () => {
  const proc = createCommandRunner({ exitGraceMs: 100 })
  const dir = await mkdtemp(`${tmpdir()}/dandori-ev-stop-`)
  dirs.push(dir)
  try {
    const t0 = Date.now()
    const timedOut = await proc.exec('node', ['-e', 'setTimeout(() => {}, 10000)'], dir, 150)
    assert.deepEqual(timedOut, { ok: false })
    assert.ok(Date.now() - t0 < 2000, 'timeout should not wait for full child lifetime')

    const t1 = Date.now()
    const pending = proc.exec('node', ['-e', 'setTimeout(() => {}, 10000)'], dir, 10000)
    setTimeout(() => proc.stopAll(), 80)
    const stopped = await pending
    assert.deepEqual(stopped, { ok: false })
    assert.ok(Date.now() - t1 < 2000, 'stopAll should resolve promptly')
  } finally {
    proc.stopAll()
  }
})
