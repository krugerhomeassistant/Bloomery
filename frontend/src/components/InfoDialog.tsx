import { useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { t } from '../i18n'

export function InfoDialog({ title, trigger, className, children }: {
  title: string; trigger?: ReactNode; className: string; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  return (
    <>
      <button className={className} aria-haspopup="dialog" onClick={event => {
        event.currentTarget.focus({ preventScroll: true })
        ref.current?.showModal()
      }}>{trigger ?? title}</button>
      <dialog ref={ref} aria-labelledby={id}
        className="m-auto max-h-[85dvh] w-[90%] max-w-sm rounded-3xl bg-card p-5 text-ink shadow-xl backdrop:bg-black/40 [overflow-wrap:anywhere]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id={id} className="text-lg font-black">{title}</h2>
          <button className="grid size-11 shrink-0 place-items-center rounded-full bg-canvas" aria-label={t('Close')} onClick={() => ref.current?.close()}>
            <X size={20} />
          </button>
        </div>
        {children}
      </dialog>
    </>
  )
}
