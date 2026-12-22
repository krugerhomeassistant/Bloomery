import { N_, t } from '../i18n'
import type { DayLog } from '../api'

const severity = [N_('None'), N_('Mild'), N_('Moderate'), N_('Severe'), N_('Very severe')]
export const scales = [
  { key: 'energy', title: N_('Energy'), labels: [N_('No energy'), N_('Low energy'), N_('Moderate energy'), N_('Energetic'), N_('Very energetic')] },
  { key: 'pain_level', title: N_('Pain'), labels: severity },
  { key: 'hot_flash_level', title: N_('Hot flashes'), labels: severity },
]

export function DailyRatings({ log, update, query }: { log: DayLog; update: (next: DayLog) => void; query: string }) {
  const title = t('Daily ratings')
  const visible = scales.filter(s => [title, t(s.title), ...s.labels.map(label => t(label))]
    .some(text => text.toLowerCase().includes(query)))
  if (!visible.length) return null
  return (
    <section className="card space-y-4 p-4">
      <div>
        <h3 className="font-extrabold">{title}</h3>
        <p className="text-xs text-muted">{t('Tap again to clear a rating.')}</p>
      </div>
      {visible.map(({ key, title, labels }) => {
        const value = log.tags[key]?.[0]
        const select = (level: string) => {
          const tags = { ...log.tags }
          if (value === level) delete tags[key]
          else tags[key] = [level]
          update({ ...log, tags })
        }
        return (
          <fieldset key={key} className="min-w-0">
            <legend className="mb-1 text-sm font-bold">
              {t(title)} · <span className="font-normal">{value == null ? t('Not logged') : t(labels[Number(value)])}</span>
            </legend>
            <div className="grid grid-cols-5 gap-1">
              {labels.map((label, i) => (
                <button key={i} type="button" aria-label={t(title) + ' · ' + t(label)} title={t(label)}
                  aria-pressed={value === String(i)} onClick={() => select(String(i))}
                  className="min-h-11 rounded-xl bg-pink-50 text-sm font-bold text-pink-800 aria-pressed:bg-pink-700 aria-pressed:text-white">
                  {i}
                </button>
              ))}
            </div>
            <div className="mt-1 flex justify-between gap-3 text-xs text-muted">
              <span>{t(labels[0])}</span><span className="text-right">{t(labels[4])}</span>
            </div>
          </fieldset>
        )
      })}
    </section>
  )
}

export type Ratings = Record<string, { levels: number[]; unrated: number; missing: number }>

export function RatingSummary({ ratings }: { ratings: Ratings }) {
  const recorded = scales.filter(({ key }) => ratings[key].missing < 30)
  if (!recorded.length) return null
  return (
    <section className="card mt-4 space-y-3 p-4">
      <h2 className="font-extrabold">{t('Daily ratings')} · {t('Last 30 days')}</h2>
      {recorded.map(({ key, title, labels }) => {
        const { levels, unrated, missing } = ratings[key]
        return (
          <div key={key}>
            <h3 className="mb-1 font-bold">{t(title)}</h3>
            <dl className="space-y-1 text-sm">
              {[...levels, unrated, missing].map((count, i) => count > 0 && (
                <div className="flex justify-between gap-2" key={i}>
                  <dt>{i < 5 ? t(labels[i]) : i === 5 ? t('Without a rating') : t('Not logged')}</dt>
                  <dd className="font-bold">{t('{n} d', { n: count })}</dd>
                </div>
              ))}
            </dl>
          </div>
        )
      })}
    </section>
  )
}
