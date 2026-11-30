/**
 * How big the assistant's panel is — pure, so it is unit-tested without a
 * browser.
 *
 * Phone: a floating sheet above the page, not a second screen. It keeps a
 * margin on every side, so Class N stays visible behind it, and the teacher
 * can drag it taller or shorter; "full" is a deliberate choice, never the
 * default. Desktop: a small window that leaves the page usable.
 */

export const PHONE_DEFAULT_FRACTION = 0.58
export const PHONE_MIN_FRACTION = 0.32
export const PHONE_MAX_FRACTION = 0.95
/** side margin of the phone sheet: 3% each side = 94% wide */
export const PHONE_SIDE_PERCENT = 3
export const PHONE_GAP_PX = 8
/** below this the sheet is no longer usable (header, input and a line of text); only a tiny screen goes under it */
export const PHONE_MIN_PX = 200

export const DESKTOP_WIDTH = 400
export const DESKTOP_MIN_HEIGHT = 520
export const DESKTOP_MAX_HEIGHT = 600

export const clampFraction = (value: number): number =>
  Number.isFinite(value) ? Math.min(Math.max(value, PHONE_MIN_FRACTION), PHONE_MAX_FRACTION) : PHONE_DEFAULT_FRACTION

export function readFraction(storageKey: string): number {
  try {
    const raw = localStorage.getItem(storageKey)
    return raw === null ? PHONE_DEFAULT_FRACTION : clampFraction(Number(raw))
  } catch {
    return PHONE_DEFAULT_FRACTION
  }
}

export function writeFraction(storageKey: string, fraction: number): void {
  try {
    localStorage.setItem(storageKey, String(clampFraction(fraction)))
  } catch {
    // a browser that forbids storage simply forgets the size
  }
}

/** dragging the handle UP (a negative delta) makes the sheet taller */
export const fractionAfterDrag = (start: number, deltaY: number, available: number): number =>
  clampFraction(available > 0 ? start - deltaY / available : start)

export interface PhoneSheet {
  heightPx: number
  bottomPx: number
}

/**
 * `available` is the height the browser really shows (the visual viewport),
 * `keyboardInset` how much of the window the on-screen keyboard takes.
 * The sheet sits above the keyboard, so the input is never covered.
 */
export function phoneSheet(fraction: number, available: number, keyboardInset = 0, safeBottom = 0): PhoneSheet {
  const room = Math.max(0, available - PHONE_GAP_PX * 2)
  // a very short viewport (the keyboard is open on a small phone) gets the room there is, not a fraction of it
  const wanted = Math.max(Math.round(clampFraction(fraction) * available), PHONE_MIN_PX)
  return {
    heightPx: Math.max(0, Math.min(wanted, room)),
    bottomPx: Math.max(0, Math.round(keyboardInset)) + PHONE_GAP_PX + Math.max(0, Math.round(safeBottom)),
  }
}

export interface DesktopWindow {
  widthPx: number
  heightPx: number
}

/** The window shrinks with the screen but never grows past its own maximum. */
export function desktopWindow(viewport: { width: number; height: number }, reservedHeight = 0): DesktopWindow {
  // the room above the floating button; a short screen (a phone in landscape) gets a shorter window, never one that runs off the top
  const room = Math.max(0, viewport.height - reservedHeight)
  return {
    // never wider than the screen it sits on, whatever that screen is
    widthPx: Math.max(0, Math.min(DESKTOP_WIDTH, viewport.width - 28)),
    heightPx: Math.min(DESKTOP_MAX_HEIGHT, Math.max(Math.min(DESKTOP_MIN_HEIGHT, room), Math.min(room, Math.round(viewport.height * 0.72)))),
  }
}
