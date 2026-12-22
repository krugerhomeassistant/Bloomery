import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ovulationLabel, ovulationStyle } from '../ovulation'
import { useSearchParams } from 'react-router-dom'
import { addDays, addMonths, eachDayOfInterval, endOfMonth, getDay, isAfter, isToday, parseISO, startOfMonth } from 'date-fns'
import { format, N_, t, weekdays } from '../i18n'
import { Check, ChevronUp, Pencil, Plus } from 'lucide-react'
import { api, iso, type DayInfo, type Overview } from '../api'
import { InfoDialog } from '../components/InfoDialog'
import { useApp, useFetch } from '../state'

const CHANCE: Record<string, string> = {
  low: N_('Low chance of pregnancy'),
  medium: N_('Medium chance of pregnancy'),
  high: N_('High chance of pregnancy'),
}

const PHASE_NAME: Record<string, string> = {
  menstrual: N_('Period'), follicular: N_('Follicular phase'), fertile: N_('Fertile window'), ovulation: N_('Ovulation day'), luteal: N_('Luteal phase'),
}

const PHASE_BAND: Record<string, string> = {
  menstrual: 'bg-pink-200 dark:bg-pink-500/30',
  follicular: 'bg-amber-200/70 dark:bg-amber-400/25',
  fertile: 'bg-teal-100 dark:bg-teal-400/25',
  ovulation: 'bg-teal-400/40 dark:bg-teal-400/35',
  luteal: 'bg-violet-200/80 dark:bg-violet-400/30',
}

const blockSize = 6

