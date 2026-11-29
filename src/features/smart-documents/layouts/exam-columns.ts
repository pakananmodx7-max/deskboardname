/**
 * Which questions go in which column of which page of the school's exam
 * table (Phase 5B final) — a pure plan over the ESTIMATED heights of the
 * question units (layouts/estimate.ts), so it can be tested on its own.
 *
 *   - reading order is kept: down the left column, then the right one, then
 *     the next page
 *   - a question unit (its part title, its passage, its question, its
 *     choices) is never split between columns; one taller than a whole
 *     column goes alone in a column of its own
 *   - a column is filled as long as the next question fits: a column ends
 *     early only when the next question does not fit in what is left
 *   - the last page is balanced: its questions are shared between the two
 *     columns so the table ends just below the taller of them, instead of a
 *     full left column beside an almost empty right one
 */
export type ColumnPlan = [number[], number[]][]

export function planColumns(heights: number[], capacity: (pageIndex: number) => number): ColumnPlan {
  const pages: ColumnPlan = []
  let current: [number[], number[]] = [[], []]
  let column = 0
  let used = 0
  heights.forEach((height, i) => {
    const room = capacity(pages.length)
    if (used > 0 && used + height > room) {
      if (column === 0) column = 1
      else {
        pages.push(current)
        current = [[], []]
        column = 0
      }
      used = 0
    }
    current[column].push(i)
    used += height
  })
  pages.push(current)
  const last = pages.length - 1
  pages[last] = balanced(pages[last], heights, capacity(last))
  return pages
}

/** the questions of one page shared between its columns as evenly as reading order allows (the left one never the shorter) */
function balanced(page: [number[], number[]], heights: number[], room: number): [number[], number[]] {
  const units = [...page[0], ...page[1]]
  if (units.length < 2) return page
  const sum = (list: number[]) => list.reduce((total, i) => total + heights[i], 0)
  let best = page
  let bestTallest = Math.max(sum(page[0]), sum(page[1]))
  for (let k = 1; k < units.length; k++) {
    const left = units.slice(0, k)
    const right = units.slice(k)
    const l = sum(left)
    const r = sum(right)
    if (l > room || r > room || l < r) continue
    if (Math.max(l, r) < bestTallest - 1e-9) {
      best = [left, right]
      bestTallest = Math.max(l, r)
    }
  }
  return best
}
