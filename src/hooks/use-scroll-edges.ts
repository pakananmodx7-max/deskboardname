import { useEffect, useRef } from 'react'

/**
 * Marks a horizontal scroller with `data-more-start` / `data-more-end` while there is more content
 * to that side, so `.kc-scroll-x` can fade the edge — a visible hint that the row scrolls.
 * Optionally scrolls an element (e.g. the current menu entry) into view on mount.
 */
export function useScrollEdges<T extends HTMLElement>(focusSelector?: string, refocusKey?: unknown) {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      el.dataset.moreStart = String(el.scrollLeft > 2)
      el.dataset.moreEnd = String(max - el.scrollLeft > 2)
    }
    if (focusSelector) {
      const target = el.querySelector<HTMLElement>(focusSelector)
      if (target && el.scrollWidth > el.clientWidth) {
        const left = target.offsetLeft - (el.clientWidth - target.offsetWidth) / 2
        el.scrollLeft = Math.max(0, left)
      }
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(el)
    return () => { el.removeEventListener('scroll', update); ro?.disconnect() }
  }, [focusSelector, refocusKey])
  return ref
}
