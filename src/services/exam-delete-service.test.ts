import { describe, expect, it } from 'vitest'

import { confirmMatches, CONFIRM_WORD } from './exam-delete-service'

describe('confirmMatches (the same rule the server applies)', () => {
  const title = 'สอบกลางภาค TEST ม.3/1'
  it('accepts the exact title, ignoring spaces at the ends', () => {
    expect(confirmMatches(title, title)).toBe(true)
    expect(confirmMatches(`  ${title} `, title)).toBe(true)
  })
  it('accepts the word DELETE in capitals only', () => {
    expect(confirmMatches(CONFIRM_WORD, title)).toBe(true)
    expect(confirmMatches('delete', title)).toBe(false)
    expect(confirmMatches('Delete', title)).toBe(false)
  })
  it('refuses empty text, part of the title and a near miss', () => {
    expect(confirmMatches('', title)).toBe(false)
    expect(confirmMatches('   ', '   ')).toBe(false)
    expect(confirmMatches('สอบกลางภาค', title)).toBe(false)
    expect(confirmMatches('สอบกลางภาค TEST ม.3/2', title)).toBe(false)
  })
})
