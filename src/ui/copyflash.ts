// The "Copied" flash on a copy button, shared so a second click inside the flash cannot leave the check icon behind.

type FlashButton = {
  innerHTML: string
  classList: { add(...names: string[]): void; remove(...names: string[]): void }
  querySelector(selector: string): { outerHTML: string } | null
}

type Clock<T> = { set(fn: () => void, ms: number): T; clear(id: T): void }

const DEFAULT_CLOCK: Clock<ReturnType<typeof setTimeout>> = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) }

/** What a button in mid-flash looked like before it (its markup and its own icon), and the timer that puts it back. */
const flashing = new WeakMap<object, { before: string; icon: string; timer: unknown }>()

/** "Copied ✓" for a moment; the code blocks' icon button just shows the check. A second call inside the flash keeps the first call's original markup and restarts the timer. */
export function flashCopied<T = ReturnType<typeof setTimeout>>(
  button: FlashButton,
  ok: boolean,
  copiedIcon: string,
  clock: Clock<T> = DEFAULT_CLOCK as unknown as Clock<T>
): void {
  const running = flashing.get(button)
  if (running) clock.clear(running.timer as T)
  const before = running?.before ?? button.innerHTML
  // The icon comes from the first call, since mid-flash the button holds the check.
  const icon = running?.icon ?? button.querySelector('svg')?.outerHTML ?? ''
  const label = button.querySelector('span') ? `<span>${ok ? 'Copied' : 'Copy failed'}</span>` : ''
  button.classList.remove('is-copied', 'is-failed')
  button.classList.add(ok ? 'is-copied' : 'is-failed')
  button.innerHTML = `${ok ? copiedIcon : icon}${label}`
  const timer = clock.set(() => {
    flashing.delete(button)
    button.classList.remove('is-copied', 'is-failed')
    button.innerHTML = before
  }, 1500)
  flashing.set(button, { before, icon, timer })
}
