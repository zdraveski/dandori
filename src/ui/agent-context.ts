// Where the Notes pane learns which agent and workspace the panel would start one in, and whether Agent reports are on.
// app.ts keeps `get` current; the Notes pane (a separate module) reads it. Null: an agent cannot be asked now.
import type { RunningAgent } from './view'

export type AgentContext = { agent: string; workspaceId: string }
// `changed`: app.ts calls it when the answer may have changed (the workspaces arrived, Agent reports toggled); the Notes pane redraws.
export const agentContext: { get: () => AgentContext | null; changed: () => void } = { get: () => null, changed: () => undefined }

// Sending a note needs no Agent reports: the agents ticked in Settings, the workspace Start would use, and the running agents.
export type SendContext = { agents: readonly string[]; workspace: { id: string; name: string } | null; running: () => Promise<RunningAgent[]> }
export const sendContext: { get: () => SendContext | null } = { get: () => null }
