// Drag and drop.
// Drag-and-drop controller for list rows and board cards: reordering, status drops, and hover-to-nest.
import { isStatus, moveTodo, type Status, type Todo } from '../../model'
import { dragMove, grabbed } from '../reorder'
import { canNest, type Ui } from '../view'

export type DragSlot = { id: string; child: boolean; leaving: boolean }

export type DragDeps = {
  reducedMotion: MediaQueryList
  getTodos: () => Todo[]
  setTodos: (next: Todo[]) => void
  findTodo: (id: string | null | undefined) => Todo | undefined
  getUi: () => Ui
  itemOf: (id: string) => HTMLElement | null
  groupSlots: (zone: HTMLElement, status: string) => DragSlot[] | null
  setParent: (id: string, parent: string | null) => void
  announce: (text: string) => void
  sortedSaid: () => string
  release: (id: string) => void
  setLanding: (landing: { key: string; left: number; top: number }) => void
  addSettling: (key: string) => void
  uncap: (id: string) => boolean
  render: () => void
  tickDone: (id: string, opts: { beforeId: string | null }) => void
  dropTick: (id: string) => void
  moveRemote: (id: string, status: Status, beforeId: string | null) => void
  onIdle: () => void
}

export type DragController = {
  isDragging: () => boolean
  endDrag: () => void
  followDrag: () => void
}

