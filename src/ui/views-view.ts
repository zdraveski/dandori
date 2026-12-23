// The Views button on the filter line, its menu, and the line under it (a name to type, Undo, what is gone).
import { sameFilters, TODAY_VIEW, VIEW_NAME_MAX, type SavedView, type ViewFilters } from '../views'
import { esc } from './markdown'
import { DUE_ICON, menuHtml, PENCIL_ICON, TRASH_ICON, type MenuItem } from './view'
import { MARK } from './icons'

export type ViewNote =
  /**
   * `id`: the view being renamed, or empty for a new one. `name`: what the box opens with. What is typed stays in the
   * field and is read on Save: copied back here it would change the box's HTML, and the next redraw swap the input.
   */
  | { kind: 'name'; id: string; readonly name: string }
  | { kind: 'text'; text: string }
  | { kind: 'deleted'; view: SavedView; index: number }

const ICON = '<svg class="views-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5h7v11l-3.5-2.6-3.5 2.6z"/></svg>'

/** What Update sends: the filters in effect. The board has no status tab (`noTab`), so there the view keeps its own. */
export const updatedFilters = (view: ViewFilters, now: ViewFilters, noTab: boolean): ViewFilters => (noTab ? { ...now, filter: view.filter } : now)

/** One send at a time: another asked while one is on its way is dropped (null), as a double Enter would be. */
export function oneAtATime(): <T>(send: () => Promise<T>) => Promise<T> | null {
  let busy = false
  return (send) => {
    if (busy) return null
    busy = true
    return send().finally(() => {
      busy = false
    })
  }
}

/** The view the list shows now: the one last applied when it still matches, else the first that does. */
export function viewInEffect(views: readonly SavedView[], now: ViewFilters, applied: string, noTab: boolean): SavedView | null {
  const matching = [TODAY_VIEW, ...views].filter((v) => sameFilters(v, now, noTab))
  return matching.find((v) => v.id === applied) ?? matching[0] ?? null
}

/** Picks: `view:<id>` applies; `save`; `update`, `rename` and `delete` act on your own view last applied. */
export function viewItems(views: readonly SavedView[], now: ViewFilters, applied: string, noTab: boolean): MenuItem[] {
  const items: MenuItem[] = [TODAY_VIEW, ...views].map((v) => ({ value: `view:${v.id}`, label: v.name, group: 'Views', ...(v.id === TODAY_VIEW.id ? { mark: DUE_ICON.today } : {}) }))
  items.push({ value: 'save', label: 'Save current filters…', mark: MARK.viewSave, divider: true })
  const mine = views.find((v) => v.id === applied)
  if (mine) {
    if (!sameFilters(mine, now, noTab)) items.push({ value: 'update', label: `Update “${mine.name}” to these filters`, mark: MARK.viewUpdate })
    items.push({ value: 'rename', label: `Rename “${mine.name}”…`, mark: PENCIL_ICON }, { value: 'delete', label: `Delete “${mine.name}”`, mark: TRASH_ICON, danger: true })
  }
  return items
}

export function viewsMenuHtml(views: readonly SavedView[], now: ViewFilters, applied: string, noTab: boolean, open: boolean, active: number): string {
  const on = viewInEffect(views, now, applied, noTab)
  const label = on ? `Views: ${on.name}` : 'Views'
  const trigger = `${ICON}<span class="views-label">${esc(on ? on.name : 'Views')}</span>`
  return menuHtml('views', trigger, viewItems(views, now, applied, noTab), on ? `view:${on.id}` : '', open, active, `views-menu${on ? ' is-on' : ''}`, label, '', label)
}

const close = (label: string): string => `<button class="text-btn" type="button" data-action="view-note-close">${label}</button>`

export function viewNoteHtml(note: ViewNote | null): string {
  if (!note) return ''
  if (note.kind === 'text') return `<span>${esc(note.text)}</span>${close('Dismiss')}`
  if (note.kind === 'deleted')
    return `<span>Deleted view ${esc(note.view.name)}.</span><span class="view-note-actions"><button class="text-btn" type="button" data-action="view-undo">Undo</button>${close('Dismiss')}</span>`
  return `<input id="view-name" class="tag-add view-name" type="text" aria-label="View name" placeholder="View name" maxlength="${VIEW_NAME_MAX}" autocomplete="off" value="${esc(note.name)}"><span class="view-note-actions"><button class="text-btn" type="button" data-action="view-name-save">Save</button>${close('Cancel')}</span>`
}
