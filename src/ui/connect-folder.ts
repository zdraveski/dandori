// The Connect page's "Other folder…" field: what typing, Escape and Connect do to the page state. No DOM here.
import { cleanFolder } from '../projects'

/** The part of the Connect page these decisions read and change. */
export interface FolderPage {
  naming: boolean
  folder: string | null
  otherField: boolean
  /** The pick before Other folder… opened, which Escape puts back. */
  folderBefore?: string | null
}

/** A refusal as a sentence for the error bar. */
const sentence = (error: string): string => `${error[0].toUpperCase()}${error.slice(1)}.`

/** Other folder… picked: the field opens, remembering the pick Escape puts back. */
export const openFolderField = <P extends FolderPage>(page: P): P => ({ ...page, otherField: true, folderBefore: page.folder })

/** Typing in the field: kept as typed, so leaving it or a redraw loses nothing; it is checked on Enter, Connect or setup. */
export const typeFolder = <P extends FolderPage>(page: P, text: string): P => ({ ...page, folder: text })

/** Escape in the folder field closes it and puts the earlier pick back; in the name field it only closes that, and an open folder field stays open so its text is still checked at Connect. */
export const escapeField = <P extends FolderPage>(page: P, field: 'c-folder' | 'c-new'): P =>
  field === 'c-folder' ? { ...page, naming: false, otherField: false, folder: page.folderBefore ?? null } : { ...page, naming: false }

/** The typed folder checked: the page with the field closed on the cleaned folder, or the sentence saying why not. */
export function commitFolder<P extends FolderPage>(page: P, text: string): { page: P; folder: string } | { error: string } {
  const folder = cleanFolder(text)
  if (typeof folder === 'object') return { error: sentence(folder.error) }
  return { page: { ...page, otherField: false, folder }, folder }
}

/** The folder Connect or setup uses: one still in the open field is checked first; an empty or unusable one is refused and never swapped for the default. */
export function folderToConnect<P extends FolderPage>(page: P, picked: string): { page: P; folder: string } | { error: string } {
  return page.otherField ? commitFolder(page, picked) : { page, folder: picked }
}

/** Connect is enabled: a project (picked or new), a repo and a folder; an open field counts as long as it holds a string, even an empty one, so Connect can say why it is refused. */
export const connectReady = (v: { hasProject: boolean; repo: string | null; folder: string | null; otherField: boolean; busy: unknown }): boolean =>
  Boolean(v.hasProject && v.repo && (v.otherField ? v.folder !== null : v.folder)) && !v.busy
