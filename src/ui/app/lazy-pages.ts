// Dynamic import() lazy loaders for cold sub-pages (Guide, Standup report, Calendar) so initial panel/board open stays tiny.
type GuideMod = typeof import('../guide')
type ColdMod = typeof import('./cold-pages')

let guideMod: GuideMod | null = null
let guideLoad: Promise<GuideMod> | null = null
let coldMod: ColdMod | null = null
let coldLoad: Promise<ColdMod> | null = null

export const cachedGuide = (): GuideMod | null => guideMod
export const cachedReport = (): ColdMod | null => coldMod
export const cachedCalendar = (): ColdMod | null => coldMod

export function loadGuide(): Promise<GuideMod> {
  if (guideMod) return Promise.resolve(guideMod)
  return (guideLoad ??= import('../guide').then(
    (m) => {
      guideMod = m
      return m
    },
    (err) => {
      guideLoad = null
      throw err
    }
  ))
}

function loadCold(): Promise<ColdMod> {
  if (coldMod) return Promise.resolve(coldMod)
  return (coldLoad ??= import('./cold-pages').then(
    (m) => {
      coldMod = m
      return m
    },
    (err) => {
      coldLoad = null
      throw err
    }
  ))
}

export const loadReport = (): Promise<ColdMod> => loadCold()
export const loadCalendar = (): Promise<ColdMod> => loadCold()
