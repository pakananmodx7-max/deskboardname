import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { detectSourceSchool } from '../adaptation.ts'
import { analyzeOrderRows, toRows } from '../analysis/order-outline.ts'
import { detectDocumentProfile } from '../analysis/profile.ts'
import { checkCommitteeDocument } from '../checks/committee.ts'
import { summarize } from '../checks/types.ts'
import { suggestMode } from '../modes.ts'
import { pdfLines, toolsAvailable } from './render.ts'

/**
 * Real-document analysis (PRIVATE): import analysis + deterministic checks
 * on the school's own PDFs. Full results (with names) go to
 * $FIDELITY_REAL_OUT only; `analysis-stats.json` holds counts without any
 * personal data and is the only thing quoted in the repository's reports.
 *
 *   FIDELITY_REAL_DIR=… FIDELITY_REAL_OUT=… FIDELITY_SCHOOL="<this school's name>" npx vitest run …/real-analysis-lab.test.ts
 */

const dir = process.env.FIDELITY_REAL_DIR
const out = process.env.FIDELITY_REAL_OUT
const school = process.env.FIDELITY_SCHOOL ?? ''
const enabled = !!dir && !!out && toolsAvailable()

describe.skipIf(!enabled)('Real documents (private): structure analysis and checks', () => {
  it('analyses every PDF and writes private findings + anonymous statistics', () => {
    mkdirSync(out!, { recursive: true })
    const stats: Record<string, unknown>[] = []
    const files = readdirSync(dir!).filter((f) => f.toLowerCase().endsWith('.pdf')).sort()
    files.forEach((file, n) => {
      const id = `doc${n + 1}`
      const lines = pdfLines(join(dir!, file))
      const profile = detectDocumentProfile(toRows(lines).map((r) => r.cells.map((c) => c.text).join(' ')))
      const result = analyzeOrderRows(toRows(lines))
      const source = detectSourceSchool(result.data)
      const foreign = !!source && !!school && !source.variants.some((v) => v.replace(/\s/g, '') === school.replace(/\s/g, ''))
      // the committee check set only applies to appointment orders; other kinds get no made-up findings
      const findings = profile.profile === 'appointment_order' ? checkCommitteeDocument(result.data, foreign ? {} : { schoolName: school || undefined }) : []
      const report = summarize(findings)
      const byRule: Record<string, number> = {}
      for (const f of findings) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1
      const mode = suggestMode({ foreignSchool: foreign, errors: report.errors, warnings: report.warnings, missingContent: findings.filter((f) => f.needs === 'hermes').length })
      writeFileSync(join(out!, `${id}-analysis.private.json`), JSON.stringify({ file, sourceSchool: source, data: result.data, unclassified: result.unclassified, findings }, null, 2))
      writeFileSync(join(out!, `${id}-findings.private.txt`), findings.map((f) => `[${f.severity}] ${f.rule}: ${f.message}${f.fix ? '  → แก้อัตโนมัติได้' : f.needs ? `  → ${f.needs}` : ''}`).join('\n'))
      stats.push({ id, profile: profile.profile, checkSet: profile.profile === 'appointment_order' ? 'committee' : 'none yet', lines: lines.length, ...result.stats, unclassifiedRows: result.unclassified.length, foreignSchool: foreign, suggestedMode: mode.mode, errors: report.errors, warnings: report.warnings, autoFixable: report.autoFixable, findingsByRule: byRule })
    })
    writeFileSync(join(out!, 'analysis-stats.json'), JSON.stringify(stats, null, 2))
    expect(stats.length).toBe(files.length)
  }, 120_000)
})
