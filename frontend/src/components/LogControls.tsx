import { useEffect, useRef, useState, type ReactNode } from 'react'
import { addDays, isAfter, isToday, startOfWeek } from 'date-fns'
import { ChevronLeft, ChevronRight, CircleHelp } from 'lucide-react'
import { iso, type DayInfo } from '../api'
import { useFetch } from '../state'
import { format, t } from '../i18n'

export function WeekStrip({ date, go }: { date: Date; go: (day: string) => void }) {
  const start = startOfWeek(date, { weekStartsOn: 1 })
  const now = new Date()
  const { data } = useFetch<DayInfo[]>(`/api/cycle/calendar?start=${iso(start)}&end=${iso(addDays(start, 6))}`)
  return (
    <div className="flex items-center px-1 pb-2">
      <button className="p-1" aria-label={t('Previous week')} onClick={() => go(iso(addDays(date, -7)))}>
        <ChevronLeft size={18} />
      </button>
      {Array.from({ length: 7 }, (_, i) => {
        const day = addDays(start, i),
          key = iso(day)
        const current = key === iso(date)
        const info = data?.find((d) => d.date === key)
        return (
          <button
            key={key}
            aria-pressed={current}
            disabled={isAfter(day, now)}
            aria-label={
              format(day, 'EEEE, MMMM d, yyyy') + (info?.spotting ? ' · ' + t('Intermenstrual bleeding') : '')
            }
            className={`relative flex min-w-0 flex-1 flex-col items-center rounded-2xl py-1 text-[11px] font-bold disabled:opacity-30 ${current ? 'bg-ink text-canvas' : isToday(day) ? 'text-pink-500' : 'text-muted'}`}
            onClick={() => go(key)}
          >
            {format(day, 'EEEEE')}
            <span className="text-sm">{format(day, 'd')}</span>
            {info?.spotting && <span className="absolute bottom-0 h-2 w-2 rotate-45 rounded-sm bg-orange-600" />}
          </button>
        )
      })}
      <button
        className="p-1 disabled:opacity-30"
        aria-label={t('Next week')}
        disabled={isAfter(addDays(start, 7), now)}
        onClick={() => go(iso(isAfter(addDays(date, 7), now) ? now : addDays(date, 7)))}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  )
}

export function LogChip({
  active,
  emoji,
  label,
  color,
  onClick,
}: {
  active: boolean
  emoji: ReactNode
  label: string
  color: string
  onClick: () => void
}) {
  return (
    <button
      aria-pressed={active}
      onClick={onClick}
      className="flex min-h-10 max-w-full items-center gap-2 rounded-2xl border px-3 py-2 text-left text-sm font-bold transition active:scale-95"
      style={{
        borderColor: active ? color : 'transparent',
        backgroundColor: `color-mix(in srgb, ${color} ${active ? 22 : 8}%, var(--color-card))`,
      }}
    >
      <span aria-hidden className="max-w-12 break-all">
        {emoji}
      </span>
      <span className="[overflow-wrap:anywhere]">{label}</span>
      {active && <span aria-hidden>✓</span>}
    </button>
  )
}

export function Section({
  title,
  color,
  children,
  category,
}: {
  title: string
  color: string
  children: ReactNode
  category?: string
}) {
  const hints: Record<string, string> = {
    flow: t('Choose a period flow. For bleeding between periods use the separate section.'),
    spotting: t('This does not start a period. Strength and colour are optional.'),
    custom: t('Add personal tags here. Archived tags remain in your history.'),
    symptoms: t('Select all symptoms that apply today.'),
    mood: t('Choose as many feelings as you experienced.'),
    sex: t('Record activity and desire for this day.'),
    discharge: t('Choose the descriptions that fit your observations.'),
    digestion: t('Record digestive symptoms and bowel changes.'),
    activity: t('Select the types of activity you did.'),
    pill: t('Record what happened with your pill today.'),
    other: t('Add context such as travel or stress.'),
    ovulation_test: t('Record the result of your ovulation test.'),
    pregnancy_test: t('Record the result of your pregnancy test.'),
  }
  const help = category && hints[category]
  const [expanded, setExpanded] = useState(false)
  return (
    <section className="card p-3.5">
      <div className="mb-2 flex items-center gap-2">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
        <h3 className="grow font-extrabold">{title}</h3>
        {help && (
          <button
            type="button"
            className="p-1 text-muted"
            aria-expanded={expanded}
            aria-label={t('About') + ' ' + title}
            onClick={() => setExpanded(!expanded)}
          >
            <CircleHelp size={18} />
          </button>
        )}
      </div>
      {expanded && <p className="mb-3 text-sm text-muted">{help}</p>}
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </section>
  )
}

export function SavePrompt({ cancel, discard, save }: { cancel: () => void; discard: () => void; save: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="save-question"
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto w-72 space-y-3 rounded-3xl bg-card p-5 text-ink backdrop:bg-black/40"
    >
      <h3 className="font-bold" id="save-question">
        {t('Save changes before leaving?')}
      </h3>
      <button className="btn-primary w-full" onClick={save}>
        {t('Save')}
      </button>
      <button className="btn-ghost w-full" onClick={discard}>
        {t('Discard')}
      </button>
      <button className="btn-ghost w-full" onClick={cancel}>
        {t('Cancel')}
      </button>
    </dialog>
  )
}
