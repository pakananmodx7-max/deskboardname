import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// @ts-expect-error — a plain .mjs build script, imported only for its two pure exports
import { OUT, sourceHash } from '../../../../scripts/build-classn-documents-bundle.mjs'

describe('classn-documents single-file bundle (what the VPS downloads)', () => {
  const bundle = readFileSync(new URL(`../../../../${OUT as string}`, import.meta.url), 'utf8')
  it('was built from the current sources (run scripts/build-classn-documents-bundle.mjs after changing them)', () => {
    expect(bundle.split('\n')[2]).toBe(`// sources sha256: ${(sourceHash as () => string)()}`)
  })
  it('needs nothing but Node: every import is a node: builtin', () => {
    const imports = [...bundle.matchAll(/^import .* from ['"]([^'"]+)['"]/gm)].map((m) => m[1])
    expect(imports.length).toBeGreaterThan(0)
    expect(imports.every((i) => i.startsWith('node:'))).toBe(true)
    // the only require(...) text left is inside ajv's code-generation templates (after a backtick) — never executed here
    expect(bundle).not.toMatch(/(?<!`)\brequire\(['"](?!node:)[^'"]+['"]\)/)
  })
  it('carries no key, token or project address', () => {
    expect(bundle).not.toMatch(/cna_[A-Za-z0-9_-]{30,}|sb_secret_[A-Za-z0-9]{8,}|\.supabase\.co|eyJ[A-Za-z0-9_-]{30,}/)
  })
})
