import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('./class-n-mark.tsx', import.meta.url), 'utf-8')

describe('Class N mark', () => {
  it('shows no selection frame or size label (they look like design-tool handles over the logo)', () => {
    expect(source).toContain('selection={false}')
    expect(source).toContain('labels={false}')
  })
})
