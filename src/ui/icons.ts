/** A 16×16 mark, drawn by app.css's `svg` rule: a stroke in the text's colour, no fill. */
export const icon16 = (paths: string, className = ''): string => `<svg${className ? ` class="${className}"` : ''} viewBox="0 0 16 16" aria-hidden="true">${paths}</svg>`

const line = (d: string, className = ''): string => icon16(`<path d="${d}"/>`, className)

const CHEVRON_DOWN = 'm5 6.5 3 3 3-3'

/** Downward chevron, optionally carrying a class such as `menu-chevron`. */
export const chevronDownIcon = (className = ''): string => line(CHEVRON_DOWN, className)

const CIRCLE = '<circle cx="8" cy="8" r="5.5"/>'
const CALENDAR_HEAD = 'M3 7.5h10M5.5 3v3M10.5 3v3'
/** A calendar with its lower right corner left open, for a mark drawn there. */
const CALENDAR_OPEN = `M3 4.5h10v4M3 4.5v9h5${CALENDAR_HEAD}`
const VIEW = 'M4.5 2.5h7v11l-3.5-2.6-3.5 2.6z'

/** Shared 16×16 stroke-1.5 icons used across the panel, board, scratchpad and pages. */
export const MARK = {
  close: line('m4 4 8 8M12 4l-8 8'),
  chevronLeft: line('M10 3.5 5.5 8l4.5 4.5'),
  chevronRight: line('M6 3.5 10.5 8 6 12.5'),
  chevronDown: line(CHEVRON_DOWN),
  plus: line('M8 3v10M3 8h10'),
  trash: line('M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5'),
  search: icon16('<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/>'),
  copy: icon16('<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5"/>'),
  check: line('M3.5 8.4 6.6 11.5 12.5 4.8'),
  subIssue: line('M4 3v5.5a2 2 0 0 0 2 2h6.5M10 8l2.5 2.5L10 13'),
  arrowUp: line('M8 12.5v-9M4.5 7 8 3.5 11.5 7'),
  duplicate: icon16('<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5M9.5 7.8v3.4M7.8 9.5h3.4"/>'),
  tomorrow: line(`${CALENDAR_OPEN}M10 12h4M12.5 10.5 14 12l-1.5 1.5`),
  week: line(`M3 4.5h10v9H3z${CALENDAR_HEAD}M5 10.5h6`),
  noDue: line(`${CALENDAR_OPEN}M10.5 10.5l3 3M13.5 10.5l-3 3`),
  pickDate: line(`M3 4.5h10v9H3z${CALENDAR_HEAD}M6 10.5h.01M8 10.5h.01M10 10.5h.01`),
  reload: line('M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3'),
  report: line('M3.5 2.5h9v11h-9zM6 6h4M6 8.5h4M6 11h2'),
  folderPlus: line('M2 4.5a1 1 0 0 1 1-1h3.2l1.5 1.5H13a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM8 7.2v3.6M6.2 9h3.6'),
  sun: icon16('<circle cx="8" cy="8" r="2.5"/><path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1"/>'),
  contrast: icon16(`${CIRCLE}<path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/>`),
  book: line('M8 4C6.5 3 4.5 2.8 2.5 3.2v9.3c2-.4 4-.2 5.5.8 1.5-1 3.5-1.2 5.5-.8V3.2C11.5 2.8 9.5 3 8 4zM8 4v9.3'),
  sliders: line('M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6M10 3.5v3M6 9.5v3'),
  split: line('M2.5 8H7l3-4h3M7 8l3 4h3M11.5 2.5 13 4l-1.5 1.5M11.5 10.5 13 12l-1.5 1.5'),
  review: icon16('<path d="M1.5 8c1.6-3 3.8-4.5 6.5-4.5s4.9 1.5 6.5 4.5c-1.6 3-3.8 4.5-6.5 4.5S3.1 11 1.5 8z"/><circle cx="8" cy="8" r="2"/>'),
  flesh: line('M2.5 6h5M2.5 9h6M2.5 12h9M11.5 2.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z'),
  triage: line('M2.5 3.5h11L9.5 8.5V12l-3 1.5v-5z'),
  steps: line('M2.5 3v5L6 5.5zM8.5 4h5M8.5 7.5h5M2.5 11.5h11'),
  queueAdd: line('M2.5 4h11M2.5 8h6M2.5 12h6M12 8.5v5M9.5 11h5'),
  queueRemove: line('M2.5 4h11M2.5 8h6M2.5 12h6M10.2 9.7l3.3 3.3M13.5 9.7l-3.3 3.3'),
  power: line('M8 2v5.5M4.8 4.2a5.5 5.5 0 1 0 6.4 0'),
  pause: line('M5.5 3.5v9M10.5 3.5v9'),
  viewSave: line(`${VIEW}M8 4.6V8M6.3 6.3h3.4`),
  viewUpdate: line(`${VIEW}M8 4.5v4M6.3 6.8 8 8.5l1.7-1.7`),
  sortManual: line('M8 2.5v11M5.5 5 8 2.5 10.5 5M5.5 11 8 13.5l2.5-2.5'),
  sortPriority: line('M3 13V9M8 13V6M13 13V3'),
  sortNewest: line('M8 13V3M4 7l4-4 4 4'),
  sortOldest: line('M8 3v10M4 9l4 4 4-4'),
  prefix: line('M6 2.5 4.5 13.5M11.5 2.5 10 13.5M3 6h11M2 10h11'),
  allWork: line('M2.5 2.5H7V7H2.5zM9 2.5h4.5V7H9zM2.5 9H7v4.5H2.5zM9 9h4.5v4.5H9z'),
  manage: line('M8 2.5 13.5 5 8 7.5 2.5 5zM2.5 8 8 10.5 13.5 8M2.5 11 8 13.5 13.5 11'),
  waitUntil: line('M4.5 2.5h7M4.5 13.5h7M5.5 2.5v1.8L8 8l2.5-3.7V2.5M5.5 13.5v-1.8L8 8l2.5 3.7v1.8'),
  waitBy: line('M2.5 3h5v4h-5zM8.5 9h5v4h-5zM5 7v4h3.5'),
  waitFor: icon16('<circle cx="8" cy="5" r="2.5"/><path d="M3 13.5c.5-2.6 2.5-4 5-4s4.5 1.4 5 4"/>'),
  filter: line('M2.5 4h11M4.5 8h7M6.5 12h3'),
  help: icon16('<circle cx="8" cy="8" r="6"/><path d="M6.3 6.2a1.8 1.8 0 0 1 3.4.6c0 1.2-1.7 1.5-1.7 2.6M8 11.8h.01"/>'),
  keys: icon16('<rect x="2" y="4" width="12" height="8" rx="1.5"/><path d="M4.5 6.5h1M7.5 6.5h1M10.5 6.5h1M5 9.5h6"/>')
}
