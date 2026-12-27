// Thin worker composition root: wires modular domain services and manages lifecycle.
import type { OrcaWorkerApi } from 'orca/worker'
import { registerAgentsService } from './worker/agents-service'
import { registerAutomationService } from './worker/automation-service'
import { message } from './worker/ctx'
import { createWorkerCtx, type WorkerCtx } from './worker/ctx'
import { registerNotesService, registerOpsService } from './worker/ops-service'
import { registerSyncService } from './worker/sync-service'
import { registerProjectsService, registerTodosService } from './worker/todos-service'

export {
  agentPostTiming,
  BOARD_FILE,
  bootTiming,
  checkTiming,
  cliTiming,
  dueTiming,
  filesDebounce,
  folderCheck,
  folderPoll,
  GUIDE_SEEN_KEY,
  hostTiming,
  importTaskKey,
  lastSentWins,
  reportInbox,
  runTiming,
  STATUS_ITEM,
  toolPostTiming,
  waitTiming,
  within,
  writeRetry
} from './worker/ctx'

let activeRuntime: WorkerCtx | null = null

/** Stops all worker services, disposes listeners, and flushes pending file syncs before shutdown. */
export async function deactivate(): Promise<void> {
  const runtime = activeRuntime
  activeRuntime = null
  if (runtime) await runtime.stop()
}

export default function activate(orca: OrcaWorkerApi): void {
  const ctx = createWorkerCtx(orca)
  activeRuntime = ctx

  ctx.sync = registerSyncService(ctx)
  ctx.projects = registerProjectsService(ctx)
  ctx.todos = registerTodosService(ctx)
  ctx.notes = registerNotesService(ctx)
  ctx.agents = registerAgentsService(ctx)
  ctx.automation = registerAutomationService(ctx)
  ctx.ops = registerOpsService(ctx)

  // First in the write queue: finish any project rename a killed worker left half done.
  ctx.serial(() => ctx.projects.finishRename()).catch((error: unknown) => orca.log(`Could not finish renaming a project: ${message(error)}`))
  ctx.sync.boot()
  ctx.automation.boot()
  ctx.ops.boot()
}
