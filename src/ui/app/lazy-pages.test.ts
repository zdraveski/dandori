import { afterEach, assert, test } from 'orca/testing'
import {
  cachedCalendar,
  cachedGuide,
  cachedReport,
  clearColdError,
  clearGuideError,
  coldError,
  guideError,
  lazyLoaders,
  loadCalendar,
  loadGuide,
  loadReport,
  resetLazyPages
} from './lazy-pages'

const origGuide = lazyLoaders.guide
const origCold = lazyLoaders.cold

afterEach(() => {
  lazyLoaders.guide = origGuide
  lazyLoaders.cold = origCold
  resetLazyPages()
})

test('lazy-pages: deduplicates concurrent loads and caches resolved modules', async () => {
  let guideCalls = 0
  let coldCalls = 0
  const fakeGuide = { marker: 'guide' } as unknown as Awaited<ReturnType<typeof origGuide>>
  const fakeCold = { marker: 'cold' } as unknown as Awaited<ReturnType<typeof origCold>>
  lazyLoaders.guide = async () => {
    guideCalls++
    return fakeGuide
  }
  lazyLoaders.cold = async () => {
    coldCalls++
    return fakeCold
  }

  const [g1, g2] = await Promise.all([loadGuide(), loadGuide()])
  assert.equal(guideCalls, 1)
  assert.equal(g1, fakeGuide)
  assert.equal(g2, fakeGuide)
  assert.equal(cachedGuide(), fakeGuide)

  const [r1, c1] = await Promise.all([loadReport(), loadCalendar()])
  assert.equal(coldCalls, 1, 'report and calendar share one cold chunk load')
  assert.equal(r1, fakeCold)
  assert.equal(c1, fakeCold)
  assert.equal(cachedReport(), fakeCold)
  assert.equal(cachedCalendar(), fakeCold)
})

test('lazy-pages: records failure to stop retry storms and recovers on explicit retry or error clear', async () => {
  let guideCalls = 0
  let failGuide = true
  const fakeGuide = { marker: 'ok' } as unknown as Awaited<ReturnType<typeof origGuide>>
  lazyLoaders.guide = async () => {
    guideCalls++
    if (failGuide) throw new Error('chunk 404')
    return fakeGuide
  }

  await assert.rejects(() => loadGuide(), /chunk 404/)
  assert.equal(guideCalls, 1)
  assert.equal(guideError()?.message, 'chunk 404')

  // Subsequent non-retry calls reject immediately without re-invoking import().
  await assert.rejects(() => loadGuide(), /chunk 404/)
  assert.equal(guideCalls, 1, 'no retry storm while error is recorded')

  // Explicit retry clears the error and succeeds.
  failGuide = false
  const loaded = await loadGuide(true)
  assert.equal(loaded, fakeGuide)
  assert.equal(guideCalls, 2)
  assert.equal(guideError(), null)

  // Same retry-storm guard + clearColdError recovery for cold chunk.
  let coldCalls = 0
  let failCold = true
  const fakeCold = { marker: 'cold-ok' } as unknown as Awaited<ReturnType<typeof origCold>>
  lazyLoaders.cold = async () => {
    coldCalls++
    if (failCold) throw new Error('cold failed')
    return fakeCold
  }
  await assert.rejects(() => loadReport(), /cold failed/)
  assert.equal(coldError()?.message, 'cold failed')
  await assert.rejects(() => loadCalendar(), /cold failed/)
  assert.equal(coldCalls, 1, 'cold chunk does not loop on repeated redraws')

  failCold = false
  clearColdError()
  assert.equal(coldError(), null)
  assert.equal(await loadCalendar(), fakeCold)
  assert.equal(coldCalls, 2)

  // clearGuideError clears recorded guide error cleanly.
  clearGuideError()
  assert.equal(guideError(), null)
})
