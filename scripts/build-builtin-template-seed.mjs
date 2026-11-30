#!/usr/bin/env node
// Writes supabase/seeds/smart_doc_builtin_templates.sql from the built-in templates in code.
// Node 22.18+ (runs the TypeScript source directly). A unit test fails when the file is stale.
import { mkdirSync, writeFileSync } from 'node:fs'

const { builtInTemplateSeedSql } = await import('../src/features/smart-documents/templates/built-in-seed.ts')
mkdirSync(new URL('../supabase/seeds/', import.meta.url), { recursive: true })
const out = new URL('../supabase/seeds/smart_doc_builtin_templates.sql', import.meta.url)
writeFileSync(out, builtInTemplateSeedSql())
console.log(`wrote ${out.pathname}`)
