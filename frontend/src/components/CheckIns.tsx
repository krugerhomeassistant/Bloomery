import { useEffect, useRef, useState } from 'react'
import { api, todayIso } from '../api'
import { t } from '../i18n'
import { useApp, useFetch } from '../state'
import { Entry, keys, type Key } from './QuickActions'
import type { Preferences } from './TrackingPreferences'
import { Sheet } from './ui'

type Options = { mode: 'off' | 'paused' | 'active'; interval: 1 | 2 | 7; topics: Key[] }
type Prompt = { day: string; options: Options; topic: Key | null; more: boolean }

export default function CheckIns() {
  const { user, catalog, bump } = useApp()
  const [day, setDay] = useState(todayIso)
  const [draft, setDraft] = useState<Options>()
  const [answer, setAnswer] = useState<Key>()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const path = '?profile=' + user?.id
  const { data, error: loadError } = useFetch<Prompt>(user ? '/api/check-ins' + path : null, [day])
  const { data: prefs } = useFetch<Preferences>('/api/tracking-preferences')

  useEffect(() => {
    const refresh = () => {
      if (todayIso() !== day) {
        setAnswer(undefined)
        setError(false)
        setDay(todayIso())
      }
    }
    const timer = window.setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [day])

  if (!user || !catalog || !prefs) return null
  if (loadError) return <button className="min-h-11 text-xs" onClick={bump}>{t('Could not load the calendar. Try again.')}</button>
  if (!data || data.day !== day) return null
  const { topic, more, options } = data
  const questions = {
    energy: t('How is your energy today?'),
    mood: t('How are you feeling today?'),
    sleep: t('How did you sleep?'),
  }
  const visible = keys.filter(key => key === 'energy' || (!prefs.hiddenCategories.includes(key) &&
    (key === 'sleep' || catalog.categories.find(c => c.id === key)?.items.some(i => !prefs.hiddenItems.includes(key + ':' + i.id)))))
  const submit = async (operation: 'configure' | 'skip' | 'hide') => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError(false)
    try {
      if (operation === 'configure') {
        await api('/api/check-ins' + path, { method: 'PUT', body: draft })
        setDraft(undefined)
      } else {
        await api('/api/check-ins/' + day + '/' + topic + '/' + operation + path, { method: 'POST' })
      }
      bump()
    } catch {
      setError(true)
      bump()
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const failure = error && <p role="alert">{t('Could not save your changes. Try again.')}</p>
  return (
    <div className="mx-auto max-w-[280px] text-center text-xs [overflow-wrap:anywhere]">
      {topic && <fieldset disabled={busy} className="mt-2 rounded-xl bg-card px-2">
        <button data-question={topic} className="min-h-11 w-full text-sm font-bold text-pink-700 dark:text-pink-300"
          onClick={() => { setError(false); setAnswer(topic) }}>{questions[topic]}</button>
        <div className="flex justify-evenly gap-2 font-semibold text-ink">
          {more && <button data-skip className="min-h-11" onClick={() => submit('skip')}>{t('Change question')}</button>}
          <button data-hide className="min-h-11" onClick={() => submit('hide')}>{t('Hide for today')}</button>
        </div>
      </fieldset>}
      {!draft && failure}
      <button data-check-settings className="min-h-11 font-semibold text-ink" disabled={busy}
        onClick={() => { setError(false); setDraft(options) }}>{t('Short check-ins')}</button>
      {draft && <Sheet open title={t('Short check-ins')} onClose={() => !busy && setDraft(undefined)}>
        <fieldset disabled={busy} className="space-y-2 px-4 pb-6 text-left text-base">
          <select className="input min-h-11 w-full" aria-label={t('Short check-ins')} value={draft.mode}
            onChange={e => setDraft({ ...draft, mode: e.target.value as Options['mode'],
              topics: draft.topics.length ? draft.topics : options.topics })}>
            <option value="off">{t('Off')}</option>
            <option value="paused">{t('Paused')}</option>
            <option value="active">{t('Active')}</option>
          </select>
          {draft.mode !== 'off' && <>
            <select className="input min-h-11 w-full" aria-label={[t('Every day'), t('Every other day'), t('Once a week')].join(', ')} value={draft.interval}
              onChange={e => setDraft({ ...draft, interval: Number(e.target.value) as Options['interval'] })}>
              <option value="1">{t('Every day')}</option>
              <option value="2">{t('Every other day')}</option>
              <option value="7">{t('Once a week')}</option>
            </select>
            {visible.map(key => (
              <label key={key} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" checked={draft.topics.includes(key)}
                  onChange={e => setDraft({ ...draft, topics: e.target.checked
                    ? [...draft.topics, key] : draft.topics.filter(k => k !== key) })} />
                {key === 'energy' ? t('Energy') : catalog.categories.find(c => c.id === key)?.title}
              </label>
            ))}
          </>}
          {!draft.topics.length && <p role="alert">{t('Choose at least one topic.')}</p>}
          {failure}
          <button className="btn-primary w-full" disabled={!draft.topics.length}
            onClick={() => submit('configure')}>{t('Save')}</button>
        </fieldset>
      </Sheet>}
      {answer && <Entry checkIn action={answer} day={day} title={questions[answer]} close={() => setAnswer(undefined)} />}
    </div>
  )
}
