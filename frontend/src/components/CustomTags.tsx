import { useState } from 'react'
import { api } from '../api'
import { t } from '../i18n'

export type CustomTag = { id: string; name: string; color: string; icon: string; archived: boolean }
const colors = ['#BE185D', '#7C3AED', '#0369A1', '#047857', '#C2410C', '#475569']
const empty = { name: '', icon: '🏷️', color: colors[1], archived: false, id: '' }

export function TagEditor({
  tags,
  onChange,
  close,
}: {
  tags: CustomTag[]
  onChange: (tags: CustomTag[]) => void
  close: () => void
}) {
  const [draft, setDraft] = useState(empty)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (item: CustomTag) => {
    setBusy(true)
    setError('')
    try {
      const { id, ...body } = item
      const tag = await api<CustomTag>(id ? '/api/custom-tags/' + id : '/api/custom-tags', {
        method: id ? 'PATCH' : 'POST',
        body,
      })
      onChange(id ? tags.map((x) => (x.id === id ? tag : x)) : [...tags, tag])
      setDraft(empty)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-bold">{t('My tags')}</h3>
        <button className="btn-ghost" onClick={close} disabled={busy}>
          {t('Done')}
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save(draft)
        }}
      >
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <label className="block text-sm font-bold">
            {t('Tag name')}
            <input
              required
              maxLength={64}
              className="input"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-bold">
              {t('Icon')}
              <input
                className="input block max-w-20"
                maxLength={16}
                required
                value={draft.icon}
                onChange={(e) => setDraft({ ...draft, icon: e.target.value })}
              />
            </label>
            {colors.map((color) => (
              <button
                type="button"
                key={color}
                aria-label={t('Colour') + ' ' + color}
                aria-pressed={draft.color === color}
                className="h-8 w-8 rounded-full font-bold text-white"
                style={{ background: color }}
                onClick={() => setDraft({ ...draft, color })}
              >
                {draft.color === color ? '✓' : ''}
              </button>
            ))}
          </div>
          <button className="btn-primary w-full" disabled={!draft.name.trim() || !draft.icon.trim()}>
            {draft.id ? t('Save') : t('Create tag')}
          </button>
          {draft.id && (
            <button type="button" className="btn-ghost" onClick={() => setDraft(empty)}>
              {t('Cancel')}
            </button>
          )}
        </fieldset>
      </form>
      {error && (
        <p role="alert" className="text-pink-600">
          {error}
        </p>
      )}
      {tags.map((tag) => (
        <div key={tag.id} className="flex flex-wrap items-center gap-2 border-t border-black/10 pt-2 text-sm">
          <span className="grow break-all">
            {tag.icon} {tag.name}
          </span>
          <button className="btn-ghost" disabled={busy} onClick={() => setDraft(tag)}>
            {t('Edit')}
          </button>
          <button className="btn-ghost" disabled={busy} onClick={() => save({ ...tag, archived: !tag.archived })}>
            {tag.archived ? t('Restore') : t('Archive')}
          </button>
        </div>
      ))}
    </section>
  )
}
