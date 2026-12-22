import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { platform, tmpdir } from 'node:os'
import { afterEach, assert, test } from 'orca/testing'
import { inBatches, insideRoot, readText, saveBeside, writeAtomic } from './filesync'

let dir: string | undefined
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})
const temp = async (): Promise<string> => (dir = await mkdtemp(`${tmpdir()}/dandori-fs-`))

/** False where this account may not create a file symlink (Windows without developer mode). */
const linked = (target: string, path: string): Promise<boolean> =>
  symlink(target, path, 'file').then(
    () => true,
    (error: { code?: string }) => {
      if (error.code === 'EPERM') return false
      throw error
    }
  )

test('a file that is not UTF-8 is not read, so it is never written back with its characters lost', async () => {
  const at = `${await temp()}/a.md`
  // Windows-1252 `Café`, then UTF-16 as PowerShell 5.1's `>` writes it.
  for (const bytes of [[0x43, 0x61, 0x66, 0xe9], [0xff, 0xfe, 0x61, 0x00]]) {
    await writeFile(at, new Uint8Array(bytes))
    await assert.rejects(readText(at), /not UTF-8/)
  }
  await writeFile(at, '\uFEFFCafé')
  assert.equal(await readText(at), '\uFEFFCafé', 'a byte order mark stays')
  assert.equal(await readText(`${dir}/none.md`), null)
})

test('a file over the size cap, or no regular file, is not read', async () => {
  const at = `${await temp()}/big.md`
  await writeFile(at, 'a'.repeat(10 * 1024 * 1024 + 1))
  await assert.rejects(readText(at), /too large/)
  await mkdir(`${dir}/folder.md`, { recursive: true })
  await assert.rejects(readText(`${dir}/folder.md`), /not a regular file/)
})

test('a file whose name is near the limit is still written', async () => {
  const at = `${await temp()}/${'x'.repeat(248)}.md`
  await writeAtomic(at, 'new')
  assert.equal(await readFile(at, 'utf8'), 'new')
  assert.equal((await readdir(dir!)).length, 1)
})

test('writing a symlinked file updates its target and keeps the link and mode', async () => {
  await mkdir(`${await temp()}/repo/.git`, { recursive: true })
  const real = `${dir}/repo/real.md`
  const link = `${dir}/repo/TODO.md`
  await writeFile(real, 'old')
  await chmod(real, 0o600)
  if (!(await linked(real, link))) return
  await writeAtomic(link, 'new')
  assert.equal(await readFile(real, 'utf8'), 'new')
  await writeFile(real, 'outside')
  assert.equal(await readFile(link, 'utf8'), 'outside', 'still a link')
  if (platform() !== 'win32') assert.equal((await stat(real)).mode & 0o777, 0o600)
})

test('a symlinked file whose target is outside its repository is not written', async () => {
  await mkdir(`${await temp()}/repo/.git`, { recursive: true })
  const outside = `${dir}/diary.md`
  await writeFile(outside, 'mine')
  if (!(await linked(outside, `${dir}/repo/TODO.md`))) return
  await assert.rejects(writeAtomic(`${dir}/repo/TODO.md`, 'new'), /outside the repository/)
  assert.equal(await readFile(outside, 'utf8'), 'mine')
})

test('inBatches runs at most `size` at once and keeps the order', async () => {
  let running = 0
  let most = 0
  const out = await inBatches(
    [5, 1, 4, 2, 3],
    async (n) => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setTimeout(resolve, n))
      running--
      return n * 10
    },
    2
  )
  assert.deepEqual(out, [50, 10, 40, 20, 30])
  assert.equal(most, 2)
})

test('insideRoot rejects .git paths, non-existent .. escapes, and case-variant .GIT under missing roots', async () => {
  const root = `${await temp()}/repo`
  await mkdir(`${root}/.git/hooks`, { recursive: true })
  assert.equal(await insideRoot(root, `${root}/todos/a.md`), true)
  assert.equal(await insideRoot(root, `${root}/.git/hooks/pre-commit`), false)
  assert.equal(await insideRoot(root, `${root}/sub/.git/config`), false)
  assert.equal(await insideRoot(root, `${root}/missing/../../outside.md`), false)
  assert.equal(await insideRoot(`${dir}/missing`, `${dir}/other/a.md`), false)
  assert.equal(await insideRoot(`${dir}/missing`, `${dir}/missing/todos/a.md`), true)
  assert.equal(await insideRoot(`${dir}/missing`, `${dir}/missing/.GIT/hooks/pre-commit`), false)
})

test('readText refuses a symlink or symlinked parent folder whose target escapes its repository', async () => {
  const root = `${await temp()}/repo`
  await mkdir(`${root}/.git`, { recursive: true })
  const secret = `${dir}/secret.txt`
  await writeFile(secret, 'top-secret')
  if (await linked(secret, `${root}/secret.md`)) {
    await assert.rejects(readText(`${root}/secret.md`), /outside the repository/)
  }
  const outsideDir = `${dir}/outside`
  await mkdir(outsideDir, { recursive: true })
  await writeFile(`${outsideDir}/config.json`, '{"prefix":"X"}')
  const dirLinked = await symlink(outsideDir, `${root}/.dandori`, platform() === 'win32' ? 'junction' : 'dir').then(
    () => true,
    (error: { code?: string }) => (error.code === 'EPERM' ? false : Promise.reject(error))
  )
  if (dirLinked) {
    await assert.rejects(readText(`${root}/.dandori/config.json`), /outside the repository/)
  }
})

test('saveBeside handles uppercase .MD, CRLF equivalence, and unreadable slots without looping', async () => {
  const root = await temp()
  const upper = `${root}/A.MD`
  await writeFile(upper, 'first\r\nline')
  assert.equal(await saveBeside(upper, 'first\nline'), upper, 'CRLF matches LF')
  await mkdir(`${root}/A-2.MD`, { recursive: true })
  const saved = await saveBeside(upper, 'second')
  assert.equal(saved, `${root}/A-3.MD`, 'skips unreadable dir and advances counter')
  assert.equal(await readFile(saved, 'utf8'), 'second')
})
