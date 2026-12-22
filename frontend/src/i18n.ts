import { format as dfFormat, parseISO } from 'date-fns'
import languages from '../../backend/app/locales/languages.json'

export type Lang = keyof typeof languages
export const LANGS = Object.fromEntries(Object.entries(languages).map(([code, meta]) => [code, meta.name])) as Record<Lang, string>
type Catalog = Record<string, string>
const loaders = import.meta.glob<{ STRINGS: Catalog }>('./locales/*.ts')
const CATALOGS: Partial<Record<Lang, Catalog>> = {}
export async function loadLanguage(code: Lang) {
  if (code !== 'en' && !CATALOGS[code]) CATALOGS[code] = (await loaders['./locales/' + code + '.ts']()).STRINGS
}
const supported = (code: string | null): code is Lang => !!code && Object.hasOwn(LANGS, code)
const storageKey = typeof location !== 'undefined' && location.pathname.startsWith('/share/') ? 'bloomery.partner.lang' : 'lang'
const stored = () => { try { return localStorage.getItem(storageKey) } catch { return null } }
export const detectLang = (): Lang => {
  const s = stored()
  if (supported(s)) return s
  const browser = navigator.language.toLowerCase().split('-')[0]
  return supported(browser) ? browser : 'en'
}

let current: Lang = detectLang()
export const getLang = () => current
export const weekdays = () => languages[current].weekdays
export function setLang(l: Lang) {
  current = l
  document.documentElement.lang = l
  document.documentElement.dir = languages[l].direction
  try { localStorage.setItem(storageKey, l) } catch {}
}
setLang(current)

// The user's own word swaps ("period" -> "my time"), applied to every translated string. Whole words, any case.
let swaps: [RegExp, string][] = []
export function setWords(words: [string, string][]) {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  swaps = [...words].sort((a, b) => b[0].length - a[0].length).map(([a, b]) => [new RegExp(`(?<![\\p{L}\\p{N}_{}])${esc(a)}(?![\\p{L}\\p{N}_{}])`, 'giu'), b])
}
export const swap = (s: string) => swaps.reduce((acc, [rx, b]) => acc.replace(rx, (m) => (m.length > 1 && m === m.toUpperCase() ? b.toUpperCase() : m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase() ? b[0].toUpperCase() + b.slice(1) : b)), s)

/** t(key, vars): key is the English text with {name} placeholders; a missing translation falls back to English. */
export function t(text: string, vars?: Record<string, string | number | null | undefined>): string {
  let s = (current === 'en' ? undefined : CATALOGS[current]?.[text]) ?? text
  if (swaps.length) s = swap(s)  // before filling placeholders, so typed names and notes stay as they are
  if (!vars) return s
  return s.replace(/\{(\w+)\}/g, (match, key) => {
    if (!(key in vars)) return match
    const value = vars[key]
    return typeof value === 'number' && !Number.isInteger(value) ? formatNumber(value) : String(value)
  })
}
/** Marks a string for translation without translating it yet (module-level constants); render it with t(). */
export const N_ = (text: string) => text

// Only format values for display. Keep measurements, SVG coordinates and API values numeric.
export const formatNumber = (n: number, digits?: number) => new Intl.NumberFormat(languages[current].locale, {
  useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits,
}).format(n)

export const plural = (n: number, one: string, many: string, vars?: Record<string, string | number | null | undefined>) => t(new Intl.PluralRules(languages[current].locale).select(n) === 'one' ? one : many, { n, ...vars })

// Keep numeric keys and English patterns stable. Use locale-specific order and punctuation for display.
const shortDate = { day: 'numeric', month: 'short' } as const
const longDate = { day: 'numeric', month: 'long', weekday: 'long' } as const
const withYear = { ...shortDate, year: 'numeric' } as const
const dateOptions: Record<string, Intl.DateTimeFormatOptions> = {
  'EEE, MMM d': { ...shortDate, weekday: 'short' },
  'EEEE, MMMM d': longDate,
  'EEEE, MMMM d, yyyy': { ...longDate, year: 'numeric' },
  'MMM d': shortDate, 'd MMM': shortDate,
  'MMM d, yyyy': withYear, 'd MMM yyyy': withYear,
  'd MMM yyyy, HH:mm': { ...withYear, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  'MMMM yyyy': { month: 'long', year: 'numeric' },
  'MMM yy': { month: 'short', year: '2-digit' },
  'MMM': { month: 'short' }, 'EEEEE': { weekday: 'narrow' },
}
const dateFormats = new Map<string, Intl.DateTimeFormat>()
export function format(d: Date | number | string, pattern: string) {
  if (current === 'en' || !dateOptions[pattern]) return dfFormat(d, pattern)
  const key = current + ':' + pattern
  let formatter = dateFormats.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(languages[current].locale, dateOptions[pattern])
    dateFormats.set(key, formatter)
  }
  return formatter.format(typeof d === 'string' ? parseISO(d) : d)
}
export { CATALOGS }
