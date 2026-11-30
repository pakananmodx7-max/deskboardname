import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { builtInTemplateSeedSql } from './built-in-seed.ts'
import { BUILT_IN_TEMPLATES } from './built-in.ts'

describe('built-in template seed (what a real database is given)', () => {
  const committed = readFileSync(new URL('../../../../supabase/seeds/smart_doc_builtin_templates.sql', import.meta.url), 'utf8')
  it('the committed SQL is exactly what the code generates (run scripts/build-builtin-template-seed.mjs after changing a template)', () => {
    expect(committed).toBe(builtInTemplateSeedSql())
  })
  it('installs all five templates, as data only', () => {
    for (const t of BUILT_IN_TEMPLATES) expect(committed).toContain(`'built-in:${t.key}'`)
    expect(BUILT_IN_TEMPLATES.map((t) => t.categoryKey).sort()).toEqual(['exam', 'lesson_plan', 'memo', 'official_letter', 'official_order'])
    expect(committed).not.toMatch(/\b(create|alter|drop)\s+(table|policy|function|trigger)\b|grant |revoke /i)
    expect(committed).not.toMatch(/session_replication_role|disable trigger/i)
  })
  it('refuses to run before the access list exists and has an owner', () => {
    expect(committed).toContain('Install migration 0041 first')
    expect(committed).toContain('Add the owner account to smart_doc_access first')
  })
})
