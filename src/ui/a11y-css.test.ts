import { readUiCss } from './test-css'
import { readFile } from 'node:fs/promises'
import { assert, test } from 'orca/testing'

// The theme tokens in app.css, checked against WCAG: text 4.5:1 (1.4.3), glyphs and focus rings 3:1 (1.4.11).

/** The tests run from the plugin folder. */
const css = (): Promise<string> => readUiCss()

test('css: the conflict notice wraps your edit, and a long project name on a row is cut with an ellipsis', async () => {
  const text = (await css()).replace(/\r/g, '')
  const rule = (selector: string): string => text.match(new RegExp(`\\n${selector.replace(/[.]/g, '\\.')} \\{\\n([^}]*)\\}`))?.[1] ?? ''
  assert.match(rule('.conflict-edit'), /flex-wrap: wrap/)
  assert.ok(!/nowrap|ellipsis|overflow: hidden/.test(rule('.conflict-edit') + rule('.conflict-part')), 'nothing cut off')
  assert.match(rule('.conflict-part'), /overflow-wrap: anywhere/)
  const proj = rule('.title-chips .project,\n.pick-body .project')
  for (const want of [/min-width: 0/, /max-width: 100%/]) assert.match(proj, want)
  assert.ok(!/text-box:/.test(proj), 'untrimmed inline-flex keeps project text level with sibling chips')
  const name = rule('.project-name')
  for (const want of [/min-width: 0/, /overflow: hidden/, /text-overflow: ellipsis/]) assert.match(name, want)
})

/** The custom properties of the first rule whose selector is exactly `selector`, as written (var() and color-mix() kept). */
function tokens(source: string, selector: string): Map<string, string> {
  const at = source.indexOf(`${selector} {`)
  assert.ok(at >= 0, `no ${selector} rule`)
  const body = source.slice(at, source.indexOf('}', at))
  const out = new Map<string, string>()
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out.set(m[1], m[2].trim())
  return out
}

type Rgba = { r: number; g: number; b: number; a: number }

function parse(color: string): Rgba {
  if (color === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: hex[2] ? parseInt(hex[2], 16) / 255 : 1 }
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(color)
  assert.ok(rgba, `not a colour: ${color}`)
  const [r, g, b, a = 1] = (rgba?.[1] ?? '').split(',').map(Number)
  return { r, g, b, a }
}

const over = (top: Rgba, bottom: Rgba): Rgba => ({
  r: top.r * top.a + bottom.r * (1 - top.a),
  g: top.g * top.a + bottom.g * (1 - top.a),
  b: top.b * top.a + bottom.b * (1 - top.a),
  a: 1
})

const tint = (color: Rgba, share: number, base: Rgba): Rgba => over({ ...color, a: share }, base)

function luminance({ r, g, b }: Rgba): number {
  const f = (v: number): number => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

function ratio(a: Rgba, b: Rgba): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const LIGHT = ':root'
const DARK = "html.dark[data-appearance='auto']"

/** Splits at the commas outside brackets. */
function splitTop(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')') depth--
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(from, i).trim())
      from = i + 1
    }
  }
  parts.push(text.slice(from).trim())
  return parts
}

