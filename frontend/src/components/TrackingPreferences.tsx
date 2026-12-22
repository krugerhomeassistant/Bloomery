import { useState } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, Star } from 'lucide-react'
import { api, type Catalog, type Item } from '../api'
import { t } from '../i18n'
import { SortHandle } from './SortHandle'
import type { CustomTag } from './CustomTags'

export type Preferences = {
  categoryOrder: string[]
  hiddenCategories: string[]
  hiddenItems: string[]
  favorites: string[]
}
export const defaults: Preferences = { categoryOrder: [], hiddenCategories: [], hiddenItems: [], favorites: [] }
export type Option = Item & { color?: string; archived?: boolean }
export type Group = { id: string; title: string; color: string; items: Option[]; relatedSymptoms?: string[] }

export function groupsFor(catalog: Catalog, tags: CustomTag[]): Group[] {
  return [
    {
      id: 'flow',
      title: t('Menstrual flow'),
      color: '#FF4A7D',
      items: catalog.flow.filter((i) => i.id !== 'spotting'),
    },
    {
      id: 'spotting',
      title: t('Intermenstrual bleeding'),
      color: '#C2410C',
      items: [{ id: 'present', label: t('Present'), emoji: '🩸' }],
    },
    {
      id: 'custom',
      title: t('My tags'),
      color: '#7C3AED',
      items: tags.map((x) => ({ ...x, label: x.name, emoji: x.icon })),
    },
    ...catalog.categories.map((c) => ({
      ...c,
      items: c.items.filter((i) => !(c.id === 'discharge' && i.id === 'spotting')),
    })),
  ]
}

type Section = { id: string; title: string; group?: Group }

export function sectionsFor(groups: Group[], order: string[]): Section[] {
  const sections: Section[] = groups.map(group => ({ id: group.id, title: group.title, group }))
  const ratings = { id: 'ratings', title: t('Daily ratings') }
  const measurements = { id: 'measurements', title: t('Measurements') }
  sections.push(measurements)
  if (order.includes(ratings.id)) sections.push(ratings)
  const rank = ({ id }: Section) => order.includes(id) ? order.indexOf(id) : order.length
  sections.sort((a, b) => rank(a) - rank(b))
  // Legacy orders only list categories. Insert ratings after sorting, even if flow is hidden.
  if (!order.includes(ratings.id)) sections.splice(sections.findIndex(s => s.id === 'flow') + 1, 0, ratings)
  return sections
}

export function PreferenceEditor({
  sections,
  prefs,
  done,
}: {
  sections: Section[]
  prefs: Preferences
  done: (p: Preferences) => void
}) {
  const [draft, setDraft] = useState({ ...prefs, categoryOrder: sections.map(s => s.id) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [target, setTarget] = useState<number | null>(null)
  const move = (id: string, target: number) => {
    const order = draft.categoryOrder.filter((x) => x !== id)
    order.splice(target, 0, id)
    setDraft({ ...draft, categoryOrder: order })
  }
  const toggle = (field: keyof Preferences, key: string) => {
    const items = draft[field]
    setDraft({ ...draft, [field]: items.includes(key) ? items.filter((x) => x !== key) : [...items, key] })
  }
  const save = async (reset: boolean) => {
    if (reset && !confirm(t('Reset tracking preferences?'))) return
    setBusy(true)
    try {
      done(
        await api<Preferences>(
          '/api/tracking-preferences',
          reset ? { method: 'DELETE' } : { method: 'PUT', body: draft },
        ),
      )
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <fieldset disabled={busy} className="h-full min-w-0 space-y-2 overflow-y-auto px-4 pb-10 [overflow-wrap:anywhere]">
      <div className="sticky top-0 z-10 bg-canvas py-2">
        <div className="flex items-center justify-between">
          <button className="btn-ghost" onClick={() => done(prefs)}>
            {t('Cancel')}
          </button>
          <button className="btn-primary" onClick={() => save(false)}>
            {t('Save')}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      <p className="text-sm text-muted">
        {t('Open a category to hide options or star favourites. Search still finds hidden items.')}
      </p>
      {draft.categoryOrder.map((id, index) => {
        const { title, group } = sections.find(s => s.id === id)!
        const hidden = draft.hiddenCategories.includes(id)
        return (
          <div
            key={id}
            data-section={id}
            className={`card p-3 ${target === index ? 'ring-2 ring-pink-500' : ''}`}
          >
            <div className="flex items-center justify-end gap-1">
              <SortHandle index={index} preview={setTarget} move={to => move(id, to)} />
              {group && (
                <button
                  className="grid size-11 place-items-center"
                  aria-label={t('Show category') + ' ' + title}
                  aria-pressed={!hidden}
                  onClick={() => toggle('hiddenCategories', id)}
                >
                  {hidden ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              )}
              <button
                className="grid size-11 place-items-center disabled:opacity-30"
                aria-label={t('Move up') + ' ' + title}
                disabled={!index}
                onClick={() => move(id, index - 1)}
              >
                <ArrowUp size={18} />
              </button>
              <button
                className="grid size-11 place-items-center disabled:opacity-30"
                aria-label={t('Move down') + ' ' + title}
                disabled={index === sections.length - 1}
                onClick={() => move(id, index + 1)}
              >
                <ArrowDown size={18} />
              </button>
            </div>
            {!group ? <h3 className="font-bold">{title}</h3> : (
              <details>
                <summary className="cursor-pointer font-bold">{group.title}</summary>
                {group.items
                  .filter((i) => !i.archived)
                  .map((item) => {
                    const key = id + ':' + item.id
                    const fav = draft.favorites.includes(key)
                    const off = draft.hiddenItems.includes(key)
                    return (
                      <div key={key} className="flex items-center gap-1 py-1 text-sm">
                        <span className="grow break-words [overflow-wrap:anywhere]">
                          {item.emoji} {item.label}
                        </span>
                        <button
                          className="p-2"
                          aria-label={t('Show option') + ' ' + item.label}
                          aria-pressed={!off}
                          onClick={() => toggle('hiddenItems', key)}
                        >
                          {off ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                        <button
                          className="p-2"
                          aria-label={t('Favourite') + ' ' + item.label}
                          aria-pressed={fav}
                          onClick={() => toggle('favorites', key)}
                        >
                          <Star size={18} fill={fav ? 'currentColor' : 'none'} />
                        </button>
                      </div>
                    )
                  })}
              </details>
            )}
          </div>
        )
      })}
      <button className="btn-ghost w-full" onClick={() => save(true)}>
        {t('Reset to defaults')}
      </button>
    </fieldset>
  )
}
