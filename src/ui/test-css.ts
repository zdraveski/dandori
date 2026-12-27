// Test helper: reads modular UI stylesheets in exact cascade order (replaces monolithic app.css reads).
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export const CSS_MODULES = [
  '01-tokens-base.css',
  '02-header-menus.css',
  '03-rows-projects.css',
  '04-details.css',
  '05-board.css',
  '06-agents-sections.css',
  '07-notes.css',
  '08-pages.css',
  '09-details-extras.css',
  '10-responsive-a11y.css'
] as const

export const VIEW_MODULES = [
  'primitives.ts',
  'header-sections.ts',
  'list-board.ts',
  'details.ts',
  'pages.ts',
  'agent-panel.ts'
] as const

export async function readUiCss(): Promise<string> {
  const parts = await Promise.all(
    CSS_MODULES.map((name) => readFile(fileURLToPath(new URL(`./styles/${name}`, import.meta.url)), 'utf8'))
  )
  return parts.join('\n').replace(/\r/g, '')
}

export const APP_MODULES = [
  'app/details-loaders.ts',
  'app/projects-settings.ts',
  'app.ts',
  'app/details-view.ts',
  'app/navigation.ts',
  'app/undo-bulk.ts',
  'app/agent-retry.ts',
  'app/parsers.ts',
  'app/memo.ts',
  'app/details-fields.ts',
  'app/details-events.ts',
  'app/menus-ctrl.ts',
  'app/views-ctrl.ts',
  'app/click-router.ts',
  'app/media.ts',
  'app/keyboard.ts',
  'app/swipe-nav.ts',
  'app/drag-drop.ts',
  'app/lazy-pages.ts',
  'app/cold-pages.ts',
  'app/command-palette.ts'
] as const

export async function readUiView(): Promise<string> {
  const parts = await Promise.all(
    VIEW_MODULES.map((name) => readFile(fileURLToPath(new URL(`./views/${name}`, import.meta.url)), 'utf8'))
  )
  return parts.join('\n').replace(/\r/g, '')
}

export async function readUiApp(): Promise<string> {
  const parts = await Promise.all(
    APP_MODULES.map((name) => readFile(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8'))
  )
  return parts.join('\n').replace(/\r/g, '')
}
