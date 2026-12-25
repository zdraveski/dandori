// The plugin's version and repository links, shown in More, Settings and the Guide rather than stealing top chrome.

/** The manifest's version (brand.test.ts holds them equal): a panel cannot read orca-plugin.json. */
export const VERSION = '1.7.1'
export const REPO_URL = 'https://github.com/zdraveski/dandori'

/** The GitHub release of the version shown, tagged `v<version>` by the release workflow. */
export const RELEASE_URL = `${REPO_URL}/releases/tag/v${VERSION}`

/** A filled five-point star that takes the link's colour. */
const STAR = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.3 10 5.6l4.7.6-3.4 3.2.9 4.6L8 11.7 3.8 14l.9-4.6L1.3 6.2 6 5.6z"/></svg>'

export const brandHtml = (): string =>
  `<span class="brand-name">Dandori — Mission Control for Agent To-Dos</span> <span class="brand-meta"><span class="brand-version"><a class="brand-release" href="${RELEASE_URL}" data-action="link" data-href="${RELEASE_URL}" rel="noopener noreferrer" title="Release notes for v${VERSION}">v<b>${VERSION}</b></a></span> <a class="brand-star" href="${REPO_URL}" data-action="link" data-href="${REPO_URL}" rel="noopener noreferrer">${STAR}Star us on GitHub</a></span>`

/** Compact About strip for the More menu footer, Settings and Guide. */
export const brandFooterHtml = (): string =>
  `<div class="brand-footer"><span class="brand-version">Dandori <a class="brand-release" href="${RELEASE_URL}" data-action="link" data-href="${RELEASE_URL}" rel="noopener noreferrer" title="Release notes for v${VERSION}">v<b>${VERSION}</b></a></span><a class="brand-star" href="${REPO_URL}" data-action="link" data-href="${REPO_URL}" rel="noopener noreferrer">${STAR}Star us on GitHub</a></div>`
