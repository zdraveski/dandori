// Fixed short replies, one press to put in the reply box. A chip only fills the box: the user still presses Send.

export const REPLY_CHIPS: readonly string[] = ['Continue', 'Run the tests', 'Explain what you changed', 'Stop and wait for me']

/** The box's text after a chip: the chip alone when the box is empty, else after what is there, on its own line. */
export function fillReply(current: string, chip: string, max = 4000): string {
  const text = current.trim() === '' ? chip : `${current.replace(/\s+$/, '')}\n${chip}`
  return text.length > max ? current : text
}
