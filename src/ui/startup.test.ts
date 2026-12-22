import { assert, test } from 'orca/testing'
import { patiently, readEach, together } from './startup'

const deferred = () => {
  let done!: () => void
  let fail!: (error: unknown) => void
  const promise = new Promise<void>((resolve, reject) => ((done = resolve), (fail = reject)))
  return { promise, done, fail }
}
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

test('the to-do load starts beside the preferences, and draws only once they are in', async () => {
  const prefs = deferred()
  const seen: string[] = []
  const all = together(
    async () => (await prefs.promise, void seen.push('prefs')),
    async (ready) => {
      seen.push('read')
      await ready
      seen.push('draw')
    }
  )
  await tick()
  assert.deepEqual(seen, ['read'])
  prefs.done()
  await all
  assert.deepEqual(seen, ['read', 'prefs', 'draw'])
})

test('preferences that cannot be read fail the start, and the to-dos still draw', async () => {
  let drew = false
  const all = together(
    () => Promise.reject(new Error('no storage')),
    async (ready) => {
      await ready
      drew = true
    }
  )
  await assert.rejects(all, /no storage/)
  await tick()
  assert.equal(drew, true)
})

test('one preference that cannot be read leaves the others', async () => {
  const lost = new Error('no setting')
  const { values, error } = await readEach([Promise.resolve('layout'), Promise.reject(lost), Promise.resolve(false)])
  assert.deepEqual(values, ['layout', undefined, false])
  assert.equal(error, lost)
  assert.equal((await readEach([Promise.resolve(1)])).error, undefined)
})

const refused = (code: string) => Object.assign(new Error(code), { code })

test('a read Orca refuses for too many panel messages is asked again until it answers', async () => {
  let asked = 0
  const got = await patiently(async () => {
    if (++asked < 3) throw refused('rate_limited')
    return 'todos'
  }, [0, 0, 0])
  assert.equal(got, 'todos')
  assert.equal(asked, 3)
})

test('a read refused for good gives up after the last wait, and another failure is not asked again', async () => {
  for (const [code, asks] of [['rate_limited', 3], ['unavailable', 1]] as const) {
    let asked = 0
    await assert.rejects(patiently(async () => Promise.reject((asked++, refused(code))), [0, 0]), new RegExp(code))
    assert.equal(asked, asks, code)
  }
})