function useCalendar(month: string) {
  const { version } = useApp()
  const [blocks, setBlocks] = useState(0)
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState(false)
  const [calendar, setCalendar] = useState<{ version: number; month: string; blocks: number; days: DayInfo[] }>()
  const firstRef = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ node: HTMLElement; top: number } | null>(null)
  const loading = calendar?.version !== version || calendar.month !== month || calendar.blocks !== blocks

  useEffect(() => {
    if (!loading) return
    let active = true
    const base = parseISO(month)
    const fetchBlock = (i: number) => {
      const start = addMonths(base, -blockSize * (i + 1))
      const end = i === 0 ? endOfMonth(addMonths(base, 6)) : addDays(addMonths(start, blockSize), -1)
      return api<DayInfo[]>(`/api/cycle/calendar?start=${iso(start)}&end=${iso(end)}`)
    }
    // A saved log can change predictions in any visible block.
    const reuse = calendar?.version === version && calendar.month === month
    const request = reuse
      ? fetchBlock(blocks).then(days => [...days, ...calendar.days])
      : Promise.all(Array.from({ length: blocks + 1 }, (_, i) => fetchBlock(blocks - i))).then(parts => parts.flat())
    request.then(days => {
      if (!active) return
      const node = firstRef.current
      if (node && calendar && blocks > calendar.blocks) anchor.current = { node, top: node.getBoundingClientRect().top }
      setCalendar({ month, version, blocks, days })
      setError(false)
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [calendar, month, version, blocks, retry, loading])

  useLayoutEffect(() => {
    if (!anchor.current) return
    const { node, top } = anchor.current
    window.scrollBy(0, node.getBoundingClientRect().top - top)
    anchor.current = null
  }, [calendar])

  const load = () => {
    if (error) {
      setError(false)
      setRetry(n => n + 1)
    } else if (!loading) setBlocks(n => n + 1)
  }
  return { calendar, firstRef, loading: loading && !error, error, load }
}

export default function Calendar() {
  const { openLog, bump, user, lang } = useApp()
  const preference = `calendar-cycle-days:${user?.id}`
  const [showDays, setShowDays] = useState(() => {
    try { return localStorage.getItem(preference) === '1' } catch { return false }
  })
  const ov = useFetch<Overview>('/api/cycle/overview').data
  const [params, setParams] = useSearchParams()
  const edit = params.get('edit') === '1'
  const now = new Date()
  const { calendar, firstRef, loading, error, load } = useCalendar(iso(startOfMonth(now)))
  const earlier = (calendar?.blocks ?? 0) * blockSize
  const first = startOfMonth(addMonths(now, -6 - earlier))
  const byDate = useMemo(() => Object.fromEntries((calendar?.days ?? []).map(d => [d.date, d])), [calendar])
  const [selected, setSelected] = useState(iso(now))
  const [draft, setDraft] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const curRef = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLDivElement>(null)
  const editLimit = addDays(now, 14)

  const ready = !!calendar
  useLayoutEffect(() => {
    if (!ready || !curRef.current) return
    const month = curRef.current
    const margin = Math.max(parseFloat(getComputedStyle(month).scrollMarginTop), header.current?.offsetHeight ?? 0)
    window.scrollBy(0, month.getBoundingClientRect().top - margin)
  }, [ready])

  useEffect(() => { if (!edit) setDraft(new Set()) }, [edit])

  const months = Array.from({ length: 13 + earlier }, (_, i) => addMonths(first, i))
  const save = async () => {
    setSaving(true)
    const isPeriod = (date: string) => byDate[date]?.kind === 'period'
    try { await api('/api/period', {
      method: 'PUT',
      body: { add: [...draft].filter(d => !isPeriod(d)), remove: [...draft].filter(isPeriod) },
    }) } catch (e) { setSaving(false); alert((e as Error).message); return }
    setSaving(false)
    setParams({})
    bump()
  }
  const toggle = (d: string) => {
    const n = new Set(draft)
    n.has(d) ? n.delete(d) : n.add(d)
    setDraft(n)
  }
  const sel = byDate[selected]
  const pregnant = ov?.pregnancy && selected >= ov.pregnancy.lmp
  const date = format(parseISO(selected), 'EEEE, MMMM d, yyyy')
  const cycleDay = sel?.cycle_day ? t('Cycle day {n}', { n: sel.cycle_day }) : pregnant ? t('Pregnancy') : t('No cycle data')
  const phase = sel?.phase && (!ov?.hormonal || sel.phase === 'menstrual') && (sel.phase === 'ovulation' ? ovulationLabel(sel.ovulation_confirmed) : t(PHASE_NAME[sel.phase])) +
    (sel.predicted && sel.phase === 'menstrual' && sel.kind !== 'period' ? t(' (predicted)') : '')

  return (
    <div className="flex h-full flex-col">
      <div ref={header} className="sticky top-0 z-10 bg-canvas px-4 pb-2 pt-4 shadow-[0_6px_12px_-10px_rgba(0,0,0,0.15)]">
        <div className="mb-2 flex flex-wrap items-center gap-x-2 [overflow-wrap:anywhere]">
          <h1 className="mr-auto text-xl font-black">{edit ? t('Edit period') : t('Calendar')}</h1>
          <InfoDialog title={t('Legend')} className="min-h-11 px-2 text-sm font-bold underline underline-offset-4">
            <div className="grid gap-3 text-sm font-semibold text-ink/85">
              <Legend cls="bg-pink-700" label={t('Period')} />
              {!ov?.hormonal && (
                <>
                  <Legend cls={PHASE_BAND.follicular} label={t('Follicular phase')} />
                  <Legend cls={PHASE_BAND.fertile} label={t('Fertile window')} />
                  <Legend cls={ovulationStyle()} label={ovulationLabel()} />
                  {calendar?.days.some(d => d.ovulation_confirmed) && <Legend cls={ovulationStyle(true)} label={ovulationLabel(true)} />}
                  <Legend cls={PHASE_BAND.luteal} label={t('Luteal phase')} />
                </>
              )}
              <Legend cls="border-2 border-dashed border-pink-600 dark:border-pink-300" label={t('Predicted')} />
              <Legend cls="rotate-45 rounded-sm bg-orange-600" label={t('Intermenstrual bleeding')} />
              <Legend cls="bg-[#7C5CE0]" label={t('Logged day')} />
            </div>
          </InfoDialog>
          {!edit && (
            <button className="grid size-11 place-items-center rounded-full bg-card" aria-label={t('Edit period')}
              title={t('Edit period')} onClick={() => setParams({ edit: '1' })}><Pencil size={18} /></button>
          )}
        </div>
        {!edit && (
          <label className="mb-2 flex min-h-8 cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4 accent-pink-600" checked={showDays}
              onChange={event => {
                setShowDays(event.target.checked)
                try { localStorage.setItem(preference, event.target.checked ? '1' : '0') } catch {}
              }} />
            {t('Show cycle days')}
          </label>
        )}
        <div className="grid grid-cols-7 text-center text-xs font-bold text-muted">
          {weekdays().map((day, i) => <div key={i} aria-label={day}>{day.slice(0, lang === 'hu' ? 3 : 1).toUpperCase()}</div>)}
        </div>
      </div>

      <div className="flex-1 px-4 pb-72">
        <button className="btn-ghost mt-3 min-h-11 w-full text-sm" disabled={loading || saving} onClick={load}>
          {loading ? t('Loading…') : error ? t('Refresh list') : t('Load earlier months')}
        </button>
        {error && <p role="alert" className="mt-2 text-center text-sm">{t('Could not load the calendar. Try again.')}</p>}
        {months.map((m) => {
          const days = eachDayOfInterval({ start: startOfMonth(m), end: endOfMonth(m) })
          const offset = (getDay(days[0]) + 6) % 7
          const isCur = format(m, 'yyyy-MM') === format(now, 'yyyy-MM')
          return (
            <div key={m.toISOString()} data-month={iso(m)} ref={isCur ? curRef : m === months[0] ? firstRef : undefined} className="scroll-mt-24 pt-5">
              <div className="mb-2 px-1 text-lg font-extrabold">{format(m, 'MMMM yyyy')}</div>
              <div className="grid grid-cols-7 gap-y-1.5">
                {Array.from({ length: offset }, (_, i) => <div key={`e${i}`} />)}
                {days.map((d) => {
                  const v = iso(d), info = byDate[v], k = info?.kind
                  const today = isToday(d)
                  const phase = ov?.hormonal && info?.phase !== 'menstrual' ? null : info?.phase
                  if (edit) {
                    const on = (k === 'period') !== draft.has(v), disabled = !info || saving || isAfter(d, editLimit)
                    return (
                      <button key={v} data-date={v} aria-pressed={on} disabled={disabled} onClick={() => toggle(v)} className="flex flex-col items-center gap-0.5 disabled:opacity-30">
                        <span className={`relative text-xs ${today ? 'font-black' : 'text-muted'}`}>{format(d, 'd')}
                        {info?.spotting && <span aria-label={t('Intermenstrual bleeding')} role="img" className="absolute -bottom-0.5 right-0 h-2.5 w-2.5 rotate-45 rounded-sm bg-orange-600 ring-1 ring-white" />}</span>
                        <span className={`grid h-7 w-7 place-items-center rounded-full border-2 transition ${on ? 'border-pink-500 bg-pink-500 text-white' : 'border-pink-200'}`}>
                          {on && <Check size={16} strokeWidth={3} />}
                        </span>
                      </button>
                    )
                  }
                  return (
                    <button key={v} data-date={v} aria-pressed={selected === v} onClick={() => setSelected(v)} aria-current={today ? 'date' : undefined}
                      title={k === 'ovulation' ? ovulationLabel(info?.ovulation_confirmed) : undefined}
                      className={`relative flex flex-col items-center justify-center ${showDays ? 'h-14' : 'h-11'}`}>
                      {phase && PHASE_BAND[phase] && (
                        <>
                          <span className="sr-only">{phase === 'ovulation' ? ovulationLabel(info?.ovulation_confirmed) : t(PHASE_NAME[phase])}</span>
                          <span aria-hidden="true" data-phase={phase}
                            className={`absolute left-0 right-0 h-5 ${showDays ? 'top-2.5' : ''} ${PHASE_BAND[phase]}
                              ${byDate[iso(addDays(d, -1))]?.phase !== phase ? 'rounded-l-full' : ''}
                              ${byDate[iso(addDays(d, 1))]?.phase !== phase ? 'rounded-r-full' : ''}`} />
                        </>
                      )}
                      <span className={`relative grid h-8 w-8 place-items-center rounded-full text-[15px] font-bold transition
                        ${k === 'period' ? 'bg-pink-700 text-white' : ''}
                        ${k === 'predicted_period' ? 'border-2 border-dashed border-pink-600 text-pink-900 dark:border-pink-300 dark:text-white' : ''}
                        ${k === 'fertile' ? 'text-teal-900 dark:text-teal-200' : ''}
                        ${k === 'ovulation' ? ovulationStyle(info?.ovulation_confirmed) : ''}
                        ${selected === v ? 'ring-2 ring-ink ring-offset-2 ring-offset-canvas' : ''}
                        ${today ? 'underline decoration-2 underline-offset-4' : ''}`}>
                        {format(d, 'd')}
                        {info?.spotting && <span aria-label={t('Intermenstrual bleeding')} role="img" className="absolute -bottom-0.5 right-0 h-2.5 w-2.5 rotate-45 rounded-sm bg-orange-600 ring-1 ring-white" />}
                        {info?.has_log && <span role="img" aria-label={t('Logged day')} className="absolute -bottom-0.5 h-1.5 w-1.5 rounded-full bg-[#7C5CE0] ring-1 ring-card" />}
                      </span>
                      {showDays && <span className="mt-1 h-3 text-[11px] font-bold leading-3 tabular-nums">
                        {info?.cycle_day != null && <><span className="sr-only">{t('Cycle day')} </span>{info.cycle_day}</>}
                      </span>}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      {/* bottom panel */}
      <div className="fixed inset-x-0 bottom-[calc(var(--nav-h)+0.5rem)] z-20 mx-auto max-w-md px-3">
        {edit ? (
          <div className="card flex gap-3 p-3 shadow-xl">
            <button className="btn-ghost flex-1" onClick={() => setParams({})}>{t('Cancel')}</button>
            <button className="btn-primary flex-1" disabled={saving} onClick={save}>{t('Save')}</button>
          </div>
        ) : (
          sel && (
            <div className="card flex max-h-[45dvh] items-start gap-2 overflow-y-auto px-3 py-2 shadow-xl [overflow-wrap:anywhere]">
              <InfoDialog title={date} className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-1 text-left text-sm"
                trigger={<>
                  <span>
                    <span className="block font-bold text-ink/75">{date}</span>
                    <span className="font-extrabold">{cycleDay}</span>
                    {phase && <span> · {phase}</span>}
                  </span>
                  <ChevronUp size={18} className="shrink-0" />
                </>}>
                <p className="font-bold">{cycleDay}</p>
                {phase && <p>{phase}</p>}
                {sel.chance && CHANCE[sel.chance] && <p>{t(CHANCE[sel.chance])}</p>}
                {sel.spotting && <p>{t('Intermenstrual bleeding')}</p>}
                {sel.has_log && <p>{t('Logged day')}</p>}
              </InfoDialog>
              <button disabled={selected > iso(now)} onClick={() => openLog(selected)} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-pink-500 text-white shadow-lg shadow-pink-500/30 disabled:opacity-40" aria-label={t('Log')}>
                <Plus />
              </button>
            </div>
          )
        )}
      </div>
    </div>
  )
}

const Legend = ({ cls, label }: { cls: string; label: string }) => (
  <span className="flex items-center gap-1.5"><span className={`h-3 w-3 shrink-0 ${cls.includes('rotate-45') ? '' : 'rounded-full'} ${cls}`} />{label}</span>
)