export function createDragController(deps: DragDeps): DragController {
  const {
    reducedMotion,
    getTodos,
    setTodos,
    findTodo,
    getUi,
    itemOf,
    groupSlots,
    setParent,
    announce,
    sortedSaid,
    release,
    setLanding,
    addSettling,
    uncap,
    render,
    tickDone,
    dropTick,
    moveRemote,
    onIdle
  } = deps
  let dragId: string | null = null
  let dragChild = false
  let dragNode: HTMLElement | null = null
  let dragWatch: AbortController | null = null
  let grab = { x: 0, y: 0 }

  const NEST_MS = 300
  let nestHover: string | null = null
  let nestId: string | null = null
  let nestTimer: ReturnType<typeof setTimeout> | undefined
  type DragItemRect = { el: HTMLElement; id: string; top: number; height: number; mid: number }
  let dragCacheZone: HTMLElement | null = null
  let dragCacheItems: DragItemRect[] = []
  let dragOverFrame = 0
  let pendingDragOver: { over: HTMLElement | null; zone: HTMLElement | null; clientY: number } | null = null
  let dragScrollWatch: AbortController | null = null

  function invalidateDragCache(): void {
    dragCacheZone = null
    dragCacheItems = []
  }

  function cancelDragOverFrame(): void {
    if (dragOverFrame) {
      cancelAnimationFrame(dragOverFrame)
      dragOverFrame = 0
    }
    pendingDragOver = null
  }

  function zoneItems(zone: HTMLElement): readonly DragItemRect[] {
    if (dragCacheZone === zone) return dragCacheItems
    const items: DragItemRect[] = []
    for (const el of zone.querySelectorAll<HTMLElement>('[data-drag-id]')) {
      const id = el.dataset.dragId ?? ''
      if (!id || id === dragId) continue
      const r = el.getBoundingClientRect()
      items.push({ el, id, top: r.top, height: r.height, mid: r.top + r.height / 2 })
    }
    dragCacheZone = zone
    dragCacheItems = items
    return items
  }

  function clearDropMarks(): void {
    for (const el of document.querySelectorAll('.drop-before, .drop-end, .is-drop-zone')) el.classList.remove('drop-before', 'drop-end', 'is-drop-zone')
  }

  function liftImage(item: HTMLElement, data: DataTransfer): void {
    if (reducedMotion.matches) return
    const box = item.getBoundingClientRect()
    const copy = item.cloneNode(true) as HTMLElement
    for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
      node.removeAttribute('id')
      for (const name of node.getAttributeNames()) if (name.startsWith('data-') && name !== 'data-color') node.removeAttribute(name)
    }
    copy.classList.add('drag-lift', 'flip-ghost')
    copy.setAttribute('aria-hidden', 'true')
    copy.style.width = `${box.width}px`
    item.parentElement?.append(copy)
    data.setDragImage(copy, grab.x, grab.y)
    requestAnimationFrame(() => copy.remove())
  }

  function clearNest(): void {
    clearTimeout(nestTimer)
    nestHover = null
    nestId = null
    for (const el of document.querySelectorAll('.is-nest-target')) el.classList.remove('is-nest-target')
  }

  function dropTarget(zone: HTMLElement, y: number): HTMLElement | null {
    for (const item of zoneItems(zone)) {
      if (y < item.mid) return item.el
    }
    return null
  }

  const zoneOf = (event: Event): HTMLElement | null =>
    event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drop-status]') : null

  document.addEventListener('dragstart', (event) => {
    if (dragId !== null) endDrag()
    const item = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drag-id]') : null
    if (!item || !event.dataTransfer) return
    const held = grabbed(item)
    dragId = held?.id ?? null
    dragChild = held?.child ?? false
    dragNode = item
    dragWatch?.abort()
    dragWatch = null
    dragScrollWatch?.abort()
    dragScrollWatch = new AbortController()
    document.addEventListener('scroll', invalidateDragCache, { capture: true, passive: true, signal: dragScrollWatch.signal })
    window.addEventListener('resize', invalidateDragCache, { passive: true, signal: dragScrollWatch.signal })
    invalidateDragCache()
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', dragId ?? '')
    const box = item.getBoundingClientRect()
    const startZone = item.closest<HTMLElement>('[data-drop-status]')
    if (startZone) zoneItems(startZone)
    grab = { x: event.clientX - box.left, y: event.clientY - box.top }
    liftImage(item, event.dataTransfer)
    item.classList.add('is-dragging')
  })

  document.addEventListener('dragover', (event) => {
    if (!dragId) return
    const over = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drag-id]') : null
    const zone = zoneOf(event)
    const overId = over?.dataset.dragId ?? null
    if (nestId || zone || (overId && canNest(getTodos(), dragId, overId))) event.preventDefault()
    pendingDragOver = { over, zone, clientY: event.clientY }
    if (!dragOverFrame) dragOverFrame = requestAnimationFrame(flushDragOver)
  })

  function flushDragOver(): void {
    dragOverFrame = 0
    const state = pendingDragOver
    pendingDragOver = null
    if (!state || !dragId) return
    const { over, zone, clientY } = state
    const items = zone ? zoneItems(zone) : null
    const overId = over?.dataset.dragId ?? null
    const overRect =
      over && overId && overId !== dragId
        ? (items?.find((item) => item.el === over) ?? (() => {
            const r = over.getBoundingClientRect()
            return { top: r.top, height: r.height, mid: r.top + r.height / 2 }
          })())
        : null
    const todos = getTodos()
    const body =
      overId && overRect && Math.abs(clientY - overRect.mid) < overRect.height / 4 && canNest(todos, dragId, overId) ? overId : null
    const before = zone && items ? (items.find((item) => clientY < item.mid)?.el ?? null) : null
    if (body !== nestHover) {
      clearNest()
      nestHover = body
      if (body) {
        nestTimer = setTimeout(() => {
          const todos = getTodos()
          if (dragId === null || nestHover !== body || !canNest(todos, dragId, body)) return
          const live = itemOf(body)
          if (!live) return
          nestId = body
          clearDropMarks()
          live.classList.add('is-nest-target')
        }, NEST_MS)
      }
    }
    if (nestId || !zone) return
    if (zone.classList.contains('is-drop-zone') && (before ? before.classList.contains('drop-before') : zone.classList.contains('drop-end'))) return
    clearDropMarks()
    zone.classList.add('is-drop-zone')
    if (before) before.classList.add('drop-before')
    else zone.classList.add('drop-end')
  }

  document.addEventListener('dragleave', (event) => {
    if (event.relatedTarget !== null) return
    cancelDragOverFrame()
    clearTimeout(nestTimer)
    clearNest()
    clearDropMarks()
  })

  function endDrag(): void {
    cancelDragOverFrame()
    dragId = null
    dragChild = false
    dragNode = null
    dragWatch?.abort()
    dragWatch = null
    dragScrollWatch?.abort()
    dragScrollWatch = null
    invalidateDragCache()
    clearNest()
    clearDropMarks()
    for (const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging')
    onIdle()
  }

  function followDrag(): void {
    invalidateDragCache()
    if (dragId === null || dragNode?.isConnected) return
    dragNode = itemOf(dragId)
    dragNode?.classList.add('is-dragging')
    if (dragWatch) return
    const watch = new AbortController()
    dragWatch = watch
    for (const type of ['mousemove', 'pointerdown', 'keydown']) document.addEventListener(type, endDrag, { signal: watch.signal })
  }

  function canNestDrop(event: DragEvent): boolean {
    if (!nestId || !dragId) return false
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-drag-id]') : null
    if (target?.dataset.dragId !== nestId) return false
    const rect = target.getBoundingClientRect()
    const todos = getTodos()
    return Math.abs(event.clientY - (rect.top + rect.height / 2)) < rect.height / 4 && canNest(todos, dragId, nestId)
  }

  function dropped(event: DragEvent): void {
    cancelDragOverFrame()
    invalidateDragCache()
    if (nestId && dragId) {
      if (canNestDrop(event)) {
        event.preventDefault()
        const child = dragId
        const parent = nestId
        clearNest()
        setParent(child, parent)
        return
      }
      clearNest()
    }
    const zone = zoneOf(event)
    const id = dragId
    const status: Status | undefined = isStatus(zone?.dataset.dropStatus) ? zone?.dataset.dropStatus : undefined
    if (!zone || !id || !status || !findTodo(id)) return
    event.preventDefault()
    const drawnSlots = [...zone.querySelectorAll<HTMLElement>('[data-drag-id]')].map((el) => ({
      id: el.dataset.dragId ?? '',
      child: el.classList.contains('is-child'),
      leaving: el.classList.contains('is-leaving')
    }))
    const slots = groupSlots(zone, status) ?? drawnSlots
    const drawnIds = new Set(drawnSlots.map((s) => s.id))
    const hidden = slots.find((s) => !drawnIds.has(s.id) && !s.leaving && s.id !== id)
    const over = dropTarget(zone, event.clientY)?.dataset.dragId ?? hidden?.id ?? null
    const todos = getTodos()
    const drop = dragMove(slots, id, dragChild, over, status, (key) => todos.find((t) => t.id === key))
    clearDropMarks()
    if (!drop) return
    const ui = getUi()
    if (ui.sort !== 'manual' && drop.status === todos.find((t) => t.id === id)?.status) {
      announce(sortedSaid())
      return
    }
    release(id)
    const beforeId = ui.sort === 'manual' ? drop.beforeId : null
    const ticks = drop.status === 'done' && findTodo(id)?.status !== 'done'
    const moved = moveTodo(todos, id, drop.status, beforeId, Date.now(), { answer: true })
    if (moved) {
      setLanding({ key: `id:${id}`, left: event.clientX - grab.x, top: event.clientY - grab.y })
      addSettling(`id:${id}`)
      if (!ticks) {
        setTodos(moved.todos)
        uncap(id)
        render()
      }
    }
    if (ticks) return tickDone(id, { beforeId })
    if (drop.status !== 'done') dropTick(id)
    moveRemote(id, drop.status, beforeId)
  }

  document.addEventListener('drop', (event) => {
    try {
      dropped(event)
    } finally {
      endDrag()
    }
  })
  document.addEventListener('dragend', endDrag)

  return {
    isDragging: () => dragId !== null,
    endDrag,
    followDrag
  }
}
