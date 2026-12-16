// The strip at the top of the panel and the board editor: the plugin's name, its version and a link to its repository.

/** The manifest's version (brand.test.ts holds them equal): a panel cannot read orca-plugin.json. */
export const VERSION = '0.10.0'
export const REPO_URL = 'https://github.com/zdraveski/dandori'

export const brandHtml = (): string =>
  `<span class="brand-name">Dandori - Mission Control for Agent To-Dos</span> <span class="brand-meta"><span>v${VERSION}</span> <span aria-hidden="true">·</span> <a href="${REPO_URL}" data-action="link" data-href="${REPO_URL}">Star us on GitHub</a></span>`
