import { Bot } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'

import { ASSISTANT_NAME } from './assistant-identity'
import { cn } from '@/lib/utils'

import { BUTTON_SIZE, clampPosition, DRAG_THRESHOLD, EDGE, positionFromDrop, readPosition, type ButtonPosition } from './button-position'

/**
 * The floating Hermes button: a gradient circle that can be dragged anywhere,
 * settles on the nearer side of the screen, stays inside the viewport and
 * the phone's safe area, and remembers where the teacher left it.
 */

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight })

export function FloatingButton({ storageKey, open, working, hidden, onToggle, onPosition }: { storageKey: string; open: boolean; working: boolean; hidden: boolean; onToggle: () => void; onPosition?: (p: ButtonPosition) => void }) {
  const [position, setPosition] = useState<ButtonPosition>(() => readPosition(storageKey, viewport()))
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null)
  const gesture = useRef<{ pointerId: number; startX: number; startY: number; offsetX: number; offsetY: number; moved: boolean } | null>(null)

  const commit = useCallback(
    (next: ButtonPosition) => {
      setPosition(next)
      onPosition?.(next)
      try {
        localStorage.setItem(storageKey, JSON.stringify(next))
      } catch {
        // not being able to remember the place must never break the button
      }
    },
    [storageKey, onPosition],
  )

  useEffect(() => {
    onPosition?.(position)
    const onResize = () => setPosition((p) => clampPosition(p, window.innerHeight))
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
    // the first position is reported once; later ones through commit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const rect = event.currentTarget.getBoundingClientRect()
    gesture.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const g = gesture.current
    if (!g || g.pointerId !== event.pointerId) return
    if (!g.moved && Math.hypot(event.clientX - g.startX, event.clientY - g.startY) < DRAG_THRESHOLD) return
    g.moved = true
    const v = viewport()
    setDrag({
      left: Math.min(Math.max(event.clientX - g.offsetX, 4), v.width - BUTTON_SIZE - 4),
      top: Math.min(Math.max(event.clientY - g.offsetY, 4), v.height - BUTTON_SIZE - 4),
    })
  }
  const onPointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const g = gesture.current
    if (!g || g.pointerId !== event.pointerId) return
    gesture.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (g.moved && drag) commit(positionFromDrop(drag.left, drag.top, viewport()))
    else if (event.type === 'pointerup') onToggle()
    setDrag(null)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onToggle()
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      commit(clampPosition({ ...position, bottom: position.bottom + (event.key === 'ArrowUp' ? 24 : -24) }, window.innerHeight))
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      commit({ ...position, side: event.key === 'ArrowLeft' ? 'left' : 'right' })
    }
  }

  const style: CSSProperties = drag
    ? { left: drag.left, top: drag.top }
    : {
        bottom: `calc(env(safe-area-inset-bottom, 0px) + ${position.bottom}px)`,
        ...(position.side === 'left' ? { left: `calc(env(safe-area-inset-left, 0px) + ${EDGE}px)` } : { right: `calc(env(safe-area-inset-right, 0px) + ${EDGE}px)` }),
      }

  return (
    <button
      type="button"
      data-testid="hermes-fab"
      data-side={position.side}
      aria-label={open ? `ย่อผู้ช่วย${ASSISTANT_NAME}` : `เปิดผู้ช่วย${ASSISTANT_NAME}`}
      aria-expanded={open}
      aria-haspopup="dialog"
      title={`เปิดผู้ช่วย${ASSISTANT_NAME} (ลากเพื่อย้ายตำแหน่ง)`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
      style={{ ...style, width: BUTTON_SIZE, height: BUTTON_SIZE }}
      className={cn(
        'fixed z-40 touch-none select-none rounded-full text-white shadow-lg shadow-indigo-500/25 outline-none',
        'bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-600',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        drag ? 'cursor-grabbing scale-105' : 'cursor-pointer transition-[transform,box-shadow] duration-150 hover:scale-105 hover:shadow-xl motion-reduce:transition-none motion-reduce:hover:scale-100',
        hidden && 'hidden',
      )}
    >
      {working && (
        <span
          aria-hidden
          data-testid="hermes-fab-ring"
          className="pointer-events-none absolute -inset-1 rounded-full border-2 border-transparent border-t-sky-300 border-r-violet-300 motion-safe:animate-spin motion-reduce:border-sky-300"
        />
      )}
      <Bot className="mx-auto size-7" aria-hidden />
      <span className="sr-only" role="status">
        {working ? `${ASSISTANT_NAME}กำลังทำงาน` : ''}
      </span>
    </button>
  )
}
