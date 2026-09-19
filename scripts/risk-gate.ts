#!/usr/bin/env bun
/**
 * Deterministic PR risk classifier. No network, no LLM.
 *
 * This is the rail that still holds when the AI reviewer is down, rate-limited,
 * or prompt-injected: it only looks at which files changed, how much, and
 * whether the diff contains obvious secrets. See docs/agent-environment.md.
 *
 *   low    — docs/tests-only, small: auto-merge once CI is green
 *   medium — source change, small: auto-merge once CI + AI review pass
 *   high   — protected paths, oversized, deleted tests, or a secret: a human
 *            with write access must approve, regardless of AI verdict
 */
import { readFileSync } from 'node:fs'

export type Risk = 'low' | 'medium' | 'high'

export interface ChangedFile {
  additions: number
  deletions: number
  path: string
  status: string // added | removed | modified | renamed | ...
}

export interface Verdict {
  reasons: string[]
  risk: Risk
}

/** Any touch to these paths is high risk: a mistake is expensive or the file IS a guardrail. */
export const HIGH_RISK_PATTERNS: RegExp[] = [
  /^\.github\//, // CI + review workflows: the guardrails themselves
  /^scripts\/risk-gate/, // this classifier
  /^scripts\/agent-guard/, // Claude Code hook
  /^\.claude\//, // agent hooks + skills
  /^(AGENTS|CLAUDE)\.md$/, // agent instructions
  /^CODEOWNERS$/,
  /^src\/db\.ts$/, // schema init/migrations run against user data
  /^src\/drizzle-schema\.ts$/,
  /^src\/(fuse|nfs)/, // kernel-adjacent mount code
  /^src\/nfs-server\//,
  /^install\.sh$/, // the `curl | sh` path
  /^package\.json$/, // dependency changes (supply chain)
  /^bun\.lock$/,
]

/** Changes made only of these paths are low risk. */
export const LOW_RISK_PATTERNS: RegExp[] = [
  /^docs\//,
  /^spec\//,
  /^skills\//,
  /^test\//,
  /\.md$/,
]

export const LIMITS = { maxFiles: 15, maxLines: 400 }

/** Cheap belt-and-braces; GitHub secret scanning is the real scanner. */
const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /gh[pousr]_[A-Za-z0-9]{36,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
]

export function classify(files: ChangedFile[], patch = ''): Verdict {
  const reasons: string[] = []

  const protectedFiles = files.filter((f) =>
    HIGH_RISK_PATTERNS.some((re) => re.test(f.path)),
  )
  if (protectedFiles.length > 0) {
    reasons.push(
      `touches protected paths: ${protectedFiles.map((f) => f.path).join(', ')}`,
    )
  }

  const removedTests = files.filter(
    (f) => f.status === 'removed' && f.path.startsWith('test/'),
  )
  if (removedTests.length > 0) {
    reasons.push(`deletes tests: ${removedTests.map((f) => f.path).join(', ')}`)
  }

  const lines = files.reduce((n, f) => n + f.additions + f.deletions, 0)
  if (files.length > LIMITS.maxFiles) {
    reasons.push(`${files.length} files changed (limit ${LIMITS.maxFiles})`)
  }
  if (lines > LIMITS.maxLines) {
    reasons.push(`${lines} lines changed (limit ${LIMITS.maxLines})`)
  }

  const addedLines = patch
    .split('\n')
    .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
    .join('\n')
  const secret = SECRET_PATTERNS.find((re) => re.test(addedLines))
  if (secret) {
    reasons.push(`added line matches secret pattern ${secret}`)
  }

  if (reasons.length > 0) {
    return { risk: 'high', reasons }
  }
  if (
    files.length > 0 &&
    files.every((f) => LOW_RISK_PATTERNS.some((re) => re.test(f.path)))
  ) {
    return {
      risk: 'low',
      reasons: ['docs/tests-only change within size limits'],
    }
  }
  return {
    risk: 'medium',
    reasons: [
      'source change within size limits; AI review required to auto-merge',
    ],
  }
}

// CLI: bun run scripts/risk-gate.ts <files.json> [pr.patch]
if (import.meta.main) {
  const [filesPath, patchPath] = process.argv.slice(2)
  if (!filesPath) {
    console.error('usage: risk-gate.ts <files.json> [pr.patch]')
    process.exit(2)
  }
  const files = JSON.parse(readFileSync(filesPath, 'utf8')) as ChangedFile[]
  const patch = patchPath ? readFileSync(patchPath, 'utf8') : ''
  console.log(JSON.stringify(classify(files, patch)))
}
