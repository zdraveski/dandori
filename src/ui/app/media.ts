// Image attachment uploads, thumbnail caching/decoding, and safe external link opening.
import { IMAGE_PART_CHARS, IMAGE_PARTS, type TextField, type Todo } from '../../model'
import { element } from './parsers'

export type MediaDeps = {
  orca: typeof globalThis.orca
  detailsView: HTMLElement
  getSelected: () => Todo | undefined
  getSelectedId: () => string | null
  findTodo: (id: string) => Todo | undefined
  getEditing: () => TextField | null
  getPage: () => unknown
  clearSavedTimer: () => void
  announce: (text: string) => void
  run: (request: Promise<unknown>, then?: () => void, onFail?: () => void, fallback?: string) => void
  update: (id: string, patch: Record<string, string | null | string[]>) => void
  showFailure: (error: unknown, fallback: string) => void
}

export type MediaController = {
  isAttaching: (id: string | null) => boolean
  syncAttachStatus: (id: string) => void
  openSafeExternal: (href: string | undefined) => void
  showThumbnails: () => void
}

export function createMediaController(deps: MediaDeps): MediaController {
  const { orca, detailsView, getSelected, getSelectedId, findTodo, getEditing, getPage, clearSavedTimer, announce, run, update, showFailure } = deps

  const attachingCounts = new Map<string, number>()

  function syncAttachStatus(id: string): void {
    const el = detailsView.querySelector<HTMLElement>('#d-saved')
    if (!el || detailsView.hidden || getPage() !== null || getSelectedId() !== id) return
    if ((attachingCounts.get(id) ?? 0) > 0) {
      clearSavedTimer()
      el.textContent = 'Uploading image…'
      el.classList.add('is-shown')
    } else if (el.textContent === 'Uploading image…') {
      el.classList.remove('is-shown')
      el.textContent = ''
    }
  }

  // A pasted screenshot is saved by the worker in the repo, next to the to-do files, and the to-do gets a link to it.
  document.addEventListener('paste', (event) => {
    const todo = getSelected()
    const target = event.target
    const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
    // Text that comes with a picture (a copied table or passage) pastes as text.
    if (!todo || !file || event.clipboardData!.getData('text/plain')) return
    if (!(target === document.body || (target instanceof Node && detailsView.contains(target)))) return
    event.preventDefault()
    announce('Saving the image')
    run(attachImage(todo.id, file), undefined, undefined, 'Could not attach the image.')
  })

  /** Sends the image in parts (see `IMAGE_PART_CHARS`), then links it where you type, else at the end of the description. */
  async function attachImage(id: string, file: File): Promise<void> {
    attachingCounts.set(id, (attachingCounts.get(id) ?? 0) + 1)
    syncAttachStatus(id)
    try {
      const { type, data } = await imageData(file)
      const upload = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const parts = Math.ceil(data.length / IMAGE_PART_CHARS)
      let path = ''
      for (let part = 0; part < parts; part++) {
        await partSlot()
        const reply = await orca.plugin.request('todos.attach', { id, upload, part, parts, type, data: data.slice(part * IMAGE_PART_CHARS, (part + 1) * IMAGE_PART_CHARS) })
        path = (reply as { path?: string }).path ?? path
      }
      // Its thumbnail is drawn from what was just sent, not fetched back.
      const key = `${findTodo(id)?.project}/${path.slice(path.lastIndexOf('/') + 1)}`
      await thumbnailUrl(type, data).then((url) => thumbnails.set(key, url), () => {})
      const link = `![screenshot](${path})`
      const editing = getEditing()
      const area = editing && getSelected()?.id === id ? element(`#d-${editing}`, detailsView).querySelector('textarea') : null
      if (area) {
        area.setRangeText(link, area.selectionStart, area.selectionEnd, 'end')
        area.dispatchEvent(new Event('input', { bubbles: true }))
      } else {
        const todo = findTodo(id)
        if (todo) {
          const kept = todo.description.replace(/\s+$/, '')
          update(id, { description: kept ? `${kept}\n\n${link}` : link, descriptionBase: todo.description })
        }
      }
      announce('Image saved')
    } finally {
      const left = (attachingCounts.get(id) ?? 1) - 1
      if (left > 0) attachingCounts.set(id, left)
      else attachingCounts.delete(id)
      syncAttachStatus(id)
    }
  }

  /** Orca takes 120 messages in 10 seconds: image parts keep under that, leaving room for the rest of the panel. */
  const partTimes: number[] = []
  async function partSlot(): Promise<void> {
    while (partTimes.length >= 100) {
      const left = partTimes[0]! + 10_000 - Date.now()
      if (left > 0) await new Promise<void>((resolve) => setTimeout(resolve, left))
      else partTimes.shift()
    }
    partTimes.push(Date.now())
  }

  /** Opens an external URL only when its scheme is http, https, or mailto. */
  function openSafeExternal(href: string | undefined): void {
    if (!href) return
    let url: URL
    try {
      url = new URL(href)
    } catch {
      return
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:' && url.protocol !== 'mailto:') return
    void orca.shell?.openExternal(href)?.catch((error: unknown) => showFailure(error, 'That link could not be opened.'))
  }

  document.addEventListener('auxclick', (event) => {
    if (event.button !== 1) return
    const link = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-action="link"]') : null
    if (!link) return
    event.preventDefault()
    openSafeExternal(link.dataset.href)
  })

  // A pasted image named in the open to-do becomes a button that opens it in a tab, with a thumbnail once it has come.
  // Called from renderField whenever markdown renders (and again once each thumbnail loads).
  const thumbnails = new Map<string, string>() // `project/name` -> data URL, '' while in flight
  const thumbnailFailedUntil = new Map<string, number>() // cooldown after failure to avoid mutation-driven IPC storms
  const THUMBNAILS_MAX = 100
  const THUMBNAIL_RETRY_MS = 30_000

  function showThumbnails(): void {
    const todo = getSelected()
    if (!todo) return
    const now = Date.now()
    for (const box of detailsView.querySelectorAll<HTMLElement>('.md-image')) {
      const name = box.title.slice(box.title.lastIndexOf('/') + 1)
      const key = `${todo.project}/${name}`
      const url = thumbnails.get(key)
      const retryAt = thumbnailFailedUntil.get(key) ?? 0
      if (url === undefined && now >= retryAt) {
        if (retryAt) thumbnailFailedUntil.delete(key)
        if (thumbnails.size >= THUMBNAILS_MAX) thumbnails.delete(thumbnails.keys().next().value!)
        thumbnails.set(key, '') // in flight
        loadThumbnail(todo.id, key, name).catch(() => {
          if (thumbnails.get(key) === '') thumbnails.delete(key)
          if (thumbnailFailedUntil.size >= THUMBNAILS_MAX) thumbnailFailedUntil.delete(thumbnailFailedUntil.keys().next().value!)
          thumbnailFailedUntil.set(key, Date.now() + THUMBNAIL_RETRY_MS)
        })
      }
      let button = box.querySelector('button')
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        Object.assign(button.dataset, { action: 'open-image', id: todo.id, value: name })
        button.setAttribute('aria-label', `Open image ${name}`)
        button.textContent = box.textContent
        box.replaceChildren(button)
      }
      if (url && !button.querySelector('img')) {
        const image = new Image()
        image.src = url
        image.alt = ''
        button.replaceChildren(image)
      }
    }
  }

  async function loadThumbnail(id: string, key: string, name: string): Promise<void> {
    let data = ''
    let type = ''
    for (let part = 0, parts = 1; part < parts; part++) {
      await partSlot()
      const reply = (await orca.plugin.request('todos.image', { id, name, part })) as { type: string; parts: number; data: string }
      type = reply.type
      parts = reply.parts
      data += reply.data
    }
    if (!data) return
    thumbnails.set(key, await thumbnailUrl(type, data))
    showThumbnails()
  }

  const base64Of = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })

  /** The picture drawn again at `scale` of its size, as the base64 of a `type` file. */
  async function redrawn(bitmap: ImageBitmap, scale: number, type: 'image/jpeg' | 'image/webp'): Promise<string> {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
    const draw = canvas.getContext('2d')!
    if (type === 'image/jpeg') {
      // JPEG has no see-through: what is clear becomes white, not black.
      draw.fillStyle = '#fff'
      draw.fillRect(0, 0, canvas.width, canvas.height)
    }
    draw.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return base64Of(await canvas.convertToBlob({ type, quality: 0.85 }))
  }

  /** What a thumbnail keeps: a small image as it is, else a small copy, never a whole screenshot. */
  async function thumbnailUrl(type: string, data: string): Promise<string> {
    const safeType = /^image\/(png|jpeg|gif|webp)$/.test(type) ? type : 'image/png'
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: safeType }))
    try {
      // Twice the height a thumbnail is drawn at (styles/09-details-extras.css), for a sharp screen.
      const scale = Math.min(1, 360 / bitmap.height, 1200 / bitmap.width)
      if (scale === 1 && data.length <= 200_000 && safeType === type) return `data:${safeType};base64,${data}`
      return `data:image/webp;base64,${await redrawn(bitmap, scale, 'image/webp')}`
    } finally {
      bitmap.close()
    }
  }

  /** Its base64. One too big to send, or of a kind the worker refuses, is drawn again as a JPEG, smaller until it fits. */
  async function imageData(file: File): Promise<{ type: string; data: string }> {
    const data = await base64Of(file)
    if (data.length <= IMAGE_PART_CHARS * IMAGE_PARTS && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) return { type: file.type, data }
    const bitmap = await createImageBitmap(file)
    try {
      let scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height))
      let jpeg = await redrawn(bitmap, scale, 'image/jpeg')
      while (jpeg.length > IMAGE_PART_CHARS * IMAGE_PARTS) jpeg = await redrawn(bitmap, (scale *= 0.75), 'image/jpeg')
      return { type: 'image/jpeg', data: jpeg }
    } finally {
      bitmap.close()
    }
  }

  return {
    isAttaching: (id) => Boolean(id && (attachingCounts.get(id) ?? 0) > 0),
    syncAttachStatus,
    openSafeExternal,
    showThumbnails
  }
}
