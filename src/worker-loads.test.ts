import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as workerModule from './worker'

// Under the wait below: a write pass left from one refresh was counted in the next, or not, as the machine was busy.
workerModule.filesDebounce.ms = 20

/** How often the stored list is read by a refresh that finds nothing new, with `count` connected projects. */
async function listReads(count: number): Promise<number> {
  const dir = (await mkdtemp(`${tmpdir()}/dandori-loads-`)).replace(/\\/g, '/')
  const names = Array.from({ length: count }, (_, i) => `p${i}`)
  for (const name of names) await mkdir(`${dir}/${name}/.git`, { recursive: true })
  let reads = 0
  let lastGet = 0
  const worker = await mountWorker(
    {
      default: (orca: Parameters<typeof workerModule.default>[0]) =>
        workerModule.default({ ...orca, storage: { ...orca.storage, get: (key: string) => ((lastGet = performance.now()), key === 'todos' && reads++, orca.storage.get(key)) } }),
      deactivate: workerModule.deactivate
    },
    {
      host: mockHost({
        storage: { 'folders.migrated': true, projects: names.map((name) => ({ name, color: 'gray', repo: name, folder: '.dandori/todos', createdAt: 1 })) },
        results: {
          'workspace.list': {
            workspaces: names.map((name) => ({ id: name, kind: 'worktree', name: 'main', project: name, projectId: name, path: `${dir}/${name}`, branch: 'main', hostId: 'local' })),
            truncated: false
          },
          'agents.list': { agents: [] },
          'statusBar.update': {}
        }
      })
    }
  )
  /** Until the worker, with its write pass, has read nothing stored for 300 ms. */
  const settle = async (): Promise<void> => {
    lastGet = performance.now()
    while (performance.now() - lastGet < 300) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  try {
    for (const name of names) await worker.request('todos.add', { text: `One +${name}` })
    await worker.request('todos.refresh')
    await settle()
    reads = 0
    await worker.request('todos.refresh')
    await settle()
    return reads
  } finally {
    await worker.deactivate()
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
}

test('writing the folders reads the stored list no more often with more projects', async () => {
  assert.equal(await listReads(4), await listReads(1))
})
