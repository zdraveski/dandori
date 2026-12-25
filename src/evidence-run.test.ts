import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { platform, tmpdir } from 'node:os'
import { afterEach, assert, test } from 'orca/testing'
import { createEvidenceRunner } from './evidence-run'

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
