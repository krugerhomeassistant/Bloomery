import { useCallback, useEffect, useId, useState } from 'react'
import { CheckCircle2, RefreshCw, Shield, Smartphone, XCircle } from 'lucide-react'
import { api } from '../api'
import { Sheet } from './ui'
import { currentPushSubscription, disablePush, enablePush, needsHomeScreen, pushSupported } from '../webauthn'
import { N_, t } from '../i18n'

export type NotifyStatusCode = 'off' | 'not_checked' | 'nothing_due' | 'sent' | 'no_target' | 'failed'
export type NotifyCategoryStatus = {
  kind: string
  scheduled_time: string
  status: Exclude<NotifyStatusCode, 'off'>
  checked_at: string | null
  sent_at: string | null
  attempts: number
  error_code: string | null
}
export type NotifyTestStatus = {
  day: string
  at: string
  status: 'sent' | 'failed' | 'no_target'
  channels: Record<string, number>
  error_code: string | null
}
export type NotifyStatus = {
  day: string
  tz: string
  devices: number
  has_url: boolean
  summary: NotifyStatusCode
  checked_at: string | null
  categories: NotifyCategoryStatus[]
  last_test: NotifyTestStatus | null
}
type Cfg = {
  url: string
  time: string
  tz: string
  kinds: string[]
  times: Record<string, string>
  discreet: boolean
  status?: NotifyStatus
}

const KINDS: [string, string, string][] = [
  ['milestone', '🌺', N_('Milestones: period started, fertile window, period due or late')],
  ['forecast', '🔮', N_('Heads-ups: symptoms you usually get around this day')],
  ['recap', '📊', N_('Cycle recap when a new cycle starts')],
  ['tip', '💡', N_('A daily tip for your cycle phase')],
  ['pill', '💊', N_('Birth control reminders: pill, ring, patch, injection, IUD checks (set your method in Profile)')],
  ['daily_log', '📝', N_("Daily log reminder: only if today's log is still empty")],
]

const KIND_NAMES: Record<string, string> = {
  milestone: N_('Milestones'),
  forecast: N_('Heads-ups'),
  recap: N_('Cycle recap'),
  tip: N_('Daily tip'),
  pill: N_('Birth control'),
  daily_log: N_('Daily log reminder'),
}

export const SUMMARY_LABELS: Record<NotifyStatusCode, string> = {
  off: N_('Off'),
  not_checked: N_('Not checked yet'),
  nothing_due: N_('Checked · nothing due'),
  sent: N_('Accepted by provider'),
  no_target: N_('No device registered'),
  failed: N_('Temporarily failed'),
}

const ERROR_LABELS: Record<string, string> = {
  network_error: N_('Could not reach the notification service.'),
  provider_http_error: N_('The notification service rejected the request.'),
  subscription_expired: N_('Your device registration expired. Turn device notifications off and on again.'),
  delivery_error: N_('Notification delivery failed.'),
}

const STATUS_TONE: Record<NotifyStatusCode, string> = {
  off: 'bg-line/40 text-muted',
  not_checked: 'bg-line/40 text-ink',
  nothing_due: 'bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-200',
  sent: 'bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-200',
  no_target: 'bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200',
  failed: 'bg-pink-50 text-pink-800 dark:bg-pink-950/50 dark:text-pink-200',
}

function localTime(isoStamp: string | null | undefined): string {
  if (!isoStamp) return ''
  const m = isoStamp.match(/T(\d{2}:\d{2})/)
  return m ? m[1] : isoStamp
}

function payloadOf(f: Cfg, tz: string) {
  return {
    url: f.url,
    time: f.time,
    tz,
    kinds: f.kinds,
    times: f.times,
    discreet: f.discreet,
  }
}

