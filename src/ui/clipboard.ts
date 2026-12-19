/** Clipboard API first; the frame may refuse it, so fall back to execCommand and a one-time `copy` listener. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Focus stays where it is: moving it would close an open editor.
    const put = (event: ClipboardEvent): void => {
      event.clipboardData?.setData('text/plain', text)
      event.preventDefault()
    }
    document.addEventListener('copy', put, { once: true })
    const copied = document.execCommand('copy')
    document.removeEventListener('copy', put)
    return copied
  }
}