/** oklch(from C max(l, floor) c h): C with its OKLab lightness raised to `floor`, hue and chroma kept. */
function lift(color: Rgba, floor: number): Rgba {
  const linear = (n: number): number => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4)
  const encode = (n: number): number => Math.min(255, Math.max(0, 255 * (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055)))
  const [r, g, b] = [color.r, color.g, color.b].map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const light = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  if (light >= floor) return color
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const L = (floor + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const M = (floor - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const S = (floor - 0.0894841775 * A - 1.291485548 * B) ** 3
  return {
    r: encode(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    g: encode(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    b: encode(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
    a: color.a
  }
}

/** color-mix(in srgb, A p%, B q%) with premultiplied alpha, as a browser does it. */
function mix(a: Rgba, pa: number | undefined, b: Rgba, pb: number | undefined): Rgba {
  // A missing percentage is the rest of 100. When both are given and do not add up to 100, a browser rescales them
  // to 100 and, if they added up to less, multiplies the result's alpha by that sum.
  let wa = (pa ?? (pb === undefined ? 50 : 100 - pb)) / 100
  let wb = (pb ?? 100 - wa * 100) / 100
  const sum = wa + wb
  let scale = 1
  if (pa !== undefined && pb !== undefined && sum > 0) {
    if (sum < 1) scale = sum
    wa /= sum
    wb /= sum
  }
  const mixed = a.a * wa + b.a * wb
  if (mixed === 0) return { r: 0, g: 0, b: 0, a: 0 }
  const ch = (k: 'r' | 'g' | 'b'): number => (a[k] * a.a * wa + b[k] * b.a * wb) / mixed
  return { r: ch('r'), g: ch('g'), b: ch('b'), a: mixed * scale }
}

/** Reads a colour value: hex, rgb(a), transparent, var() (--orca-* from `orca`, the rest from `props`), color-mix(in srgb, ...) and oklch/oklab(from ... max(l, N) ...). */
function resolve(value: string, props: Map<string, string>, orca: Record<string, string>, seen: string[] = []): Rgba {
  const v = value.trim()
  const raised = /^(?:oklch\(from (.*) max\(l, ([\d.]+)\) c h\)|oklab\(from (.*) max\(l, ([\d.]+)\) a b\))$/s.exec(v)
  if (raised) return lift(resolve(raised[1] ?? raised[3], props, orca, seen), Number(raised[2] ?? raised[4]))
  const fn = /^(var|color-mix)\((.*)\)$/s.exec(v)
  if (!fn) return parse(v)
  const args = splitTop(fn[2])
  if (fn[1] === 'var') {
    const name = args[0]
    assert.ok(!seen.includes(name), `custom property loop at ${name}`)
    if (name.startsWith('--orca-') && name in orca) return parse(orca[name])
    const own = name.startsWith('--orca-') ? undefined : props.get(name)
    if (own !== undefined) return resolve(own, props, orca, [...seen, name])
    assert.ok(args.length > 1, `no ${name} and no fallback`)
    return resolve(args.slice(1).join(','), props, orca, seen)
  }
  assert.ok(args[0] === 'in srgb' && args.length === 3, `color-mix form: ${v}`)
  const side = (text: string): [Rgba, number | undefined] => {
    const m = /^(.*?)\s+(\d+(?:\.\d+)?)%$/s.exec(text)
    return m ? [resolve(m[1], props, orca, seen), Number(m[2])] : [resolve(text, props, orca, seen), undefined]
  }
  const [a, pa] = side(args[1])
  const [b, pb] = side(args[2])
  return mix(a, pa, b, pb)
}

/** The theme's colours read the way a browser reads them with `orca` as the frame's --orca-* variables (none: the fallbacks). */
async function theme(selector: string, orca: Record<string, string> = {}): Promise<(name: string) => Rgba> {
  const source = await css()
  const light = tokens(source, LIGHT)
  const own = selector === LIGHT ? light : new Map([...light, ...tokens(source, selector)])
  const bg = resolve('var(--bg)', own, orca)
  return (name) => over(resolve(`var(${name})`, own, orca), bg)
}

/** Orca fills every token a theme leaves out from its background and foreground: muted text 70% and the border 16% of the foreground. */
function orcaTheme(background: string, foreground: string, extra: Record<string, string> = {}): Record<string, string> {
  const [bg, fg] = [parse(background), parse(foreground)]
  const hex = (c: Rgba): string => '#' + [c.r, c.g, c.b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')
  return {
    '--orca-background': background,
    '--orca-foreground': foreground,
    '--orca-muted-foreground': hex(mix(fg, 70, bg, 30)),
    '--orca-border': hex(mix(fg, 16, bg, 84)),
    '--orca-destructive': '#ff6568',
    ...extra
  }
}

/** The dark palettes the panel is checked under: none (the GitHub Dark fallbacks) and the frame's variables for several themes.
 *  `muted` is the contrast the muted text must hold: 4.5 everywhere except One Dark. There Orca's own muted text (70% of the
 *  foreground) is 4.03:1 on the page, and --text-2 stays Orca's exactly, so --text-3 (98% of it) cannot pass 3.2:1 on the lightest
 *  raised row without being louder than --text-2. Tokyo Night's muted text is 5.86:1 on the page: 4.56 on the lightest row.
 *  The Working chip (amber text on its tint) and the error banner hold 4.5, or 4.0 in One Dark (its amber and red sit on the same light page). */
const DARK_SETS: Array<[string, Record<string, string>, number]> = [
  ['fallbacks', {}, 4.5],
  ['Orca default', orcaTheme('#0a0a0a', '#f0f0f0', { '--orca-muted-foreground': '#acacac', '--orca-border': '#ffffff12', '--orca-card': '#171717' }), 4.5],
  ['GitHub Dark', orcaTheme('#0d1117', '#e6edf3', { '--orca-muted-foreground': '#9198a1', '--orca-border': '#30363d' }), 4.5],
  ['Dracula', orcaTheme('#282a36', '#f8f8f2'), 4.5],
  ['One Dark', orcaTheme('#282c34', '#abb2bf'), 3.2],
  ['Tokyo Night', orcaTheme('#1a1b26', '#c0caf5'), 4.5],
  ['warm dark', orcaTheme('#1c1917', '#f5f5f4'), 4.5],
  ['blue dark', orcaTheme('#0b1220', '#dbe4f3'), 4.5]
]

const THEMES: Array<[string, string, Record<string, string>, number]> = [
  ['light', LIGHT, {}, 4.5],
  ...DARK_SETS.map(([name, orca, muted]): [string, string, Record<string, string>, number] => [`dark (${name})`, DARK, orca, muted])
]

test('a done row or card keeps its ref at full opacity, so it holds the muted-text contrast (--text-3, tested above)', async () => {
  const all = rules(await css())
  for (const [sel, body] of all.filter(([sel]) => /is-done/.test(sel) && /row-ref|card-ref/.test(sel)))
    assert.ok(!/opacity\s*:/.test(body), `${sel.slice(-60)} sets opacity: the ref drops under 4.5:1`)
  const base = all.filter(([sel]) => /(^|\n)\.row-ref,\s*\.card-ref$/.test(sel))
  assert.ok(base.length === 1 && /color:\s*var\(--text-3\)/.test(base[0][1]), 'the ref is --text-3')
})

test("a done row or card dims its labels and session chip with the muted text colour, not opacity (faded text drops under 4.5:1)", async () => {
  const all = rules(await css())
  for (const target of ['.label', '.session-chip']) {
    const own = all.filter(([sel]) => sel.split(',').some((s) => s.trim() === `.is-done ${target}`))
    assert.ok(own.length >= 1, `no .is-done ${target} rule`)
    for (const [sel, body] of own) assert.ok(!/opacity\s*:/.test(body), `${sel} sets opacity on text`)
    assert.match(own.map(([, body]) => body).join('\n'), /(^|[\s;])color:\s*var\(--text-3\)/, `.is-done ${target} is --text-3, tested above`)
  }
  // The decorative dots may fade: they are not text, and the chip's name says the state.
  assert.ok(all.some(([sel, body]) => sel === '.is-done .label::before' && /opacity:/.test(body)), 'a done label keeps a faded dot')
})

test('a done row or card keeps the priority pill in its priority colour, as the filter button shows it', async () => {
  for (const [sel, body] of rules(await css()))
    assert.ok(!(/is-done/.test(sel) && /\.chip(?![-\w])/.test(sel) && /(^|[\s;])(color|background|opacity)\s*:/.test(body)), `${sel.slice(-60)} restyles a done pill`)
})

/** High, Medium and Low pills: the chip's text on its own fill, in every theme (PRIORITY_COLOR in view.ts). */
for (const [name, selector, orca] of THEMES) {
  test(`${name}: the High, Medium and Low pills read 4.5:1`, async () => {
    const source = await css()
    const light = tokens(source, LIGHT)
    const dark = selector === DARK
    const own = dark ? new Map([...light, ...tokens(source, DARK)]) : light
    const page = resolve('var(--bg)', own, orca)
    for (const color of ['red', 'orange', 'blue']) {
      const props = new Map([...own, ...tokens(source, `[data-color='${color}']`)])
      if (dark)
        for (const override of [`${DARK} [data-color='${color}']`, `${DARK} [data-color]`, `${DARK} .chip[data-color]`])
          for (const [k, v] of tokens(source, override)) props.set(k, v)
      const fill = over(resolve('var(--c-bg)', props, orca), page)
      const r = ratio(over(resolve('var(--c-fg)', props, orca), fill), fill)
      assert.ok(r >= 4.5, `${color}: ${r.toFixed(2)}`)
    }
  })
}

for (const [name, selector, orca, muted] of THEMES) {
  test(`${name}: muted text reads ${muted}:1 on the page, a card, a hovered row and a column`, async () => {
    const t = await theme(selector, orca)
    const bg = t('--bg')
    for (const surface of ['--bg', '--hover', '--card', '--card-hover', '--notes-bg', '--notes-hover']) {
      const r = ratio(t('--text-3'), t(surface))
      assert.ok(r >= muted, `--text-3 on ${surface}: ${r.toFixed(2)}`)
    }
    const column = ratio(t('--text-3'), over(t('--column'), bg))
    assert.ok(column >= muted, `--text-3 on --column: ${column.toFixed(2)}`)
  })

  test(`${name}: muted text stays quieter than secondary text`, async () => {
    const t = await theme(selector, orca)
    const [two, three] = [ratio(t('--text-2'), t('--bg')), ratio(t('--text-3'), t('--bg'))]
    assert.ok(three < two, `--text-3 ${three.toFixed(2)} must sit under --text-2 ${two.toFixed(2)}`)
  })

  test(`${name}: status glyphs hold 3:1 at rest`, async () => {
    const t = await theme(selector, orca)
    for (const glyph of ['--text-3', '--doing', '--review', '--done'])
      for (const surface of ['--bg', '--hover', '--card', '--card-hover']) {
        const r = ratio(t(glyph), t(surface))
        assert.ok(r >= 3, `${glyph} on ${surface}: ${r.toFixed(2)}`)
      }
  })

  test(`${name}: a hovered open status icon holds 3:1 on its circle (--active)`, async () => {
    const t = await theme(selector, orca)
    for (const glyph of ['--text-2', '--doing', '--review']) {
      const r = ratio(t(glyph), t('--active'))
      assert.ok(r >= 3, `${glyph} on --active: ${r.toFixed(2)}`)
    }
  })

  test(`${name}: the Working chip and the error banner read 4.5:1`, async () => {
    const t = await theme(selector, orca)
    for (const surface of ['--bg', '--hover', '--card']) {
      const chip = ratio(t('--doing-ink'), tint(t('--doing'), 0.14, t(surface)))
      assert.ok(chip >= (muted < 4.5 ? 4 : 4.5), `Working chip on ${surface}: ${chip.toFixed(2)}`)
    }
    const error = ratio(t('--danger'), t('--danger-soft'))
    assert.ok(error >= (muted < 4.5 ? 4 : 4.5), `error banner: ${error.toFixed(2)}`)
  })
}

/** GitHub Dark Default as the dark theme looked before it followed Orca: what the fallbacks must still give, to 6 of 255 a channel. */
const GITHUB_DARK: Array<[string, string]> = [
  ['--bg', '#0d1117'],
  ['--text', '#e6edf3'],
  ['--text-2', '#9198a1'],
  ['--text-3', '#929aa4'], // lifted from #848d97: the fallback's muted colour is under the lightness floor
  ['--hover', '#161b22'],
  ['--active', '#21262d'],
  ['--border', '#21262d'],
  ['--border-strong', '#30363d'],
  ['--box', '#767b82'], // lifted from GitHub's #484f58: checkbox and field edges need 3:1 on page and raised cards
  ['--accent', '#2f81f7'],
  ['--danger', '#ff6b60'], // these two lifted from #f85149 and #d29922, which are under the lightness floor for text
  ['--doing-ink', '#e3a939'],
  ['--card', '#161b22'],
  ['--card-hover', '#1c2128'],
  ['--notes-bg', '#161b22'],
  ['--notes-hover', '#21262d'],
  ['--notes-active', '#30363d']
]

for (const [name, background, foreground] of [
  ['One Dark', '#282c34', '#abb2bf'],
  ['Solarized Dark', '#002b36', '#93a1a1']
]) {
  test(`dim theme ${name}: muted text is lifted to 4.5:1 on the page, a card, a hovered row and a column`, async () => {
    const t = await theme(DARK, orcaTheme(background, foreground))
    for (const surface of ['--bg', '--card', '--hover']) {
      const r = ratio(t('--text-3'), t(surface))
      assert.ok(r >= 4.5, `--text-3 on ${surface}: ${r.toFixed(2)}`)
    }
    assert.ok(ratio(t('--text-3'), over(t('--column'), t('--bg'))) >= 4.5, 'column')
    assert.ok(ratio(t('--text-3'), t('--bg')) < ratio(t('--text-2'), t('--bg')), 'still quieter than secondary text')
  })
}

test('dark: with no --orca-* variables the tokens are GitHub Dark Default as before', async () => {
  const t = await theme(DARK)
  for (const [name, hex] of GITHUB_DARK) {
    const [got, want] = [t(name), parse(hex)]
    for (const k of ['r', 'g', 'b'] as const) assert.ok(Math.abs(got[k] - want[k]) <= 6, `${name}: ${k} ${got[k].toFixed(1)}, was ${want[k]}`)
  }
})

test('dark: the page, text, muted text and border are the frame\'s own, and every other surface is built from them', async () => {
  for (const [name, orca] of DARK_SETS.slice(1)) {
    const t = await theme(DARK, orca)
    const near = (token: string, value: string): void => {
      const [got, want] = [t(token), parse(value)]
      for (const k of ['r', 'g', 'b'] as const) assert.ok(Math.abs(got[k] - want[k]) <= 1, `${name} ${token}: ${got[k]} vs ${value}`)
    }
    near('--bg', orca['--orca-background'])
    near('--text', orca['--orca-foreground'])
    // A dim theme's muted colour is lifted to a readable lightness (below); any other is kept as it is.
    if (luminance(parse(orca['--orca-muted-foreground'])) > 0.33) near('--text-2', orca['--orca-muted-foreground'])
    const [bg, fg] = [luminance(t('--bg')), luminance(t('--text'))]
    for (const surface of ['--hover', '--active', '--card', '--card-hover', '--notes-bg', '--notes-hover', '--notes-active', '--border', '--box']) {
      const l = luminance(t(surface))
      assert.ok(l > bg && l < fg, `${name} ${surface} sits between the page and the text`)
    }
    assert.ok(luminance(t('--active')) > luminance(t('--hover')), `${name}: active is a step above hover`)
  }
})

test('dark: two themes give two sets of surfaces (no surface is a fixed colour)', async () => {
  const [a, b] = [await theme(DARK, DARK_SETS[3][1]), await theme(DARK, DARK_SETS[6][1])]
  for (const surface of ['--bg', '--hover', '--active', '--card', '--card-hover', '--column', '--notes-bg', '--notes-hover', '--notes-active', '--border', '--box', '--text-3'])
    assert.ok(JSON.stringify(a(surface)) !== JSON.stringify(b(surface)), `${surface} is the same in Dracula and the warm dark`)
})

test('dark: the mapped tokens hold no colour of their own outside a var() fallback', async () => {
  const own = tokens(await css(), DARK)
  const mapped = ['--bg', '--text', '--text-2', '--text-3', '--hover', '--active', '--border', '--border-strong', '--box', '--danger', '--danger-soft', '--column', '--card', '--card-hover', '--notes-bg', '--notes-hover', '--notes-active']
  for (const name of mapped) {
    const bare = (own.get(name) ?? '').replace(/var\(--orca-[\w-]+,\s*#[0-9a-f]{6}\)/gi, '')
    assert.ok(own.has(name) && !/#[0-9a-f]{3,8}|rgba?\(/i.test(bare), `${name} is a fixed colour: ${own.get(name)}`)
  }
})

/** Every rule as [selector, declarations], at any depth (media queries included). */
function rules(source: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  const plain = source.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of plain.matchAll(/([^{};]+)\{([^{}]*)\}/g)) out.push([m[1].trim(), m[2]])
  return out
}

test('target size: the bottom-panel rows and the show-more button are at least 24px high (WCAG 2.5.8)', async () => {
  const all = rules(await css())
  for (const sel of ['.dn-row', '.ag-row', '.sec-more']) {
    const own = all.filter(([selector]) => selector === sel)
    assert.ok(own.length === 1, `no single ${sel} rule`)
    assert.match(own[0][1], /min-height:\s*24px/, sel)
  }
})

test('hovering an open status icon draws a circle behind it: under an Orca theme --text-2 is nearly --text-3, so the colour change alone shows nothing', async () => {
  const hover = rules(await css()).find(([sel]) => sel === ".status-icon:not([data-status='done']):hover")
  assert.ok(hover, 'no hover rule for an open status icon')
  assert.match(hover?.[1] ?? '', /color:\s*var\(--text-2\)/)
  assert.match(hover?.[1] ?? '', /background:\s*var\(--active\)/)
})

test('target size: the session chip and the parent or sub-issue chip are 24px high to the pointer without taking room (WCAG 2.5.8)', async () => {
  const all = rules(await css())
  const rule = (sel: string): string => all.filter(([selector]) => selector.split(',').map((s) => s.trim()).includes(sel)).map(([, body]) => body).join('\n')
  const height = (body: string): number => Number(/height:\s*(\d+)px/.exec(body)?.[1])
  assert.equal(height(rule('.session-chip')), 20)
  assert.equal(height(rule('.row > .row-kin')), 20)
  for (const sel of ['.session-chip', '.row-kin']) {
    assert.match(rule(sel), /position:\s*relative/, `${sel} holds its own hit area`)
    const hit = rule(`${sel}::before`)
    assert.match(hit, /content:\s*''/, `${sel}::before`)
    assert.match(hit, /position:\s*absolute/, `${sel}::before leaves the layout alone`)
    const grow = /inset:\s*(-\d+)px 0\b/.exec(hit)
    assert.ok(grow, `${sel}::before reaches above and below by a fixed amount`)
    assert.ok(20 - 2 * Number(grow?.[1]) >= 24, `${sel} is ${20 - 2 * Number(grow?.[1])}px high to the pointer`)
  }
})

test('narrow composer: the input may shrink to a few characters, so the + icon and the label stay on one line at 160px', async () => {
  const own = rules(await css()).filter(([selector]) => selector === '.composer input')
  assert.ok(own.length === 1, 'no single narrow .composer input rule')
  const flex = /flex:\s*1 1 (\d+(?:\.\d+)?)(em|px)?/.exec(own[0][1])
  assert.ok(flex, 'the narrow input has no flex shorthand')
  // 160px viewport: 2px border + 20px padding + 16px icon + 8px gap leave 114px; the input's basis must fit in it at 13px type.
  const basis = flex?.[2] === 'em' ? Number(flex[1]) * 13 : Number(flex?.[1])
  assert.ok(basis <= 114, `basis ${basis}px does not fit beside the icon at 160px`)
  assert.match(own[0][1], /text-overflow:\s*ellipsis/)
})

test('the composer and the search box keep their height when the list is tall (no flex shrink)', async () => {
  const own = rules(await css()).filter(([selector]) => selector === '.composer,\n.search')
  assert.ok(own.length === 1, 'no .composer, .search rule')
  assert.match(own[0][1], /flex:\s*none|flex-shrink:\s*0/)
})

test('focus: one base ring, a 2px solid outline in the accent colour with an offset', async () => {
  const base = rules(await css()).find(([selector]) => selector === ':focus-visible')
  assert.ok(base, 'no base :focus-visible rule')
  assert.match(base?.[1] ?? '', /outline:\s*2px solid var\(--accent\)/)
  assert.match(base?.[1] ?? '', /outline-offset:\s*\d+px/)
})

test('focus: no :focus-visible rule takes the outline away or draws a box-shadow ring instead', async () => {
  for (const [selector, body] of rules(await css())) {
    if (!selector.includes(':focus-visible')) continue
    // The title and card-open buttons' rings are drawn on the boxes they stretch over (next test): on the button alone it would be cut off at the box's edge.
    if (selector === '.title:focus-visible' || selector === '.card-open:focus-visible') continue
    assert.ok(!/outline:\s*(none|0)\b/.test(body), selector)
    assert.ok(!/box-shadow:[^;]*var\(--ring\)/.test(body), selector)
  }
})

test('focus: controls that hid the outline for good no longer do', async () => {
  const hidden = rules(await css())
    .filter(([, body]) => /outline:\s*none/.test(body))
    .map(([selector]) => selector)
  // Only a field inside a box that shows the focus itself, the stretched row/card title buttons (their containers show the ring), and the targets focus moves to when a view opens (not controls).
  assert.deepEqual(hidden.sort(), ['.card-open:focus-visible', '.composer input,\n.search input', '.details:focus,\n.page-title:focus,\n.guide-h:focus', '.notes-body', '.title:focus-visible'].sort())
})

test("focus: a row's title button and a board card's open button, stretched over their boxes, show the base ring on those boxes, also in forced colours", async () => {
  const source = await css()
  const box = rules(source).find(([selector]) => selector === '.title-box:has(> .title:focus-visible)')
  assert.ok(box, 'no ring on the title box')
  assert.match(box?.[1] ?? '', /outline:\s*2px solid var\(--accent\)/)
  assert.match(box?.[1] ?? '', /outline-offset:\s*\d+px/)
  assert.match(source, /@media \(forced-colors: active\) \{\s*\.title-box:has\(> \.title:focus-visible\) \{[^}]*outline-color:\s*Highlight/)
  const card = rules(source).find(([selector]) => selector === '.card:has(.card-open:focus-visible)')
  assert.ok(card, 'no ring on the board card')
  assert.match(card?.[1] ?? '', /outline:\s*2px solid var\(--accent\)/)
  assert.match(card?.[1] ?? '', /outline-offset:\s*\d+px/)
  assert.match(source, /@media \(forced-colors: active\) \{\s*\.card:has\(\.card-open:focus-visible\) \{[^}]*outline-color:\s*Highlight/)
})

test('focus: forced colours keep a ring in the system highlight', async () => {
  const source = await css()
  const at = source.indexOf('@media (forced-colors: active)')
  assert.ok(at >= 0, 'no forced-colors query')
  assert.match(source.slice(at, at + 400), /:focus-visible\s*\{[^}]*outline:\s*2px solid (Highlight|CanvasText)/)
})

for (const [name, selector, orca] of THEMES) {
  test(`${name}: the focus ring holds 3:1 on every surface it can sit on`, async () => {
    const t = await theme(selector, orca)
    for (const surface of ['--bg', '--hover', '--active', '--card', '--card-hover', '--notes-bg', '--notes-hover']) {
      const r = ratio(t('--accent'), t(surface))
      assert.ok(r >= 3, `--accent on ${surface}: ${r.toFixed(2)}`)
    }
    const column = ratio(t('--accent'), over(t('--column'), t('--bg')))
    assert.ok(column >= 3, `--accent on --column: ${column.toFixed(2)}`)
  })
}

/** The declarations of every rule that lists `selector`, media queries included. */
const declared = (source: string, selector: string): string =>
  rules(source)
    .filter(([list]) => list.split(',').some((s) => s.trim() === selector))
    .map(([, body]) => body)
    .join('\n')

/** The `var()` a rule's `property` is set to. */
const token = (source: string, selector: string, property: string): string => {
  const found = new RegExp(`(^|[\\s;])${property}:\\s*var\\((--[\\w-]+)\\)`).exec(declared(source, selector))
  assert.ok(found, `${selector}: ${property} is not a token`)
  return found?.[2] ?? ''
}

for (const [name, selector, orca, muted] of THEMES) {
  test(`${name}: Needs you and "waiting by" read 4.5:1 (1.4.3)`, async () => {
    const [source, t] = [await css(), await theme(selector, orca)]
    const floor = muted < 4.5 ? 4 : 4.5
    const chipInk = token(source, '.ag-chip.is-needs', 'color')
    const byInk = token(source, ".wait-part[data-kind='by']", 'color')
    for (const surface of ['--bg', '--hover', '--card']) {
      const chip = ratio(t(chipInk), tint(t('--waiting'), 0.16, t(surface)))
      assert.ok(chip >= floor, `Needs you on ${surface}: ${chip.toFixed(2)}`)
      const by = ratio(t(byInk), t(surface))
      assert.ok(by >= floor, `waiting by on ${surface}: ${by.toFixed(2)}`)
    }
  })

  test(`${name}: the Start button, the settings segments and the switches hold their contrast`, async () => {
    const [source, t] = [await css(), await theme(selector, orca)]
    const floor = muted < 4.5 ? 4 : 4.5
    const start = ratio(t(token(source, '.start-btn', 'color')), t(token(source, '.start-btn', 'background')))
    assert.ok(start >= floor, `Start: ${start.toFixed(2)}`)
    const segment = ratio(t(token(source, '.segment', 'color')), t('--active'))
    // The segment is secondary text: One Dark holds it at the muted floor, as above.
    assert.ok(segment >= (muted < 4.5 ? muted : 4.5), `segment on --active: ${segment.toFixed(2)}`)
    const knob = t(token(source, '.switch-knob', 'background'))
    for (const sel of ['.switch', ".switch[aria-checked='true']"]) {
      const track = t(token(source, sel, 'background'))
      assert.ok(ratio(track, t('--bg')) >= 3, `${sel} on the page: ${ratio(track, t('--bg')).toFixed(2)}`)
      assert.ok(ratio(knob, track) >= 3, `${sel} knob: ${ratio(knob, track).toFixed(2)}`)
    }
  })
}

/** Accent and red text, in the default themes and in dim ones, on every surface it is drawn on. Orca's own red and GitHub's. */
const INK_THEMES: Array<[string, string, Record<string, string>]> = [
  ...THEMES.map(([name, selector, orca]): [string, string, Record<string, string>] => [name, selector, orca]),
  ['dark (Solarized Dark)', DARK, orcaTheme('#002b36', '#839496')],
  ['dark (One Dark, GitHub red)', DARK, orcaTheme('#282c34', '#abb2bf', { '--orca-destructive': '#f85149' })]
]

for (const [name, selector, orca] of INK_THEMES) {
  test(`${name}: accent, red, Needs you and Working text read 4.5:1 on the page, a hovered row, a hovered card and the notes`, async () => {
    const [source, t] = [await css(), await theme(selector, orca)]
    const surfaces = ['--bg', '--hover', '--card', '--card-hover', '--notes-bg']
    for (const sel of ['.md a', ".wait-part[data-kind='for']", '.cal-day.is-today .cal-n', '.notes-empty button', '.lo-make:hover', 'button.sec-more:hover', '.error'])
      for (const surface of surfaces) {
        const r = ratio(t(token(source, sel, 'color')), t(surface))
        assert.ok(r >= 4.5, `${sel} on ${surface}: ${r.toFixed(2)}`)
      }
    for (const [ink, fill, share] of [['--waiting-ink', '--waiting', 0.16], ['--doing-ink', '--doing', 0.14]] as Array<[string, string, number]>)
      for (const surface of surfaces) {
        const r = ratio(t(ink), tint(t(fill), share, t(surface)))
        assert.ok(r >= 4.5, `${ink} on its tint over ${surface}: ${r.toFixed(2)}`)
      }
    const start = selector === DARK ? `${DARK} .start-btn` : '.start-btn'
    const r = ratio(t(token(source, '.start-btn', 'color')), t(token(source, start, 'background')))
    assert.ok(r >= 4.5, `Start: ${r.toFixed(2)}`)
    const badge = selector === DARK ? `${DARK} .filter-count` : '.filter-count'
    const br = ratio(t(token(source, '.filter-count', 'color')), t(token(source, badge, 'background')))
    assert.ok(br >= 4.5, `filter-count: ${br.toFixed(2)}`)
    const props = new Map([...tokens(source, LIGHT), ...(selector === DARK ? tokens(source, DARK) : [])])
    const stuckBg = resolve(`var(${token(source, '.session-chip.is-stuck', 'background')})`, props, orca)
    for (const surface of surfaces) {
      const sr = ratio(t(token(source, '.session-chip.is-stuck', 'color')), over(stuckBg, t(surface)))
      assert.ok(sr >= 4.5, `stuck chip on ${surface}: ${sr.toFixed(2)}`)
    }
  })

  test(`${name}: a search match in a note's row reads 4.5:1`, async () => {
    const [source, t] = [await css(), await theme(selector, orca)]
    const props = new Map([...tokens(source, LIGHT), ...(selector === DARK ? tokens(source, DARK) : [])])
    const [back, ink] = [token(source, '.note-snippet mark', 'background'), token(source, '.note-snippet mark', 'color')]
    for (const surface of ['--notes-bg', '--notes-hover', '--notes-active']) {
      const fill = over(resolve(`var(${back})`, props, orca), t(surface))
      const r = ratio(t(ink), fill)
      assert.ok(r >= 4.5, `a match on ${surface}: ${r.toFixed(2)}`)
    }
  })
}

test("light: the ref on a picked row and the dates on the open note's row read 4.5:1", async () => {
  const [source, t] = [await css(), await theme(LIGHT)]
  for (const [row, surface] of [['.row.is-picked', '--active'], ['.note-row.is-on', '--notes-active']]) {
    const own = /--text-3:\s*var\((--[\w-]+)\)/.exec(declared(source, row))?.[1] ?? '--text-3'
    const r = ratio(t(own), t(surface))
    assert.ok(r >= 4.5, `muted text in ${row}: ${r.toFixed(2)}`)
  }
})

test('target size: small controls are 24px to the pointer (WCAG 2.5.8)', async () => {
  const source = await css()
  for (const sel of ['.label-x', '.swatch', '.switch']) {
    assert.match(declared(source, sel), /position:\s*relative/, `${sel} holds its own hit area`)
    assert.match(declared(source, `${sel}::before`), /position:\s*absolute;\s*inset:\s*-\d+px/, `${sel}::before`)
  }
  for (const sel of ['.labels-edit .label-name', '.tag-add', '.segment', '.parent-link', '.proj-status .link-btn'])
    assert.match(declared(source, sel), /(^|[\s;])(min-)?height:\s*24px/, sel)
  assert.match(declared(source, '.labels-edit .label-name'), /min-width:\s*24px/)
})

test('forced colours: switches, the selected tab, chip, segment and swatch, and the progress bar stay visible', async () => {
  const source = await css()
  const forced = source.slice(source.lastIndexOf('@media (forced-colors: active)'))
  for (const [sel, wanted] of [
    ['.switch', /border:\s*1px solid ButtonText/],
    ['.switch-knob', /background:\s*ButtonText/],
    [".switch[aria-checked='true']", /background:\s*Highlight/],
    [".tab[aria-selected='true']::before", /background:\s*Highlight/],
    [".chips .chip[aria-checked='true']", /background:\s*Highlight/],
    ["html.dark[data-appearance='auto'] .segmented::before", /background:\s*Highlight/],
    [".segment[aria-checked='true']", /color:\s*HighlightText/],
    ['.seg', /background:\s*CanvasText/],
    [".seg[data-status='done']", /background:\s*Highlight/],
    ['.swatch', /forced-color-adjust:\s*none/],
    ['.swatch.is-on', /outline:\s*2px solid CanvasText/],
    ['.legend-dot', /forced-color-adjust:\s*none/],
    [".status-icon[data-status='done'] .s-tick", /stroke:\s*Canvas/]
  ] as Array<[string, RegExp]>)
    assert.match(declared(forced, sel), wanted, `${sel} in forced colours`)
})

test('header: at 290px and narrower the buttons keep >=2px gap and 24px targets while keeping Help (?) visible', async () => {
  const source = await css()
  const block = source.slice(source.indexOf('@media (max-width: 290px)'))
  assert.match(block, /^@media \(max-width: 290px\) \{\s*\.head-actions \{\s*gap: 2px;\s*\}\s*\.head-actions \.icon-btn,\s*\.head-more \.menu-button \{\s*width: 24px;\s*\}\s*\}/)
})

test('command palette: dialog.modal-dialog.cmd-palette overrides dialog.modal-dialog with padding: 0, gap: 0, and forced-colors border', async () => {
  const source = await css()
  const baseIdx = source.indexOf('dialog.modal-dialog {')
  const palIdx = source.indexOf('dialog.modal-dialog.cmd-palette {')
  assert.ok(baseIdx >= 0 && palIdx > baseIdx, 'dialog.modal-dialog.cmd-palette must appear after dialog.modal-dialog')
  assert.match(declared(source, 'dialog.modal-dialog.cmd-palette'), /padding:\s*0\b/)
  assert.match(declared(source, 'dialog.modal-dialog.cmd-palette'), /width:\s*min\(460px/)
  assert.match(declared(source, 'dialog.modal-dialog.cmd-palette[open]'), /gap:\s*0\b/)
  const forced = source.slice(source.lastIndexOf('@media (forced-colors: active)'))
  assert.match(declared(forced, 'dialog.modal-dialog.cmd-palette'), /border:\s*1px solid CanvasText/)
})