export default function NotifySettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState<Cfg | null>(null)
  const [res, setRes] = useState<{ ok: boolean; msg: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [device, setDevice] = useState(false)
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const idPrefix = useId()
  const discreetId = `${idPrefix}-discreet`
  const discreetHelpId = `${idPrefix}-discreet-help`
  const urlId = `${idPrefix}-url`
  const timeId = `${idPrefix}-time`
  const dailyLogTimeId = `${idPrefix}-daily-log-time`
  const deviceId = `${idPrefix}-device`

  const loadConfig = useCallback(async () => {
    const data = await api<Cfg>('/api/notifications', { today: false })
    setF({
      ...data,
      times: data.times ?? {},
      discreet: !!data.discreet,
    })
  }, [])

  useEffect(() => {
    if (open) {
      setRes(null)
      loadConfig().catch((e: any) => setRes({ ok: false, msg: e.message }))
      currentPushSubscription().then((s) => setDevice(!!s)).catch(() => setDevice(false))
    }
  }, [open, loadConfig])

  const refreshStatus = async () => {
    setRefreshing(true)
    try {
      await loadConfig()
    } catch (e: any) {
      setRes({ ok: false, msg: e.message })
    } finally {
      setRefreshing(false)
    }
  }

  const toggleDevice = async () => {
    if (!f) return
    setBusy(true); setRes(null)
    try {
      if (device) {
        await disablePush()
        setDevice(false)
        await loadConfig()
      } else {
        await enablePush()
        setDevice(true)
        const saved = await api<Cfg>('/api/notifications', { method: 'PUT', body: payloadOf(f, tz), today: false })
        setF({ ...saved, times: saved.times ?? {}, discreet: !!saved.discreet })
      }
    } catch (e: any) {
      setRes({ ok: false, msg: e.message })
    } finally {
      setBusy(false)
    }
  }

  if (!f) {
    return (
      <Sheet open={open} onClose={onClose} title={t('Notifications')}>
        <p className="p-5 text-muted">{t('Loading…')}</p>
      </Sheet>
    )
  }

  const toggle = (k: string) => {
    const nextKinds = f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k]
    setF({ ...f, kinds: nextKinds })
  }

  const setKindTime = (k: string, val: string) => {
    const nextTimes = { ...f.times }
    if (!val) delete nextTimes[k]
    else nextTimes[k] = val
    setF({ ...f, times: nextTimes })
  }

  const run = async (kind: 'test' | 'save') => {
    setBusy(true)
    setRes(null)
    const body = payloadOf(f, tz)
    try {
      if (kind === 'test') {
        const r = await api<{ ok: boolean; title?: string; error?: string; status?: NotifyStatus }>('/api/notifications/test', { body })
        if (r.status) setF((cur) => (cur ? { ...cur, status: r.status } : cur))
        setRes({
          ok: r.ok,
          msg: r.ok
            ? t('Sent "{title}". Check your {where}.', { title: r.title, where: device && !f.url ? t('device') : t('phone') })
            : r.error!,
        })
      } else {
        await api('/api/notifications', { method: 'PUT', body, today: false })
        onClose()
      }
    } catch (e: any) {
      setRes({ ok: false, msg: e.message })
    } finally {
      setBusy(false)
    }
  }

  const st = f.status
  const dailyLogEnabled = f.kinds.includes('daily_log')
  const dailyLogTime = f.times.daily_log ?? f.time

  return (
    <Sheet open={open} onClose={onClose} title={t('Notifications')}>
      <div className="space-y-4 px-5 pb-8">
        {st && (
          <section className="card space-y-2.5 p-4 [overflow-wrap:anywhere]" aria-labelledby={`${idPrefix}-status-title`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 id={`${idPrefix}-status-title`} className="font-bold">{t('Notification status')}</h3>
                <p className="text-xs text-muted">{st.day} · {st.tz}</p>
              </div>
              <button
                type="button"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-pink-50 text-pink-600 disabled:opacity-50 dark:bg-pink-950/40 dark:text-pink-200"
                disabled={refreshing || busy}
                onClick={refreshStatus}
                aria-label={t('Refresh status')}
              >
                <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_TONE[st.summary]}`}>
                {t(SUMMARY_LABELS[st.summary])}
              </span>
              {st.checked_at && (
                <span className="text-xs text-muted">{t('Last checked at {time}', { time: localTime(st.checked_at) })}</span>
              )}
            </div>

            {st.summary === 'sent' && (
              <p className="text-xs text-muted">{t('Accepted by the push service. This does not guarantee delivery on your device.')}</p>
            )}
            {st.summary === 'no_target' && (
              <p className="text-xs text-muted">{t('Turn on notifications for this device or enter a notification URL first')}</p>
            )}

            {st.categories.length > 0 && (
              <ul className="divide-y divide-line border-t border-line pt-1 text-xs">
                {st.categories.map((cat) => (
                  <li key={cat.kind} className="flex flex-col gap-0.5 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{t(KIND_NAMES[cat.kind] ?? cat.kind)} · {cat.scheduled_time}</span>
                      <span className={`rounded-full px-2 py-0.5 font-bold ${STATUS_TONE[cat.status]}`}>
                        {t(SUMMARY_LABELS[cat.status])}
                        {cat.sent_at ? ` · ${localTime(cat.sent_at)}` : cat.checked_at ? ` · ${localTime(cat.checked_at)}` : ''}
                      </span>
                    </div>
                    {cat.error_code && (
                      <span className="text-pink-700 dark:text-pink-300">{t(ERROR_LABELS[cat.error_code] ?? ERROR_LABELS.delivery_error)}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {st.last_test && (
              <div className="border-t border-line pt-2 text-xs text-muted">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{t('Last test notification')}</span>
                  <span>
                    {st.last_test.status === 'sent'
                      ? t('Test accepted')
                      : st.last_test.status === 'no_target'
                        ? t('No device registered')
                        : t('Temporarily failed')}
                    {' · '}
                    {st.last_test.day} {localTime(st.last_test.at)}
                  </span>
                </div>
                {st.last_test.error_code && (
                  <p className="mt-0.5 text-pink-700 dark:text-pink-300">
                    {t(ERROR_LABELS[st.last_test.error_code] ?? ERROR_LABELS.delivery_error)}
                  </p>
                )}
                <p className="mt-0.5">{t('Test notifications do not count as scheduled reminders.')}</p>
              </div>
            )}
          </section>
        )}

        <div className="card flex items-center gap-3 p-4">
          <Smartphone className="shrink-0 text-pink-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <label htmlFor={deviceId} className="block font-bold">{t('This device')}</label>
            <div className="text-xs text-muted">{!pushSupported()
              ? (needsHomeScreen() ? t('Add Bloomery to your Home Screen (Share → Add to Home Screen), open it from there, then turn this on.') : t('Needs Bloomery to be opened over HTTPS in a browser that supports notifications.'))
              : device ? t('Notifications are sent straight to this device.') : t('Get notifications on this phone or computer, no extra app needed.')}</div>
          </div>
          <input id={deviceId} type="checkbox" className="h-5 w-5 shrink-0 accent-pink-500" disabled={busy || !pushSupported()} checked={device} onChange={toggleDevice} aria-label={t('Notifications on this device')} />
        </div>

        <div className="card space-y-2 p-4">
          <div className="flex items-start gap-3">
            <Shield className="mt-0.5 shrink-0 text-pink-500" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <label htmlFor={discreetId} className="block font-bold">{t('Discreet notifications')}</label>
              <p id={discreetHelpId} className="text-xs text-muted">
                {t('Send neutral text without cycle details or deep links to this device and external URLs.')}
              </p>
            </div>
            <input
              id={discreetId}
              type="checkbox"
              className="mt-1 h-5 w-5 shrink-0 accent-pink-500"
              checked={f.discreet}
              aria-describedby={discreetHelpId}
              onChange={(e) => setF({ ...f, discreet: e.target.checked })}
            />
          </div>
          {f.discreet && (
            <div className="rounded-xl bg-pink-50 p-2.5 text-xs dark:bg-pink-950/30">
              <div className="font-bold">Bloomery</div>
              <div className="text-muted">{t('You have a new update in Bloomery.')}</div>
            </div>
          )}
        </div>

        <label htmlFor={urlId} className="block">
          <span className="mb-1 block text-sm font-bold text-muted">{t('Or send to a URL (ntfy, Gotify, Home Assistant, Discord)')}</span>
          <input id={urlId} className="input" value={f.url} placeholder={t('https://ntfy.sh/your-secret-topic')} inputMode="url"
            onChange={(e) => setF({ ...f, url: e.target.value })} />
        </label>
        <details className="rounded-2xl bg-pink-50 p-3 text-xs text-muted">
          <summary className="cursor-pointer font-bold text-ink">{t('Which URL do I use?')}</summary>
          <ul className="mt-2 list-disc space-y-1.5 pl-4">
            <li><b>{t('ntfy')}</b> {t('(easiest): install the ntfy app, subscribe to a hard-to-guess topic, paste')} <code>{t('https://ntfy.sh/that-topic')}</code> {t('(or your own ntfy server).')}</li>
            <li><b>{t('Gotify:')}</b> <code>{t('https://gotify.your.lan/message?token=APP_TOKEN')}</code></li>
            <li><b>{t('Home Assistant:')}</b> <code>{t('http://ha.local:8123/api/webhook/your-id')}</code>{t('. Fields')} <code>{t('title')}</code> {t('and')} <code>{t('message')}</code> {t('arrive in')} <code>{t('trigger.json')}</code>.</li>
            <li><b>{t('Discord:')}</b> {t('a channel webhook URL.')}</li>
          </ul>
          <p className="mt-2">{t('Notifications only contain short cycle messages, never your logs. With public ntfy.sh, pick a topic nobody could guess.')}</p>
        </details>

        <div className="flex items-center justify-between gap-3">
          <label htmlFor={timeId} className="font-semibold">{t('Send at')}</label>
          <input id={timeId} type="time" className="input w-36 py-2" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
        </div>
        <p className="-mt-2 text-xs text-muted">{t('Your time zone:')} {tz}</p>

        <div className="card divide-y divide-line">
          {KINDS.map(([k, emoji, label]) => {
            const cbId = `${idPrefix}-kind-${k}`
            return (
              <div key={k} className="px-4 py-3 text-sm">
                <label htmlFor={cbId} className="flex cursor-pointer items-center gap-3">
                  <span className="text-lg" aria-hidden="true">{emoji}</span>
                  <span className="min-w-0 flex-1">{t(label)}</span>
                  <input id={cbId} type="checkbox" className="h-5 w-5 shrink-0 accent-pink-500" checked={f.kinds.includes(k)} onChange={() => toggle(k)} />
                </label>
                {k === 'daily_log' && dailyLogEnabled && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pl-8">
                    <label htmlFor={dailyLogTimeId} className="text-xs font-semibold text-muted">{t('Reminder time')}</label>
                    <div className="flex items-center gap-2">
                      <input
                        id={dailyLogTimeId}
                        type="time"
                        className="input w-32 py-1.5 text-sm"
                        value={dailyLogTime}
                        onChange={(e) => setKindTime('daily_log', e.target.value)}
                      />
                      {f.times.daily_log && (
                        <button
                          type="button"
                          className="text-xs font-bold text-pink-600 underline-offset-2 hover:underline dark:text-pink-300"
                          onClick={() => setKindTime('daily_log', '')}
                        >
                          {t('Reset')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <p className="text-xs text-muted">{t('Same-time reminders are combined into one message. Later ones are sent separately.')}</p>

        {res && (
          <div role={res.ok ? 'status' : 'alert'} className={`flex gap-2 rounded-2xl p-3 text-sm ${res.ok ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-200' : 'bg-pink-50 text-pink-800 dark:bg-pink-950/50 dark:text-pink-200'}`}>
            {res.ok ? <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" /> : <XCircle size={18} className="shrink-0" aria-hidden="true" />}
            <span className="break-words">{res.msg}</span>
          </div>
        )}
        <div className="flex gap-3">
          <button type="button" className="btn-ghost flex-1" disabled={busy || !(f.url || device)} onClick={() => run('test')}>{t('Send test')}</button>
          <button type="button" className="btn-primary flex-1" disabled={busy} onClick={() => run('save')}>{t('Save')}</button>
        </div>
      </div>
    </Sheet>
  )
}
