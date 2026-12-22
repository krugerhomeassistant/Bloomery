import type { ReactNode } from 'react'
import { differenceInCalendarDays, parseISO } from 'date-fns'

import type { Overview } from '../api'
import { InfoDialog } from './InfoDialog'
import { t } from '../i18n'

const THEMES: Record<string, { bg: string; fg: string; accent: string }> = {
  period: { bg: 'radial-gradient(circle at 30% 25%, #FF8FAB 0%, #FF4A7D 60%, #EB2F65 100%)', fg: '#fff', accent: '#fff' },
  late: { bg: 'radial-gradient(circle at 30% 25%, #FFA3B9 0%, #FF6F96 70%)', fg: '#fff', accent: '#fff' },
  due: { bg: 'radial-gradient(circle at 30% 25%, #FFA3B9 0%, #FF6F96 70%)', fg: '#fff', accent: '#fff' },
  fertile: { bg: 'radial-gradient(circle at 30% 25%, #7FE0D6 0%, #22ADA5 70%, #148F88 100%)', fg: '#fff', accent: '#fff' },
  cycle: { bg: 'radial-gradient(circle at 30% 25%, var(--color-card) 0%, var(--color-pink-50) 55%, var(--color-pink-100) 100%)', fg: 'var(--color-ink)', accent: '#FF4A7D' },
  pregnancy: { bg: 'radial-gradient(circle at 30% 25%, #C9B6FF 0%, #9B7BF0 65%, #7C5CE0 100%)', fg: '#fff', accent: '#fff' },
  empty: { bg: 'radial-gradient(circle at 30% 25%, var(--color-card) 0%, var(--color-pink-50) 55%, var(--color-pink-100) 100%)', fg: 'var(--color-ink)', accent: '#FF4A7D' },
}

