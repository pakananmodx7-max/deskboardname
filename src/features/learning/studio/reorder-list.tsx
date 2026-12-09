import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'

import { cn } from '@/lib/utils'

import { reorder } from '../model'

/**
 * A list a teacher can reorder by dragging the grip, or without dragging (keyboard, touch, screen
 * readers) with the ขึ้น / ลง buttons. onMove receives the new order with renumbered sort orders.
 */
export function ReorderList<T extends { id: string }>({ items, onMove, render, label, className, testId }: {
  items: T[]
  onMove: (next: T[], updates: { id: string; sortOrder: number }[]) => void
  render: (item: T, index: number) => ReactNode
  label: (item: T) => string
  className?: string
  testId?: string
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const move = (from: number, to: number) => {
    const r = reorder(items, from, to)
    if (r.updates.length) onMove(r.items, r.updates)
  }
  return (
    <ol className={cn('space-y-1', className)} data-testid={testId}>
      {items.map((item, i) => (
        <li key={item.id}
          onDragOver={(e) => { if (dragFrom !== null) { e.preventDefault(); setOver(i) } }}
          onDrop={(e) => { e.preventDefault(); if (dragFrom !== null) move(dragFrom, i); setDragFrom(null); setOver(null) }}
          className={cn('group flex items-start gap-1 rounded-xl', over === i && dragFrom !== null && dragFrom !== i && 'ring-2 ring-primary/40')}>
          <span draggable onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.id) }} onDragEnd={() => { setDragFrom(null); setOver(null) }}
            className="mt-2 hidden cursor-grab text-muted-foreground/60 hover:text-muted-foreground sm:block" aria-hidden title="ลากเพื่อจัดลำดับ">
            <GripVertical className="size-4" />
          </span>
          <div className="min-w-0 flex-1">{render(item, i)}</div>
          <span className="mt-1 flex shrink-0 flex-col">
            <button type="button" disabled={i === 0} onClick={() => move(i, i - 1)} className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30" aria-label={`เลื่อน "${label(item)}" ขึ้น`}><ArrowUp className="size-3.5" /></button>
            <button type="button" disabled={i === items.length - 1} onClick={() => move(i, i + 1)} className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30" aria-label={`เลื่อน "${label(item)}" ลง`}><ArrowDown className="size-3.5" /></button>
          </span>
        </li>
      ))}
    </ol>
  )
}
