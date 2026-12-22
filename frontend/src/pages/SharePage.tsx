import { useEffect, useState } from 'react'
import { addDays, getDay, parseISO } from 'date-fns'
import { format, t, weekdays } from '../i18n'
import { useApp } from '../state'
import LanguageSelect from '../components/LanguageSelect'
import { ovulationStyle } from '../ovulation'
import { Heart } from 'lucide-react'
import { api, type Overview, type Pregnancy, type Status } from '../api'
import { CycleRing } from '../components/CycleRing'
import { Logo, Spinner } from '../components/ui'

type View = {
  symptoms?: { date: string; labels: string[] }
  name: string; today: string; status: Status; current_cycle: Overview['current_cycle']; predicted_cycle_length: number
  next_period: string | null; phase: string | null; tip: string | null; pregnancy?: Pregnancy | null; hormonal?: boolean; days: { date: string; kind: string | null }[]
}
const KIND: Record<string, string> = {
  period: 'bg-pink-500 text-white', predicted_period: 'border-2 border-dashed border-pink-400 text-pink-500',
  fertile: 'text-teal-500 font-black', ovulation: ovulationStyle(),
}

/** Read-only partner view, opened from a share link. No login. */
export default function SharePage({ token }: { token: string }) {
  const { lang } = useApp()
  const [v, setV] = useState<View | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let request = 0
    const refresh = async () => {
      const id = ++request
      if (document.hidden) {
        setV(null)
        return
      }
      try {
        const view = await api<View>(`/api/share/${token}?lang=${lang}`, { today: false })
        if (id === request) { setV(view); setErr('') }
      } catch (e) {
        if (id === request) { setV(null); setErr((e as Error).message) }
      }
    }
    refresh()
    const timer = window.setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      request++
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [token, lang])

  if (err) return <div className="flex min-h-full flex-col items-center justify-center gap-4 p-8 text-center"><Logo size={56} /><p className="text-muted">{err}</p><LanguageSelect /></div>
  if (!v) return <div className="pt-40"><Spinner /></div>

  const start = parseISO(v.days[0].date)
  const offset = (getDay(start) + 6) % 7
  return (
    <div className="mx-auto max-w-md px-4 pt-6 pb-10">
      <header className="mb-4 flex flex-wrap items-center gap-3 px-1">
        <Logo size={36} />
        <div className="min-w-32 flex-1 [overflow-wrap:anywhere]"><div className="text-sm font-semibold text-muted">{t('Shared with you')}</div><h1 className="text-2xl font-black">{t("{name}'s cycle", { name: v.name })}</h1></div>
        <LanguageSelect />
      </header>

      <CycleRing ov={{ ...v, luteal_length: 14, predicted_period_length: 5, uncertainty_days: 2, upcoming: [], mode: v.pregnancy ? 'pregnancy' : 'cycle', pregnancy: v.pregnancy ?? null, hormonal: !!v.hormonal } as Overview} />

      {v.symptoms && (
        <section className="card mt-4 p-4">
          <h2 className="mb-2 text-sm font-extrabold">{t('Shared symptoms')} · {format(parseISO(v.symptoms.date), 'MMM d')}</h2>
          <ul className="flex flex-wrap gap-2">
            {v.symptoms.labels.map((label, i) => (
              <li key={i} className="rounded-full bg-pink-50 px-3 py-1 text-sm font-semibold">{label}</li>
            ))}
          </ul>
        </section>
      )}

      {v.tip && (
        <div className="card mt-6 flex gap-3 p-4">
          <Heart className="shrink-0 text-pink-500" />
          <div><div className="font-extrabold">{t('How you can help')}</div><p className="text-sm text-muted">{v.tip}</p></div>
        </div>
      )}

      <div className="card mt-4 p-4">
        <div className="mb-3 flex flex-wrap justify-between gap-x-2 text-sm">
          <span className="font-extrabold">{t('Next 5 weeks')}</span>
          {v.next_period && <span className="text-muted">{t('Next period ~')}{format(parseISO(v.next_period), 'MMM d')}</span>}
        </div>
        <div className="grid grid-cols-7 gap-y-1.5 text-center text-xs font-bold text-muted">
          {weekdays().map((day, i) => <div key={i} aria-label={day}>{day.slice(0, lang === 'hu' ? 3 : 1).toUpperCase()}</div>)}
          {Array.from({ length: offset }, (_, i) => <div key={`e${i}`} />)}
          {v.days.map((d, i) => (
            <div key={d.date} className="flex justify-center">
              <span className={`grid h-9 w-9 place-items-center rounded-full text-sm ${d.kind ? KIND[d.kind] : 'text-ink'} ${i === 0 ? 'ring-2 ring-ink ring-offset-2 ring-offset-card' : ''}`}>
                {format(addDays(start, i), 'd')}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] font-semibold text-muted">
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-pink-500" />{t('Period')}</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2 border-dashed border-pink-400" />{t('Predicted')}</span>
          {!v.hormonal && !v.pregnancy && (
            <>
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-teal-400" />{t('Fertile')}</span>
              <span className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded-full ${KIND.ovulation}`} />{t('Predicted ovulation')}</span>
            </>
          )}
        </div>
      </div>
      <p className="mt-6 text-center text-xs text-muted">{t('Shared privately from Bloomery · predictions are estimates, not contraception')}</p>
    </div>
  )
}
