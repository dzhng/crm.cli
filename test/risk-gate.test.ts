import { describe, expect, test } from 'bun:test'

import { type ChangedFile, classify, LIMITS } from '../scripts/risk-gate.ts'

const file = (path: string, over: Partial<ChangedFile> = {}): ChangedFile => ({
  path,
  additions: 5,
  deletions: 1,
  status: 'modified',
  ...over,
})

describe('risk-gate classifier', () => {
  test('docs-only change is low risk', () => {
    const v = classify([file('docs/agent-environment.md'), file('README.md')])
    expect(v.risk).toBe('low')
  })

  test('small source change is medium risk (needs AI review)', () => {
    expect(classify([file('src/commands/contact.ts')]).risk).toBe('medium')
  })

  test('touching a guardrail file is high risk even if tiny', () => {
    for (const p of [
      '.github/workflows/risk-gate.yml',
      'AGENTS.md',
      '.claude/settings.json',
      'scripts/risk-gate.ts',
    ]) {
      const v = classify([file(p, { additions: 1, deletions: 0 })])
      expect(v.risk).toBe('high')
      expect(v.reasons[0]).toContain('protected paths')
    }
  })

  test('schema and dependency changes are high risk', () => {
    expect(classify([file('src/db.ts')]).risk).toBe('high')
    expect(classify([file('package.json')]).risk).toBe('high')
  })

  test('deleting a test file is high risk', () => {
    const v = classify([file('test/contact.test.ts', { status: 'removed' })])
    expect(v.risk).toBe('high')
    expect(v.reasons[0]).toContain('deletes tests')
  })

  test('oversized diffs are high risk', () => {
    const many = Array.from({ length: LIMITS.maxFiles + 1 }, (_, i) =>
      file(`src/commands/c${i}.ts`),
    )
    expect(classify(many).risk).toBe('high')

    const big = [file('src/commands/x.ts', { additions: LIMITS.maxLines + 1 })]
    expect(classify(big).risk).toBe('high')
  })

  test('an added line that looks like a secret is high risk', () => {
    // Built by concatenation so this file never contains a real-looking key.
    const fake = `sk-ant-${'a'.repeat(24)}`
    const patch = `+++ b/src/config.ts\n+const key = "${fake}"\n`
    const v = classify([file('src/config.ts')], patch)
    expect(v.risk).toBe('high')
    expect(v.reasons[0]).toContain('secret pattern')
  })

  test('a secret only in a removed line does not trip the scanner', () => {
    const fake = `AKIA${'B'.repeat(16)}`
    const patch = `-const key = "${fake}"\n+const key = process.env.KEY\n`
    expect(classify([file('src/config.ts')], patch).risk).toBe('medium')
  })
})
