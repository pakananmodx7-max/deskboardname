/**
 * Hand-off of a multi-selection from the Staff Directory to the Document
 * Studio (sessionStorage — this tab only, ids only, no personal data).
 */
const KEY = 'smart-doc:staff-selection'

export function saveStaffSelection(ids: string[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(ids.slice(0, 500)))
  } catch {
    /* storage unavailable */
  }
}

export function readStaffSelection(): string[] {
  try {
    const raw = sessionStorage.getItem(KEY)
    const ids = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function clearStaffSelection(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* storage unavailable */
  }
}
