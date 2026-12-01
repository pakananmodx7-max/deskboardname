import { execFileSync } from 'node:child_process'

import { describe, expect, it } from 'vitest'

/** The research guard is Python (it runs inside Hermes); its own tests are run here so CI covers them. */
describe('Class N research guard (Hermes pre_tool_call plugin)', () => {
  it('passes its unit tests: public topics pass; names, ids, phones, e-mails and internal addresses are refused', () => {
    const out = execFileSync('python3', ['-m', 'unittest', 'scripts/vps/classn_research_guard/test_guard.py'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    expect(out).toBe('')
  })

  it('installs only in the safe order, keeps existing plugin lists, and its hook fails closed', () => {
    // refuses web tools before the guard, refuses to remove the guard while web tools are on, edits nothing on a refusal
    const out = execFileSync('python3', ['-W', 'ignore', '-m', 'unittest', 'scripts/vps/classn_research_guard/test_install.py'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    expect(out).toBe('')
  })
})
