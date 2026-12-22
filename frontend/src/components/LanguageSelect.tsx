import { LANGS, t, type Lang } from '../i18n'
import { useApp } from '../state'

export default function LanguageSelect() {
  const { lang, changeLang } = useApp()
  return (
    <select data-language-picker=""
      aria-label={t('Language')}
      className="min-h-11 max-w-full rounded-xl border border-line bg-card px-2 text-sm font-semibold text-ink"
      value={lang}
      onChange={(e) => changeLang(e.target.value as Lang)}
    >
      {Object.entries(LANGS).sort(([, a], [, b]) => a.localeCompare(b, lang)).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
    </select>
  )
}
