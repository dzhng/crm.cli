# PR review rubric

The quality bar the AI reviewer (`.github/workflows/claude-review.yml`) applies.
Humans reviewing high-risk PRs should apply the same bar. Corrections to past
reviews live in `docs/agent-learnings.md` and take precedence over this file.

## Blockers (PR must not merge)

- **Data safety.** CRM records are PII. No logging, printing or test-fixture
  leaking of real emails/phones/names. No destructive schema change without a
  migration path (`src/db.ts` is run against users' existing SQLite files).
- **Concurrency.** SQLite is single-writer. Anything touching `src/db.ts` must
  keep `PRAGMA busy_timeout` set *before* the first write. Prefer the existing
  retry/timeout model in `spec/architecture.md#concurrency-model`.
- **Mount safety.** FUSE/NFS code (`src/fuse-*`, `src/nfs-server/`) can hang
  or panic the host; changes need a documented manual smoke test.
- **Guardrail edits.** Changes to `.github/`, `AGENTS.md`, `CLAUDE.md`,
  `.claude/`, `scripts/risk-gate.ts` must explain *why* in the PR body.
- **Secrets / supply chain.** No credentials in code; new dependencies need a
  one-line justification.
- **Tests removed or weakened** to make CI green.

## Majors (fix before merge unless justified)

- New command or flag without a functional test in `test/` (the repo tests
  behaviour through the CLI, not units — see `spec/architecture.md`).
- Behaviour change without updating `skills/SKILL.md` (agents rely on it) or
  the relevant `spec/*.md`.
- Deviates from conventions in `AGENTS.md` (commander for CLI, Zod for
  validation, Drizzle for queries, ULIDs for ids, `--format json` everywhere).
- Error surfaced to the user without an actionable message.

## Minors

- Naming/structure inconsistent with neighbouring code.
- Dead code, commented-out code, unexplained TODOs.

## How to write the review

One comment. Each finding: severity, `file:line`, what is wrong, the fix.
End with `Verdict: pass` or `Verdict: fail` and set the matching label.
