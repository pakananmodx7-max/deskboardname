import { execFileSync } from 'node:child_process'

import { describe, expect, it } from 'vitest'

/** The research guard is Python (it runs inside Hermes); its own tests are run here so CI covers them. */
describe('Class N research guard (Hermes pre_tool_call plugin)', () => {
  it('passes its unit tests: public topics pass; names, ids, phones, e-mails and internal addresses are refused', () => {
    const out = execFileSync('python3', ['-m', 'unittest', 'scripts/vps/classn_research_guard/test_guard.py'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    expect(out).toBe('')
  })
})
