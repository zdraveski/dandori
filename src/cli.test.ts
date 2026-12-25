import { mkdir, mkdtemp, readdir, readFile, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { afterEach, assert, test } from 'orca/testing'
import { checkCliRequest, cliDirOf, cliFiles, cliPointerOf, makeCliDir, serveRequests, waiting, writePointer } from './cli'
// @ts-expect-error the CLI is plain JavaScript, with no types
import { fileRequest, run } from '../bin/dandori.mjs'

let dir: string | undefined
afterEach(async () => {
  cliFiles.rename = rename
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  dir = undefined
})

const ID = 'install0000000a1'
const locked = (code: string): Error => Object.assign(new Error(code), { code })

test('writePointer retries transient EPERM/EACCES/EBUSY and writes the pointer cleanly', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-cli-unit-`)
  await mkdir(`${dir}/.dandori`, { recursive: true })
  let tries = 0
  cliFiles.rename = async (from, to) => {
    if (tries < 3) throw locked(['EPERM', 'EACCES', 'EBUSY'][tries++])
    await rename(from, to)
  }
  await writePointer(dir, ID)
  assert.equal(tries, 3)
  assert.equal(await readFile(cliPointerOf(dir), 'utf8'), ID)
  assert.deepEqual(await readdir(`${dir}/.dandori`), ['cli.id'])
})

test('writePointer cleans up its temp file when rename fails permanently', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-cli-unit-`)
  await mkdir(`${dir}/.dandori`, { recursive: true })
  cliFiles.rename = async () => {
    throw locked('EIO')
  }
  await assert.rejects(writePointer(dir, ID), /EIO/)
  assert.deepEqual(await readdir(`${dir}/.dandori`), [])
})

test('checkCliRequest allows todos.add with by and status backlog, and rejects disallowed fields', () => {
  checkCliRequest('todos.add', { text: 'Sub ^AR-1', status: 'backlog', by: 'Claude' })
  checkCliRequest('todos.add', { text: 'Task', by: 'Claude' })
  assert.throws(() => checkCliRequest('todos.add', { text: 'Task', status: 'doing' }), /status must be one of backlog/)
  assert.throws(() => checkCliRequest('todos.add', { text: 'Task', project: 'Web' }), /does not send project/)
})

test('file channel serves CLI add with ^PARENT and --by end-to-end', async () => {
  dir = await mkdtemp(`${tmpdir()}/dandori-cli-unit-`)
  const cliDir = cliDirOf(dir, ID)
  await makeCliDir(cliDir)
  await writePointer(dir, ID)

  const seen: Array<[string, unknown]> = []
  let stop = false
  const pump = (async () => {
    while (!stop) {
      const pending = await waiting(cliDir)
      if (pending?.requests.length) {
        await serveRequests(cliDir, pending.requests, async (name, data) => {
          seen.push([name, data])
          if (name === 'todos.add') return { id: 'id-sub', ref: 'AR-2', title: 'Sub', status: 'backlog', priority: null, parentId: 'id-parent' }
          if (name === 'todos.get') {
            return {
              id: 'id-sub',
              ref: 'AR-2',
              title: 'Sub',
              status: 'backlog',
              priority: null,
              parentId: 'id-parent',
              parent: { id: 'id-parent', ref: 'AR-1', title: 'Parent' }
            }
          }
          throw new Error(`unexpected ${name}`)
        })
      }
      await new Promise((r) => setTimeout(r, 5))
    }
  })()

  const out: string[] = []
  const err: string[] = []
  try {
    const code = await run(['add', 'Sub ^AR-1', '--by', 'Claude'], {
      request: fileRequest(dir, { timeout: 3000, poll: 5 }),
      env: {},
      out: (s: string) => out.push(s),
      err: (s: string) => err.push(s)
    })
    assert.equal(code, 0, err.join('\n'))
  } finally {
    stop = true
    await pump
  }

  assert.deepEqual(seen[0], ['todos.add', { text: 'Sub ^AR-1', status: 'backlog', by: 'Claude' }])
  assert.equal(out.join('\n'), 'AR-2 backlog - Sub (^AR-1)')
  assert.deepEqual(await readdir(cliDir), [])
})
