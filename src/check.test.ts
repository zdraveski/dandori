import { platform, tmpdir } from 'node:os'
import { afterEach, assert, test } from 'orca/testing'
import { checkProcess, createChecks, runCheck, type ChecksDeps, type Outcome, type Pending } from './check'

const realSpawn = checkProcess.spawn

afterEach(() => {
  checkProcess.spawn = realSpawn
})

const PASS = 'node -e "process.exit(0)"'

async function until(done: () => boolean, ms = 4000): Promise<boolean> {
  const deadline = Date.now() + ms
  while (!done()) {
    if (Date.now() > deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return true
}

const isDestroyed = (stream: unknown): boolean => Boolean((stream as { destroyed?: boolean } | null | undefined)?.destroyed)

test('runCheck stop() during the exitTimer window settles promptly, destroys pipes, and never runs taskkill after exit on Windows', async () => {
  let spawnedChild: ReturnType<typeof realSpawn> | undefined
  let exited = false
  let taskkillCalls = 0
  checkProcess.spawn = ((cmd: string, args: readonly string[], opts: Parameters<typeof realSpawn>[2]) => {
    if (cmd === 'taskkill') {
      taskkillCalls++
      return realSpawn(cmd, args, opts)
    }
    const child = realSpawn(cmd, args, opts)
    spawnedChild = child
    child.on('exit', () => {
      exited = true
    })
    return child
  }) as typeof realSpawn

  const holds = 'node -e "const p=require(\'child_process\').spawn(process.execPath,[\'-e\',\'setTimeout(()=>{},2500)\'],{detached:true,stdio:[\'ignore\',1,2]});p.unref();process.exit(0)"'
  let stopFn: (() => void) | undefined
  const run = runCheck(holds, tmpdir(), 30_000, (stop) => {
    stopFn = stop
  })

  assert.ok(await until(() => exited && !!stopFn, 3000), 'main process exited while grandchild holds stdout')
  const t0 = Date.now()
  stopFn!()
  const outcome = await run
  const elapsed = Date.now() - t0

  assert.deepEqual(outcome, { ok: false, why: 'it was ended' })
  assert.ok(elapsed < 500, `settled promptly (${elapsed}ms)`)
  assert.equal(isDestroyed(spawnedChild?.stdout), true)
  assert.equal(isDestroyed(spawnedChild?.stderr), true)
  if (platform() === 'win32') assert.equal(taskkillCalls, 0, 'never invokes taskkill on an already-exited Windows PID')
})

test('runCheck timeout destroys stdout and stderr pipes', async () => {
  let spawnedChild: ReturnType<typeof realSpawn> | undefined
  checkProcess.spawn = ((cmd: string, args: readonly string[], opts: Parameters<typeof realSpawn>[2]) => {
    const child = realSpawn(cmd, args, opts)
    if (cmd !== 'taskkill') spawnedChild = child
    return child
  }) as typeof realSpawn

  const outcome = await runCheck('node -e "setTimeout(()=>{},15000)"', tmpdir(), 150)
  assert.ok(!outcome.ok && /ran over/.test(outcome.why), JSON.stringify(outcome))
  assert.equal(isDestroyed(spawnedChild?.stdout), true)
  assert.equal(isDestroyed(spawnedChild?.stderr), true)
})

test('runCheck exit-0 command with lingering grandchild holding output still passes', async () => {
  const holds = 'node -e "const p=require(\'child_process\').spawn(process.execPath,[\'-e\',\'setTimeout(()=>{},2500)\'],{detached:true,stdio:[\'ignore\',1,2]});p.unref();process.exit(0)"'
  assert.deepEqual(await runCheck(holds, tmpdir(), 30_000), { ok: true })
})

test('when taskkill fails to spawn on Windows, fallback kills the child and checks.drop unblocks the next check', async () => {
  let fallbackUsed = false
  let killedChild = false
  checkProcess.spawn = ((cmd: string, args: readonly string[], opts: Parameters<typeof realSpawn>[2]) => {
    if (cmd === 'taskkill') {
      fallbackUsed = true
      const fake = {
        stdout: null,
        stderr: null,
        on(event: string, listener: (error: Error) => void) {
          if (event === 'error') queueMicrotask(() => listener(Object.assign(new Error('spawn taskkill ENOENT'), { code: 'ENOENT' })))
          return fake
        }
      }
      return fake as never
    }
    const child = realSpawn(cmd, args, opts)
    const killable = child as unknown as { kill(signal?: string): boolean }
    const origKill = killable.kill.bind(child)
    killable.kill = (signal?: string) => {
      killedChild = true
      return origKill(signal)
    }
    return child
  }) as typeof realSpawn

  let settledSecond = false
  const env = { stored: [] as Pending[] }
  const checks = createChecks({
    serial: (step) => step(),
    read: async () => env.stored,
    write: async (pending) => void (env.stored = pending),
    target: async (p) => (p.id === 'slow' ? { command: 'node -e "setTimeout(()=>{},15000)"', cwd: tmpdir() } : { command: PASS, cwd: tmpdir() }),
    settle: async (p) => {
      if (p.id === 'fast') settledSecond = true
    },
    log: () => undefined,
    timing: { ms: 10_000 }
  })

  const base: Pending = { id: 'slow', cli: false, by: null, text: '', status: 'doing', project: 'web' }
  const t0 = Date.now()
  await checks.add([base, { ...base, id: 'fast' }])
  await new Promise((resolve) => setTimeout(resolve, 150))
  await checks.drop('slow')
  assert.ok(await until(() => settledSecond, 4000), 'second check settled promptly')
  assert.ok(Date.now() - t0 < 5000)
  if (platform() === 'win32') {
    assert.equal(fallbackUsed, true, 'taskkill error path ran')
    assert.equal(killedChild, true, 'fallback called child.kill')
  }
  checks.stop()
})

function fakeChecks(over: Partial<ChecksDeps> = {}) {
  const env = { stored: [] as Pending[], settled: [] as { pending: Pending; outcome: Outcome }[], logs: [] as string[] }
  const checks = createChecks({
    serial: (step) => step(),
    read: async () => env.stored,
    write: async (pending) => void (env.stored = pending),
    target: async () => ({ why: 'no folder' }),
    settle: async (pending, outcome) => void env.settled.push({ pending, outcome }),
    log: (line) => void env.logs.push(line),
    timing: { ms: 1000 },
    ...over
  })
  return { env, checks }
}

test('checks.restore() continues past settle errors and retains failed entries across subsequent checks.add() calls', async () => {
  const p1: Pending = { id: 'a1', cli: false, by: null, text: 'one', status: 'doing', project: 'web' }
  const p2: Pending = { id: 'a2', cli: false, by: null, text: 'two', status: 'doing', project: 'web' }
  const p3: Pending = { id: 'a3', cli: false, by: null, text: 'three', status: 'doing', project: 'web' }

  let settledP2 = false
  let settledP3 = false
  const storedDuringP3: string[][] = []
  const { env, checks } = fakeChecks({
    target: async (p) => {
      if (p.id === 'a3') storedDuringP3.push(env.stored.map((item) => item.id))
      return { why: 'no folder' }
    },
    settle: async (p) => {
      if (p.id === 'a1') throw new Error('storage write failed')
      if (p.id === 'a2') settledP2 = true
      if (p.id === 'a3') settledP3 = true
    }
  })
  env.stored = [p1, p2]

  await checks.restore()
  assert.equal(settledP2, true, 'p2 was settled despite p1 failing')
  assert.deepEqual(env.stored.map((p) => p.id), ['a1'], 'failed p1 stays stored')
  assert.ok(env.logs.some((l) => l.includes('storage write failed')))

  await checks.add([p3])
  assert.ok(await until(() => settledP3, 2000), 'p3 finished')
  assert.deepEqual(storedDuringP3, [['a1', 'a3']], 'p1 retained alongside p3 while p3 runs')
  assert.deepEqual(env.stored.map((p) => p.id), ['a1'], 'p1 still retained after p3 completes')

  await checks.drop('a1')
  assert.deepEqual(env.stored, [], 'drop clears unsettled entry')
})
