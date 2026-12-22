import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, SlidersHorizontal } from 'lucide-react'
import { parseISO } from 'date-fns'
import { api, ApiError, todayIso, type DayLog } from '../api'
import { format, t } from '../i18n'
import { sleepFields, sleepHours } from '../sleep'
import { useApp, useFetch } from '../state'
import { scales } from './DailyRatings'
import type { Preferences } from './TrackingPreferences'
import { Sheet } from './ui'

export const keys = ['energy', 'mood', 'sleep'] as const
export type Key = typeof keys[number]
type Config = { enabled: boolean; order: Key[] }

export default function QuickActions() {
  const { catalog, bump, user } = useApp()
  const config = useFetch<Config>('/api/quick-actions').data
  const prefs = useFetch<Preferences>('/api/tracking-preferences').data
  const [draft, setDraft] = useState<Config | null>(null)
  const [entry, setEntry] = useState<{ key: Key; day: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const [error, setError] = useState('')
  if (!catalog || !prefs || !config || !user) return null

  const category = (key: Key) => catalog.categories.find(c => c.id === key)
  const title = (key: Key) => key === 'energy' ? t('Energy') : category(key)!.title
  const available = (key: Key) => key === 'energy' || (!prefs.hiddenCategories.includes(key) &&
    category(key)?.items.some(i => key === 'sleep' || !prefs.hiddenItems.includes(key + ':' + i.id)))
  const visible = config.enabled ? config.order.filter(available) : []
  const save = async () => {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    try {
      await api('/api/quick-actions?profile=' + user.id, { method: 'PUT', body: draft })
      setDraft(null)
      bump()
    } catch { setError(t('Could not save your changes. Try again.')) }
    finally { submitting.current = false; setBusy(false) }
  }
  const move = (key: Key, step: number) => {
    if (!draft) return
    const order = [...draft.order]
    const index = order.indexOf(key)
    const shown = order.filter(available)
    const target = order.indexOf(shown[shown.indexOf(key) + step])
    order[index] = order[target]
    order[target] = key
    setDraft({ ...draft, order })
  }
  return (
    <div className="mt-1 flex gap-1" role="group" aria-label={t('Quick actions')}>
      {visible.map(key => (
        <button key={key} data-action={key} className="min-h-11 min-w-0 flex-1 rounded-xl bg-card text-xs font-bold shadow-sm [overflow-wrap:anywhere]"
          onClick={() => setEntry({ key, day: todayIso() })}>{title(key)}</button>
      ))}
      <button aria-label={t('Quick actions')} onClick={() => { setError(''); setDraft(config) }}
        className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl bg-card px-2 text-sm font-bold">
        <SlidersHorizontal size={17} />{!visible.length && t('Quick actions')}
      </button>
      {draft && <Sheet open title={t('Quick actions')} onClose={() => !busy && setDraft(null)}>
        <fieldset disabled={busy} className="space-y-2 px-4 pb-6">
          <label className="flex min-h-11 items-center gap-2 font-bold">
            <input type="checkbox" checked={draft.enabled} onChange={() => setDraft({ ...draft, enabled: !draft.enabled })} />
            {t('Show quick actions')}
          </label>
          {[...draft.order, ...keys.filter(k => !draft.order.includes(k))].filter(available).map((key, index) => {
            const checked = draft.order.includes(key)
            return (
              <div key={key} className="card flex items-center px-2">
                <label className="flex min-h-11 flex-1 items-center gap-2">
                  <input type="checkbox" checked={checked} onChange={() => setDraft({ ...draft,
                    order: checked ? draft.order.filter(k => k !== key) : [...draft.order, key] })} />
                  {title(key)}
                </label>
                {checked && <>
                  <button className="grid size-11 place-items-center disabled:opacity-30" disabled={!index}
                    aria-label={title(key) + ' · ' + t('Move up')} onClick={() => move(key, -1)}><ArrowUp size={18} /></button>
                  <button className="grid size-11 place-items-center disabled:opacity-30" disabled={index === draft.order.filter(available).length - 1}
                    aria-label={title(key) + ' · ' + t('Move down')} onClick={() => move(key, 1)}><ArrowDown size={18} /></button>
                </>}
              </div>
            )
          })}
          {error && <p role="alert">{error}</p>}
          <button className="btn-primary w-full" onClick={save}>{t('Save')}</button>
        </fieldset>
      </Sheet>}
      {entry && <Entry action={entry.key} day={entry.day} title={title(entry.key)} close={() => setEntry(null)} />}
    </div>
  )
}

// Keep the opening snapshot stable even when another view refreshes.
export function Entry({ action, day, title, close, checkIn }: { checkIn?: boolean; action: Key; day: string; title: string; close: () => void }) {
  const { catalog, user, bump } = useApp()
  const [log, setLog] = useState<DayLog>()
  const [prefs, setPrefs] = useState<Preferences>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([api<DayLog>('/api/logs/' + day), api<Preferences>('/api/tracking-preferences')])
      .then(([snapshot, preferences]) => {
        if (!active) return
        setLog(snapshot)
        setPrefs(preferences)
      })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [day])
  const [selected, setSelected] = useState<string[] | null>(null)
  const [duration, setDuration] = useState<ReturnType<typeof sleepFields> | null>(null)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const category = catalog?.categories.find(c => c.id === action)
  const favorite = (id: string) => !!prefs?.favorites.includes(action + ':' + id)
  const items = action === 'energy'
    ? scales[0].labels.map((label, i) => ({ id: String(i), label: t(label), emoji: String(i) }))
    : (category?.items ?? []).filter(i => !prefs?.hiddenItems.includes(action + ':' + i.id))
      .sort((a, b) => Number(favorite(b.id)) - Number(favorite(a.id)))
  const original = log?.tags[action] ?? []
  const previous = original.filter(id => items.some(i => i.id === id))
  const values = selected ?? previous
  const sleep = action === 'sleep'
  const hours = sleep ? log?.sleep_hours ?? null : null
  const fields = sleepFields(hours)
  const next = sleepHours(duration ?? fields, hours)
  const changed = next !== hours || previous.length !== values.length || values.some(id => !previous.includes(id))
  const summary = items.filter(i => previous.includes(i.id)).map(i => i.label)
  if (hours != null) summary.unshift(fields.hours + ':' + fields.minutes)
  const conflict = category?.conflicts?.some(([a, b]) => {
    const active = (id: string) => values.includes(id) || (original.includes(id) && !previous.includes(id))
    return active(a) && active(b) && !(original.includes(a) && original.includes(b))
  })
  const save = async () => {
    if (submitting.current || !log || !changed || stale) return
    if (Number.isNaN(next)) return setError(t('Enter whole hours and minutes (0–59), up to 24 hours in total.'))
    submitting.current = true
    setBusy(true)
    try {
      await api('/api/logs/' + day, { method: 'PATCH', body: {
        check_in: checkIn, profile: user?.id, revision: log.updated_at ?? null, action, values,
        ...(sleep && duration ? { sleep_hours: next } : {}),
      } })
      close()
      bump()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setStale(true)
        bump()
      } else setError(t('Could not save your changes. Try again.'))
    } finally { submitting.current = false; setBusy(false) }
  }
  return (
    <Sheet open title={title + ' · ' + format(parseISO(day), 'd MMM yyyy')} onClose={() => !busy && close()}>
      <fieldset disabled={busy} className="space-y-3 px-4 pb-5">
        {stale || (checkIn && (original.length > 0 || hours != null)) || prefs?.hiddenCategories.includes(action) ?
          <p role="alert">{t('This entry changed. Reopen it and check the new values.')}</p>
          : failed ? <p role="alert">{t('Could not load the calendar. Try again.')}</p>
          : log && prefs && <>
            <p className="text-sm">{t('Previously saved')} · {summary.join(', ') || t('Not logged')}</p>
            {sleep && <div className="grid grid-cols-2 gap-2">
              {(['hours', 'minutes'] as const).map(field => (
                <label key={field} className="text-sm font-bold">
                  {field === 'hours' ? t('Sleep (hours)') : t('Sleep (minutes)')}
                  <input className="input w-full" inputMode="numeric" name={field} value={(duration ?? fields)[field]}
                    onChange={e => setDuration({ ...(duration ?? fields), [field]: e.target.value })} />
                </label>
              ))}
            </div>}
            <div className="flex flex-wrap gap-1">
              {items.map(i => (
                <button key={i.id} data-value={i.id} aria-pressed={values.includes(i.id)}
                  className="min-h-11 rounded-xl bg-card px-3 text-sm font-bold aria-pressed:bg-pink-700 aria-pressed:text-white"
                  onClick={() => setSelected(values.includes(i.id) ? values.filter(id => id !== i.id)
                    : action === 'energy' ? [i.id] : [...values, i.id])}>
                  {favorite(i.id) && '★ '}{i.emoji} {i.label}
                </button>
              ))}
            </div>
            <div className="sticky bottom-0 bg-canvas py-2">
              {conflict ? <p role="alert">{t('Conflicting selections. Review the daily log.')}</p> : error && <p role="alert">{error}</p>}
              <button className="btn-primary w-full" disabled={!changed || conflict} onClick={save}>
                {summary.length ? t('Confirm changes') : t('Save')}
              </button>
            </div>
          </>}
      </fieldset>
    </Sheet>
  )
}
