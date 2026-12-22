import { sleepFields, sleepHours } from '../sleep'
import { DailyRatings } from '../components/DailyRatings'
import { useEffect, useRef, useState } from 'react'
import { isToday, parseISO } from 'date-fns'
import { format, t } from '../i18n'
import { SlidersHorizontal, Droplet, Search } from 'lucide-react'
import { api, type DayLog } from '../api'
import { useApp } from '../state'
import {
  defaults,
  groupsFor,
  sectionsFor,
  PreferenceEditor,
  type Preferences,
  type Group,
  type Option,
} from '../components/TrackingPreferences'
import { TagEditor, type CustomTag } from '../components/CustomTags'
import { LogChip as Chip, WeekStrip, SavePrompt, Section } from '../components/LogControls'
import { Sheet } from '../components/ui'

const cToF = (c: number) => +((c * 9) / 5 + 32).toFixed(2)
const fToC = (f: number) => +(((f - 32) * 5) / 9).toFixed(2)
const LB = 2.20462

export default function LogDay() {
  const { logDay, openLog, catalog, user, bump, notify } = useApp()
  const [log, setLog] = useState<DayLog | null>(null)
  const initial = useRef('')
  const savedBleeding = useRef({ period: false, spotting: false })
  const [pending, setPending] = useState<string | null | undefined>()
  const [prefs, setPrefs] = useState(defaults)
  const [config, setConfig] = useState(false)
  const [tags, setTags] = useState<CustomTag[]>([])
  const [editing, setEditing] = useState(false)
  const [q, setQ] = useState('')
  const [nums, setNums] = useState({ temperature: '', weight: '', water: '', ...sleepFields() })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const F = user?.temp_unit === 'F',
    LBS = user?.weight_unit === 'lb'

  useEffect(() => {
    let active = true
    setPending(undefined)
    setConfig(false)
    setEditing(false)
    setTags([])
    setQ('')
    setConfirmed(false)
    setLog(null)
    setErr('')
    if (!logDay) {
      initial.current = ''
      setPrefs(defaults)
      setNums({ temperature: '', weight: '', water: '', ...sleepFields() })
      return
    }
    Promise.all([
      api<DayLog>(`/api/logs/${logDay}`, { today: false }),
      api<CustomTag[]>('/api/custom-tags'),
      api<Preferences>('/api/tracking-preferences'),
    ])
      .then(([l, custom, preferences]) => {
        if (!active) return
        setPrefs(preferences)
        setTags(custom)
        setLog({ ...l, tags: l.tags ?? {} })
        const values = {
          temperature: l.temperature ? String(F ? cToF(l.temperature) : l.temperature) : '',
          weight: l.weight ? String(LBS ? +(l.weight * LB).toFixed(1) : l.weight) : '',
          water: l.water_ml != null ? String(l.water_ml) : '',
          ...sleepFields(l.sleep_hours),
        }
        setNums(values)
        savedBleeding.current = {
          period: !!l.flow && l.flow !== 'spotting',
          spotting: l.flow === 'spotting' || !!l.tags.discharge?.includes('spotting'),
        }
        initial.current = JSON.stringify([l, values])
      })
      .catch((e) => {
        if (active) setErr(e.message)
      })
    return () => {
      active = false
    }
  }, [logDay, F, LBS, user?.id])

  const spotting = log?.flow === 'spotting' || !!log?.tags.discharge?.includes('spotting')
  const [confirmed, setConfirmed] = useState(false)
  const bleeding = (value: string) => {
    if (!log) return
    const period = !!log.flow && log.flow !== 'spotting'
    const switchType = value === 'spotting' ? period && !spotting : spotting && value !== log.flow
    const changesSaved =
      !confirmed &&
      (value === 'spotting'
        ? savedBleeding.current.period && !spotting
        : savedBleeding.current.spotting && value !== log.flow)
    if ((switchType || changesSaved) && !confirm(t('Replace the current bleeding type?'))) return
    if (switchType || changesSaved) setConfirmed(true)
    const tags: DayLog['tags'] = { ...log.tags, discharge: (log.tags.discharge ?? []).filter((v) => v !== 'spotting') }
    const flow =
      value === 'spotting' && spotting
        ? period
          ? log.flow
          : null
        : value === log.flow
          ? spotting
            ? 'spotting'
            : null
          : value
    if (flow !== 'spotting') delete tags.spotting
    setLog({ ...log, flow, tags })
  }
  const toggle = (cat: string, id: string) => {
    if (!log) return
    const tags = { ...log.tags }
    const cur = new Set(tags[cat] ?? [])
    // Legacy spotting must survive an unrelated discharge selection.
    const legacy = cat === 'discharge' && cur.delete('spotting')
    // exclusive "none" style options
    const exclusive = ['none', 'fine']
    if (cat === 'spotting') {
      const colors = ['red', 'brown']
      for (const v of cur) if (v !== id && colors.includes(id) === colors.includes(v)) cur.delete(v)
    }
    if (cur.has(id)) cur.delete(id)
    else {
      if (exclusive.includes(id)) cur.clear()
      else exclusive.forEach((x) => cur.delete(x))
      const pairs = catalog?.categories.find((c) => c.id === cat)?.conflicts ?? []
      for (const [a, b] of pairs) {
        if (id === a) cur.delete(b)
        if (id === b) cur.delete(a)
      }
      // Resolve conflicts across display groups without changing legacy symptom IDs.
      for (const group of catalog?.categories ?? []) {
        const { normal, relatedSymptoms } = group
        if (!normal || !relatedSymptoms) continue
        if (cat === group.id && id === normal && tags.symptoms) {
          tags.symptoms = tags.symptoms.filter(value => !relatedSymptoms.includes(value))
        }
        if (cat === 'symptoms' && relatedSymptoms.includes(id) && tags[group.id]) {
          tags[group.id] = tags[group.id].filter(value => value !== normal)
        }
      }
      cur.add(id)
    }
    if (legacy) cur.add('spotting')
    setLog({ ...log, tags: { ...tags, [cat]: [...cur] } })
  }

  const groups = catalog ? groupsFor(catalog, tags) : []
  const sections = sectionsFor(groups, prefs.categoryOrder)
  const query = q.trim().toLowerCase()
  const selected = (cat: string, id: string) =>
    cat === 'flow' ? log?.flow === id : cat === 'spotting' ? spotting : !!log?.tags[cat]?.includes(id)
  const chip = (group: Group, item: Option, fav = false) => {
    const active = selected(group.id, item.id)
    const label = fav && ['spotting', 'flow'].includes(group.id) ? group.title + ' · ' + item.label : item.label
    return (
      <Chip
        key={group.id + ':' + item.id}
        active={active}
        emoji={group.id === 'flow' ? <Drops n={item.id} on={active} /> : item.emoji}
        label={label}
        color={item.color ?? group.color}
        onClick={() =>
          group.id === 'flow'
            ? bleeding(item.id)
            : group.id === 'spotting'
              ? bleeding('spotting')
              : toggle(group.id, item.id)
        }
      />
    )
  }
  const symptoms = groups.find(g => g.id === 'symptoms')
  const regrouped = new Set(groups.flatMap(g => g.relatedSymptoms ?? []))
  const symptomLabel = (item: Option) => item.id === 'insomnia' ? t('Trouble falling asleep') : item.label
  const favorites = prefs.favorites.flatMap((key) => {
    const [cat, id] = key.split(':')
    const group = groups.find((g) => g.id === cat)
    const item = group?.items.find((i) => i.id === id)
    return group && item && !item.archived ? [chip(group, item, true)] : []
  })

  const apply = async (target: string | null = null) => {
    if (!log || !logDay || saving || log.day !== logDay) return
    const sleep = sleepHours(nums, log.sleep_hours)
    if (Number.isNaN(sleep)) {
      setQ('')
      setErr(t('Enter whole hours and minutes (0–59), up to 24 hours in total.'))
      return
    }
    setSaving(true)
    setErr('')
    const n = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))
    const temp = n(nums.temperature),
      w = n(nums.weight)
    try {
      const r = await api<{ note?: string | null }>(`/api/logs/${logDay}?confirm_change=${confirmed}&revision=${encodeURIComponent(log.updated_at ?? "empty")}`, {
        method: 'PUT',
        today: false,
        body: {
          flow: log.flow,
          tags: log.tags,
          notes: log.notes ?? '',
          temperature: temp == null ? null : F ? fToC(temp) : temp,
          weight: w == null ? null : LBS ? +(w / LB).toFixed(2) : w,
          water_ml: n(nums.water),
          sleep_hours: sleep,
        },
      })
      bump()
      openLog(target)
      if (r.note) notify(r.note)
    } catch (e: any) {
      setErr(e.status === 409 && e.message === "Entry changed" ? t("This entry changed. Reopen it and check the new values.") : e.message)
    } finally {
      setSaving(false)
    }
  }

  const d = logDay ? parseISO(logDay) : new Date()
  const dirty = log && initial.current !== JSON.stringify([log, nums])
  const go = (next: string | null) => {
    if (saving || next === logDay) return
    if (dirty) setPending(next)
    else openLog(next)
  }
  useEffect(() => {
    if (!dirty || !logDay) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, logDay])
  const title = (
    <div className="flex items-center gap-2">
      <button
        className="rounded-full p-2"
        onClick={() => setConfig(true)}
        disabled={!log}
        aria-label={t('Customise tracking')}
      >
        <SlidersHorizontal size={20} />
      </button>
      <span className="text-base">
        {isToday(d) ? t('Today') + ' · ' : ''}
        {format(d, 'MMM d, yyyy')}
      </span>
    </div>
  )
  return (
    <Sheet
      open={!!logDay}
      onClose={() => (pending !== undefined ? setPending(undefined) : config ? setConfig(false) : go(null))}
      title={config ? t('Customise tracking') : title}
      full
    >
      {config ? (
        <PreferenceEditor
          sections={sections}
          prefs={prefs}
          done={(p) => {
            setPrefs(p)
            bump()
            setConfig(false)
          }}
        />
      ) : !log || log.day !== logDay || !catalog ? (
        <div className="p-10 text-center text-muted">{err || t('Loading…')}</div>
      ) : (
        <fieldset disabled={saving} className="flex h-full min-w-0 flex-col">
          <WeekStrip date={d} go={go} />
          <div className="px-3 pb-1">
            <label className="flex items-center gap-2 rounded-2xl bg-card px-4 py-3 shadow-sm">
              <Search size={18} className="text-muted" />
              <input
                type="search"
                aria-label={t('Search tracking options')}
                className="min-w-0 flex-1 bg-transparent outline-none"
                placeholder={t('Search tracking options')}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2" key={query ? 'search' : 'all'}>
            {!query && favorites.length > 0 && (
              <Section title={t('Favourites')} color="#D97706">
                {favorites}
              </Section>
            )}
            {sections.map(({ id, group }) => {
              if (id === 'ratings') return <DailyRatings key="ratings" log={log} update={setLog} query={query} />
              if (!group) return query ? null : (
                <div key="measurements" className="card space-y-3 p-4">
                  <h3 className="font-extrabold">{t('Measurements')}</h3>
                  <Num
                    label={t('Basal temperature ({u})', { u: F ? '°F' : '°C' })}
                    value={nums.temperature}
                    step="0.01"
                    placeholder={F ? '97.7' : '36.5'}
                    onChange={(v) => setNums({ ...nums, temperature: v })}
                  />
                  <Num
                    label={t('Weight ({u})', { u: LBS ? 'lb' : 'kg' })}
                    value={nums.weight}
                    step="0.1"
                    onChange={(v) => setNums({ ...nums, weight: v })}
                  />
                  <Num
                    label={t('Water (ml)')}
                    value={nums.water}
                    step="50"
                    onChange={(v) => setNums({ ...nums, water: v })}
                  />
                  <div>
                    <div className="mb-1 text-sm font-bold text-muted">{t('Notes')}</div>
                    <textarea
                      className="input min-h-24"
                      value={log.notes ?? ''}
                      placeholder={t('Anything else worth remembering?')}
                      onChange={(e) => setLog({ ...log, notes: e.target.value })}
                    />
                  </div>
                </div>
              )
              const cat = group.id
              const hidden = prefs.hiddenCategories.includes(cat)
              const items = group.items.filter((i) => {
                if (cat === 'symptoms' && regrouped.has(i.id)) return false
                const active = selected(cat, i.id)
                if (i.archived && !active) return false
                if (query)
                  return (
                    group.title.toLowerCase().includes(query) ||
                    i.label.toLowerCase().includes(query) ||
                    (cat === 'spotting' && 'spotting'.includes(query))
                  )
                return active || (!hidden && !prefs.hiddenItems.includes(cat + ':' + i.id))
              })
              if (cat === 'custom' && editing)
                return <TagEditor key={cat} tags={tags} onChange={setTags} close={() => setEditing(false)} />
              const showDuration = cat === 'sleep' && (query
                ? [group.title, t('Sleep (hours)'), t('Sleep (minutes)')].some(label => label.toLowerCase().includes(query))
                : !hidden || !!nums.hours || !!nums.minutes)
              const related = symptoms?.items.filter(i => group.relatedSymptoms?.includes(i.id) && (query
                ? [group.title, i.label, symptomLabel(i)].some(label => label.toLowerCase().includes(query))
                : selected('symptoms', i.id) || (!hidden && !prefs.hiddenCategories.includes('symptoms') &&
                    !prefs.hiddenItems.includes('symptoms:' + i.id)))) ?? []
              if (!showDuration && !related.length && !items.length && !(cat === 'custom' && !hidden && !query)) return null
              return (
                <Section category={cat} key={cat} title={group.title} color={group.color}>
                  {cat === 'custom' && (
                    <button className="btn-ghost" onClick={() => setEditing(true)}>
                      {t('Manage tags')}
                    </button>
                  )}
                  {showDuration && (
                    <div className="mb-2 grid w-full grid-cols-2 gap-3">
                      {(['hours', 'minutes'] as const).map(field => (
                        <label key={field} className="min-w-0 text-sm font-bold text-muted">
                          {field === 'hours' ? t('Sleep (hours)') : t('Sleep (minutes)')}
                          <input className="input mt-1 w-full" inputMode="numeric" name={'sleep-' + field}
                            placeholder={field === 'hours' ? '0' : '00'} value={nums[field]}
                            onChange={e => setNums({ ...nums, [field]: e.target.value })} />
                        </label>
                      ))}
                    </div>
                  )}
                  {items.map((i) => chip(group, i))}
                  {symptoms && related.map(i => chip(symptoms, { ...i, label: symptomLabel(i), color: group.color }))}
                  {cat === 'spotting' &&
                    spotting &&
                    [
                      ...catalog.flow.filter((f) => ['light', 'medium', 'heavy'].includes(f.id)),
                      { id: 'red', label: t('Red'), emoji: '🔴' },
                      { id: 'brown', label: t('Brown'), emoji: '🟤' },
                    ].map((i) => (
                      <Chip
                        key={i.id}
                        active={!!log.tags.spotting?.includes(i.id)}
                        label={i.label}
                        emoji={i.emoji}
                        color={group.color}
                        onClick={() => toggle('spotting', i.id)}
                      />
                    ))}
                </Section>
              )
            })}

            {query && <p className="hidden py-6 text-center text-muted only:block">{t('No matching options')}</p>}
          </div>
          <div className="shrink-0 border-t border-line bg-canvas px-4 pb-safe pt-2">
            {err && (
              <p role="alert" className="text-center text-sm font-bold text-pink-600">
                {err}
              </p>
            )}
            <button className="btn-primary mb-2 w-full" onClick={() => apply()} disabled={saving}>
              {t('Apply')}
            </button>
          </div>
          {pending !== undefined && (
            <SavePrompt
              cancel={() => setPending(undefined)}
              discard={() => {
                setPending(undefined)
                openLog(pending)
              }}
              save={() => {
                setPending(undefined)
                void apply(pending)
              }}
            />
          )}
        </fieldset>
      )}
    </Sheet>
  )
}

function Num({
  label,
  value,
  onChange,
  step,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  step: string
  placeholder?: string
}) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="text-sm font-bold text-muted">{label}</span>
      <input
        className="input w-32 py-2 text-right"
        type="number"
        inputMode="decimal"
        step={step}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

const DROPS: Record<string, number> = { spotting: 0, light: 1, medium: 2, heavy: 3, very_heavy: 4 }
function Drops({ n, on }: { n: string; on: boolean }) {
  const c = on ? '#BE185D' : '#FF4A7D'
  if (!DROPS[n]) return <span className="block h-2.5 w-2.5 rounded-full" style={{ background: c }} />
  return (
    <span className="flex -space-x-1">
      {Array.from({ length: DROPS[n] }, (_, i) => (
        <Droplet key={i} size={DROPS[n] > 2 ? 15 : 18} fill={c} color={c} />
      ))}
    </span>
  )
}
