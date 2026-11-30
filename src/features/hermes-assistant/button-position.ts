/**
 * Where the floating Hermes button sits: pure, so it is unit-tested without a browser.
 */
export const BUTTON_SIZE = 56
export const EDGE = 14
const TOP_RESERVE = 72 // never over the page header
export const DRAG_THRESHOLD = 6

export interface ButtonPosition {
  side: 'left' | 'right'
  /** distance from the bottom edge (above the safe area), px */
  bottom: number
}

export const defaultPosition = (viewportWidth: number): ButtonPosition => ({ side: 'right', bottom: viewportWidth < 640 ? 88 : 24 })

/** Keeps the button fully on screen whatever was stored and however the screen was rotated. */
export function clampPosition(position: ButtonPosition, viewportHeight: number): ButtonPosition {
  const max = Math.max(EDGE, viewportHeight - BUTTON_SIZE - TOP_RESERVE)
  const bottom = Number.isFinite(position.bottom) ? Math.min(Math.max(position.bottom, EDGE), max) : EDGE
  return { side: position.side === 'left' ? 'left' : 'right', bottom }
}

export function readPosition(storageKey: string, viewport: { width: number; height: number }): ButtonPosition {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<ButtonPosition> | null
    if (parsed && (parsed.side === 'left' || parsed.side === 'right') && typeof parsed.bottom === 'number') return clampPosition(parsed as ButtonPosition, viewport.height)
  } catch {
    // unreadable storage: fall back to the default place
  }
  return clampPosition(defaultPosition(viewport.width), viewport.height)
}

/** Where a drag ended (the button's top-left corner) → the side it settles on and its height. */
export function positionFromDrop(left: number, top: number, viewport: { width: number; height: number }): ButtonPosition {
  const side = left + BUTTON_SIZE / 2 < viewport.width / 2 ? 'left' : 'right'
  return clampPosition({ side, bottom: viewport.height - top - BUTTON_SIZE }, viewport.height)
}
