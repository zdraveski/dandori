// The check command as typed. On its own because the panel imports it, and a panel cannot load node: modules.
export const CHECK_MAX = 500

/** A command as typed: one line. Empty clears it. */
export function cleanCheck(input: unknown): string | null | { error: string } {
  if (input === null) return null
  if (typeof input !== 'string') return { error: 'check must be a command, such as "npm test"' }
  const command = input.trim()
  if (!command) return null
  if (/[\u0000-\u001f\u007f]/.test(command)) return { error: 'check must be one line' }
  if (command.length > CHECK_MAX) return { error: `check must be at most ${CHECK_MAX} characters` }
  return command
}
