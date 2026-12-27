// Dynamic import() lazy loaders for cold sub-pages (Guide, Standup report, Calendar) so initial panel/board open stays tiny.
type GuideMod = typeof import('../guide')
type ColdMod = typeof import('./cold-pages')

export const lazyLoaders = {
  guide: (): Promise<GuideMod> => import('../guide'),
  cold: (): Promise<ColdMod> => import('./cold-pages')
}

let guideMod: GuideMod | null = null
let guideLoad: Promise<GuideMod> | null = null
let guideErr: Error | null = null
let coldMod: ColdMod | null = null
let coldLoad: Promise<ColdMod> | null = null
let coldErr: Error | null = null

export const cachedGuide = (): GuideMod | null => guideMod
export const cachedReport = (): ColdMod | null => coldMod
export const cachedCalendar = (): ColdMod | null => coldMod
export const guideError = (): Error | null => guideErr
export const coldError = (): Error | null => coldErr
export const clearGuideError = (): void => { guideErr = null }
export const clearColdError = (): void => { coldErr = null }

/** Test helper: resets cached modules, in-flight loads, and recorded errors. */
export function resetLazyPages(): void {
  guideMod = null
  guideLoad = null
  guideErr = null
  coldMod = null
  coldLoad = null
  coldErr = null
}

export function loadGuide(retry = false): Promise<GuideMod> {
  if (guideMod) return Promise.resolve(guideMod)
  if (retry) guideErr = null
  if (guideErr) return Promise.reject(guideErr)
  return (guideLoad ??= lazyLoaders.guide().then(
    (m) => {
      guideMod = m
      guideLoad = null
      return m
    },
    (err) => {
      guideLoad = null
      guideErr = err instanceof Error ? err : new Error(String(err))
      throw guideErr
    }
  ))
}

function loadCold(retry = false): Promise<ColdMod> {
  if (coldMod) return Promise.resolve(coldMod)
  if (retry) coldErr = null
  if (coldErr) return Promise.reject(coldErr)
  return (coldLoad ??= lazyLoaders.cold().then(
    (m) => {
      coldMod = m
      coldLoad = null
      return m
    },
    (err) => {
      coldLoad = null
      coldErr = err instanceof Error ? err : new Error(String(err))
      throw coldErr
    }
  ))
}

export const loadReport = (retry = false): Promise<ColdMod> => loadCold(retry)
export const loadCalendar = (retry = false): Promise<ColdMod> => loadCold(retry)
