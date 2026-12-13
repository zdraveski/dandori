// The tool each agent runs now, as the worker posts it (agents.tools), for Agents now. A post can come up to 4 times a second
// for any agent in Orca, so it repaints only that section, only when a row it shows changes, and never mid-drag: a redraw would
// strip the drag's marks and a drop could nest the row. A repaint held back by a drag happens when the drag ends.

/** Terminal id to the name of the tool its agent runs now. */
export type Tools = Readonly<Record<string, string>>

export type LiveTools = {
  /** The tools as last heard; the full draw reads them. */
  now: () => Tools
  /** A live post from the worker. */
  post: (tools: Tools) => void
  /**
   * The reply to the opening `agents.tools` request. Dropped once a post has come: that post is as new or newer, and any change
   * after it posts again.
   */
  reply: (tools: Tools) => void
  /** A drag ended: a repaint held back meanwhile happens now. */
  idle: () => void
}

/** `shows`: whether the change touches a row Agents now shows; `busy`: a drag is on; `paint`: repaints Agents now alone. */
export function startLiveTools(o: { shows: (before: Tools, after: Tools) => boolean; busy: () => boolean; paint: () => void }): LiveTools {
  let tools: Tools = {}
  let posted = false
  let held = false

  const take = (next: Tools): void => {
    const before = tools
    tools = next
    if (!o.shows(before, next)) return
    if (o.busy()) held = true
    else o.paint()
  }

  return {
    now: () => tools,
    post: (next) => {
      posted = true
      take(next)
    },
    reply: (next) => {
      if (!posted) take(next)
    },
    idle: () => {
      if (!held) return
      held = false
      o.paint()
    }
  }
}
