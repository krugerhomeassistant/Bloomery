import { useState } from 'react'
import { api } from '../api'
import { t } from '../i18n'
import { useApp } from '../state'

export type PartnerLink = { token: string | null; symptom_items?: string[] }

type Props = { token: string; saved: string[]; onSave: (items: string[]) => void }

export default function PartnerSymptoms({ token, saved, onSave }: Props) {
  const { catalog } = useApp()
  const [draft, setDraft] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const selected = draft ?? saved
  const groups = catalog?.categories.filter(c => c.id === 'symptoms' || c.id === 'digestion')
  const changed = selected.length !== saved.length || selected.some(k => !saved.includes(k))

  function toggle(keys: string[], checked: boolean) {
    setDraft(checked ? [...new Set([...selected, ...keys])] : selected.filter(k => !keys.includes(k)))
  }

  async function save(items: string[]) {
    setBusy(true)
    setError(false)
    try {
      const tz = items.length ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : 'UTC'
      const result = await api<{ items: string[] }>('/api/tokens/share/symptoms', {
        method: 'PUT', body: { token, items, tz }, today: false,
      })
      onSave(result.items)
      setDraft(null)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 border-t border-line pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold">{t('Share symptoms')}</span>
        <span role="status" className="text-xs font-semibold text-muted">
          {saved.length ? t('{n} selected', { n: saved.length }) : t('Off')}
        </span>
      </div>
      <p className="text-xs text-muted">{t('Anyone with this link can see the selected symptoms logged today. Your selection applies each day until you turn it off or create a new link.')}</p>
      {!!saved.length && (
        <button className="btn-ghost px-3 py-2 text-xs" disabled={busy} onClick={() => save([])}>
          {t('Stop sharing symptoms')}
        </button>
      )}
      <details>
        <summary className="cursor-pointer py-2 font-semibold text-pink-600">{t('Choose symptoms')}</summary>
        {groups?.map(group => {
          const keys = group.items.map(item => group.id + ':' + item.id)
          const all = keys.every(k => selected.includes(k))
          return (
            <fieldset key={group.id} disabled={busy} className="mb-3">
              <legend className="w-full font-bold">{group.title}</legend>
              <button className="py-2 text-xs font-bold text-pink-600" onClick={() => toggle(keys, !all)}>
                {all ? t('Clear category') : t('Select category')}
              </button>
              <div className="flex flex-wrap gap-1.5">
                {group.items.map((item, i) => (
                  <label key={item.id} className="flex cursor-pointer items-center gap-1.5 rounded-2xl border border-line px-2.5 py-2 text-xs has-checked:bg-pink-100">
                    <input type="checkbox" className="accent-pink-600" checked={selected.includes(keys[i])}
                      onChange={e => toggle([keys[i]], e.target.checked)} />
                    {item.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )
        })}
        <div className="flex gap-2">
          <button className="btn-primary px-4 py-2 text-sm" disabled={busy || !changed} onClick={() => save(selected)}>
            {selected.length ? t('Save selection') : t('Turn off')}
          </button>
          {changed && <button className="btn-ghost px-4 py-2 text-sm" disabled={busy} onClick={() => setDraft(null)}>{t('Cancel')}</button>}
        </div>
      </details>
      {error && <p role="alert" className="text-pink-600">{t('Could not save. Reload this page to check your sharing settings.')}</p>}
    </div>
  )
}
