// Names Dandori had before its rename, still read so a repo's existing files keep working. New files use the Dandori names;
// an old name is written only to a file that already has it.

/** The old hidden folder: the default to-do folder and the repo config lived in it. */
export const LEGACY_DIR = '.kanso'
/** The old default to-do folder, still the folder of every project connected before the rename. */
export const LEGACY_TODO_DIR = `${LEGACY_DIR}/todos`
/** The old repo config. */
export const LEGACY_CONFIG_FILE = `${LEGACY_DIR}/config.json`
/** The old file of names to skip. */
export const LEGACY_IGNORE_FILE = '.kansoignore'
/** The old front-matter key of a list file. */
export const LEGACY_LIST_KEY = 'kanso'
