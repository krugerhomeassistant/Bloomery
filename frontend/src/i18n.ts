import { format as dfFormat } from 'date-fns'
import { af as dfAf } from 'date-fns/locale/af'
import { hu as dfHu } from 'date-fns/locale/hu'
import { STRINGS as AF } from './locales/af'
import { STRINGS as HU } from './locales/hu'

export const LANGS = { en: 'English', af: 'Afrikaans', hu: 'Magyar' } as const
export type Lang = keyof typeof LANGS

const CATALOGS: Record<string, Record<string, string>> = { af: AF, hu: HU }
// Share links can be opened in the same browser as the account, even while signed in.
const storageKey = location.pathname.startsWith('/share/') ? 'bloomery.partner.lang' : 'lang'
const stored = () => { try { return localStorage.getItem(storageKey) } catch { return null } }
export const detectLang = (): Lang => {
  const s = stored()
  const code = s && Object.hasOwn(LANGS, s) ? s : navigator.language?.toLowerCase().split('-')[0]
  return code && Object.hasOwn(LANGS, code) ? code as Lang : 'en'
}

let current: Lang = detectLang()
export const getLang = () => current
export function setLang(l: Lang) {
  current = l
  document.documentElement.lang = l
  try { localStorage.setItem(storageKey, l) } catch {}
}
document.documentElement.lang = current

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
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s
}
/** Marks a string for translation without translating it yet (module-level constants); render it with t(). */
export const N_ = (text: string) => text

export const plural = (n: number, one: string, many: string, vars?: Record<string, string | number | null | undefined>) => t(n === 1 ? one : many, { n, ...vars })

// Hungarian dates put the year first and the weekday last.
const huDates: Record<string, string> = {
  'MMM d': 'MMM d.', 'd MMM': 'MMM d.', 'MMM yy': 'yy. MMM', 'MMMM yyyy': 'yyyy. MMMM',
  'MMM d, yyyy': 'yyyy. MMM d.', 'd MMM yyyy': 'yyyy. MMM d.', 'd MMM yyyy, HH:mm': 'yyyy. MMM d. HH:mm',
  'EEE, MMM d': 'MMM d., EEE', 'EEEE, MMMM d': 'MMMM d., EEEE',
}
export const format = (d: Date | number | string, pattern: string) => {
  if (current === 'hu') return dfFormat(d, huDates[pattern] ?? pattern, { locale: dfHu })
  return dfFormat(d, pattern, { locale: current === 'af' ? dfAf : undefined })
}

// Keep multi-letter abbreviations such as Cs, Sze and Szo distinct.
export const weekdayLabel = (day: string) => current === 'hu' ? t(day) : t(day)[0]
export { CATALOGS }