export function CycleRing({ ov, children, action, phase }: { ov: Overview | null; children?: ReactNode; action?: ReactNode; phase?: string }) {
  const st = ov?.status
  const theme = THEMES[st?.state ?? 'empty'] ?? THEMES.cycle
  const S = 320, C = S / 2, R = 150
  const cur = ov?.current_cycle
  let arcs: ReactNode = null
  let legend: ReactNode = null
  let caption = ''
  const preg = ov?.pregnancy
  if (preg) {  // progress through 280 days
    const pt = (day: number) => { const a = (day / 280) * 2 * Math.PI - Math.PI / 2; return [C + R * Math.cos(a), C + R * Math.sin(a)] }
    const d = Math.min(preg.days, 279), [x, y] = pt(d)
    arcs = (
      <>
        <path d={`M${C},${C - R} A${R},${R} 0 ${d > 140 ? 1 : 0} 1 ${x},${y}`} stroke="#9B7BF0" strokeWidth="9" fill="none" strokeLinecap="round" />
        <circle cx={x} cy={y} r="12" fill="var(--color-card)" stroke="#7C5CE0" strokeWidth="4" />
      </>
    )
    caption = t('The ring is your whole pregnancy, 40 weeks all the way around.')
    legend = <Key dot="today" color="#7C5CE0" text={t('Today · week {n}', { n: preg.week })} />
  } else if (cur) {
    const len = cur.length
    const s0 = parseISO(cur.start)
    const pos = (iso: string) => differenceInCalendarDays(parseISO(iso), s0)
    const ang = (day: number) => (day / len) * 2 * Math.PI - Math.PI / 2
    const pt = (day: number, r = R) => [C + r * Math.cos(ang(day)), C + r * Math.sin(ang(day))]
    const arc = (a: number, b: number, color: string, key: string) => {
      const [x1, y1] = pt(a + 0.15), [x2, y2] = pt(b + 0.85)
      const large = b + 0.7 - a > len / 2 ? 1 : 0
      return <path key={key} d={`M${x1},${y1} A${R},${R} 0 ${large} 1 ${x2},${y2}`} stroke={color} strokeWidth="9" fill="none" strokeLinecap="round" />
    }
    const today = cur && ov ? pos(ov.today) : 0
    const [tx, ty] = pt(Math.min(today, len - 1) + 0.5)
    const [ox, oy] = pt(pos(cur.ovulation) + 0.5)
    arcs = (
      <>
        {arc(0, pos(cur.period_end), '#FF4A7D', 'p')}
        {!ov?.hormonal && arc(pos(cur.fertile_start), pos(cur.fertile_end), '#3CC4BB', 'f')}
        {!ov?.hormonal && <circle cx={ox} cy={oy} r="7" fill="#148F88" stroke="var(--color-canvas)" strokeWidth="3" />}
        <circle cx={tx} cy={ty} r="12" fill="var(--color-card)" stroke="#FF4A7D" strokeWidth="4" />
      </>
    )
    caption = t('The ring is one whole cycle, from the first day of a period to the first day of the next.')
    legend = (
      <>
        <Key bar color="#FF4A7D" text={t('Period · days {a}–{b}', { a: 1, b: pos(cur.period_end) + 1 })} />
        {!ov?.hormonal && <Key bar color="#3CC4BB" text={t('Fertile window · days {a}–{b}', { a: pos(cur.fertile_start) + 1, b: pos(cur.fertile_end) + 1 })} />}
        {!ov?.hormonal && <Key dot="ovulation" color="#148F88" text={t('Ovulation · day {n}', { n: pos(cur.ovulation) + 1 })} />}
        <Key dot="today" color="#FF4A7D" text={t('Today · day {n}', { n: Math.min(today, len - 1) + 1 })} />
      </>
    )
  }
  const details = (
    <>
      <div className={action ? 'grid gap-3 text-sm font-semibold' : 'flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs font-semibold'}>{legend}</div>
      <p className={action ? 'mt-4 text-sm' : 'mt-1.5 text-[11px] leading-snug text-muted'}>{caption}</p>
    </>
  )
  return (
    <>
    <div className={`relative mx-auto aspect-square w-full ${action ? 'max-w-[280px] [@media(max-height:680px)]:max-w-[230px]' : 'max-w-[320px]'}`}>
      <svg viewBox={`0 0 ${S} ${S}`} className="absolute inset-0 h-full w-full overflow-visible">
        <circle cx={C} cy={C} r={R} stroke="var(--color-line)" strokeWidth="9" fill="none" />
        {arcs}
      </svg>
      <div
        className="absolute inset-[7%] flex flex-col items-center justify-center rounded-full px-2 text-center [overflow-wrap:anywhere] shadow-[0_20px_50px_-12px_rgba(255,74,125,0.35)] transition-all duration-500"
        style={{ background: theme.bg, color: theme.fg }}
      >
        <div className="max-w-44 text-sm font-bold opacity-90">{st?.label ?? ' '}</div>
        <div className={`my-0.5 text-balance leading-tight ${st?.state === 'empty' ? 'text-2xl' : 'text-4xl'} font-black`} style={{ color: st?.state === 'cycle' ? theme.accent : undefined }}>
          {st?.headline ?? '…'}
        </div>
        <div className="text-balance text-[13px] tracking-tight leading-4 font-semibold opacity-90">{st?.sub}</div>
        {children && <div className="mt-2 max-w-44">{children}</div>}
      </div>
    </div>
    {action && <div className="mx-auto mt-2 max-w-[280px]">{action}</div>}
    {legend && (action ? (
      <div className="mx-auto mt-1 flex max-w-[280px] flex-wrap items-center justify-center gap-x-3 text-sm [overflow-wrap:anywhere]">
        {!preg && st?.cycle_day && (
          <div className="mr-auto">
            <div className="font-bold">{t('Cycle day {n}', { n: st.cycle_day })}</div>
            {phase}
          </div>
        )}
        <InfoDialog title={preg ? t('Pregnancy') : t('Cycle days')} className="min-h-11 font-bold underline underline-offset-4">
          {details}
        </InfoDialog>
      </div>
    ) : (
      <div className="mx-auto mt-2 max-w-sm text-center">{details}</div>
    ))}
    </>
  )
}

function Key({ color, text, bar, dot }: { color: string; text: string; bar?: boolean; dot?: 'today' | 'ovulation' }) {
  return (
    <span className="flex items-center gap-1.5">
      {bar && <span className="h-1.5 w-4 rounded-full" style={{ background: color }} />}
      {dot === 'ovulation' && <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />}
      {dot === 'today' && <span className="h-3 w-3 rounded-full border-[3px] bg-card" style={{ borderColor: color }} />}
      {text}
    </span>
  )
}
