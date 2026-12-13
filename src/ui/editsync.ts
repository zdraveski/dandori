// An open text editor and the stored text under it: what it was opened with (or last synced to) tells whether the user typed anything.

/** The text an open editor shows and the stored text it last matched. */
export type EditState = { typed: string; base: string }

/**
 * The editor's state after the stored text became `stored`. Nothing typed since `base`: it takes the new stored text, so a change made
 * elsewhere (an agent, the CLI) is not shown stale and not overwritten. Typed over: the user's text stays (it is what they wrote) and `base`
 * stays too, so it still counts as edited and is sent on save.
 */
export function syncEditor(state: EditState, stored: string): EditState {
  return state.typed === state.base ? { typed: stored, base: stored } : state
}

/** What to send when the editor saves: the typed text if the user changed it since `base`, else null (nothing: the stored text may be newer). */
export function typedEdit(state: EditState): string | null {
  return state.typed === state.base ? null : state.typed
}
