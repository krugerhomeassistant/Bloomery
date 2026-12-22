import { useEffect, useRef } from 'react'
import { GripVertical } from 'lucide-react'

// Only the grip captures touch. The rest of the card stays scrollable and
// the two labelled arrow buttons provide the same moves without dragging.
export function SortHandle({ index, preview, move }: {
  index: number
  preview: (target: number | null) => void
  move: (target: number) => void
}) {
  const drag = useRef<{
    pointer: number
    update: (y: number) => void
    finish: (y?: number) => void
  } | null>(null)
  useEffect(() => () => {
    drag.current?.finish()
  }, [])

  const finish = (pointer: number, dropY?: number) => {
    const active = drag.current
    if (!active || active.pointer !== pointer) return
    drag.current = null
    preview(null)
    active.finish(dropY)
  }

  return (
    <span
      aria-hidden="true"
      className="mr-auto grid size-11 cursor-grab touch-none select-none place-items-center rounded-xl bg-canvas text-muted active:cursor-grabbing"
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || drag.current) return
        const grip = event.currentTarget
        const list = grip.closest('fieldset')
        if (!list || list.disabled) return
        grip.setPointerCapture(event.pointerId)
        const rows = Array.from(list.querySelectorAll('[data-section]'))
        const bounds = () => ({
          top: list.firstElementChild!.getBoundingClientRect().bottom,
          bottom: list.getBoundingClientRect().bottom,
        })
        const locate = (clientY: number) => {
          const { top, bottom } = bounds()
          const y = Math.max(top, Math.min(bottom, clientY))
          const hit = rows.findIndex(row => row.getBoundingClientRect().bottom >= y)
          return hit < 0 ? rows.length - 1 : hit
        }
        const start = event.clientY
        let y = start
        let frame: number | undefined
        let target = index
        const track = () => {
          const { top, bottom } = bounds()
          if (y < top + 32) list.scrollTop -= 8
          else if (y > bottom - 32) list.scrollTop += 8
          const next = locate(y)
          if (next !== target) preview(next)
          target = next
          frame = requestAnimationFrame(track)
        }
        drag.current = {
          pointer: event.pointerId,
          update(clientY) {
            y = clientY
            // A tap near the scroll boundary must not start scrolling or reorder anything.
            if (frame === undefined && Math.abs(y - start) >= 5) {
              preview(index)
              track()
            }
          },
          finish(dropY) {
            if (frame === undefined) return
            cancelAnimationFrame(frame)
            if (dropY === undefined) return
            const to = locate(dropY)
            if (to !== index) move(to)
          },
        }
      }}
      onPointerMove={event => {
        if (drag.current?.pointer === event.pointerId) drag.current.update(event.clientY)
      }}
      onPointerUp={event => finish(event.pointerId, event.clientY)}
      onLostPointerCapture={event => finish(event.pointerId)}
      onPointerCancel={event => finish(event.pointerId)}
    >
      <GripVertical size={22} />
    </span>
  )
}
