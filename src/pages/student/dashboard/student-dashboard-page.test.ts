import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

function readSourceRelativeToThisFile(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf-8')
}

/**
 * PRODUCTION BUG regression (part 2) — /student/dashboard and
 * /student/subjects still failed entirely after the avatar_path fix.
 * There's no jsdom in this project (vitest.config.ts uses
 * environment: 'node'), so the architectural requirement — "must not use
 * one Promise.all that causes the entire page to disappear when one data
 * source fails" — is asserted here at the source-text level, the same
 * pattern used throughout this project for behavior that can only be
 * observed by rendering.
 */
describe('StudentDashboardPage — independent per-source loading, never one shared blanking error', () => {
  const source = readSourceRelativeToThisFile('./student-dashboard-page.tsx')

  it('never bundles subjects/assignments/attendance into a single Promise.all', () => {
    expect(source).not.toMatch(/Promise\.all\(\[getMySubjects\(\), getMyAssignments\(\), getMyAttendance\(\)\]\)/)
  })

  it('gives courses, assignments, attendance and materials each their own independent load (Student Portal V2: one useLoad each)', () => {
    for (const source_ of ['useLoad(getMyCourses)', 'useLoad(() => getMyAssignments())', 'useLoad(() => getMyAttendance())', 'useLoad(() => getMyMaterials(6))']) expect(source).toContain(source_)
    // each source renders its own loading / error / retry
    for (const name of ['courses', 'assignments', 'attendance']) {
      expect(source).toContain(`${name}.loading`)
      expect(source).toContain(`${name}.error`)
      expect(source).toContain(`onRetry={${name}.reload}`)
    }
    // latest materials merge the older lesson resources with the new learning units (Phase 4): both load on their own
    expect(source).toContain('useLoad(getMyLearningOverview)')
    expect(source).toMatch(/!latest\.length && \(materials\.loading \|\| learning\.loading\)/)
    expect(source).toContain('materials.reload(); learning.reload()')
  })

  it('never has a single top-level early return that blanks the whole page on one error (the old "if (coreError) return <p>{coreError}</p>" pattern)', () => {
    expect(source).not.toMatch(/if \(coreError\)/)
    expect(source).not.toContain('coreError')
  })

  it('never fabricates a pending-work count when assignments failed to load', () => {
    expect(source).toMatch(/assignments\.loading \? <Skeleton className="h-40" \/> : assignments\.error \? null :/)
  })

  it('never imports demo data/context — real mode has no demo fallback', () => {
    expect(source).not.toMatch(/from ['"]@\/demo\//)
  })
})
