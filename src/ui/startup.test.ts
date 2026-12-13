import { assert, test } from 'orca/testing'
import { readEach, together } from './startup'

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
