# Progress

## Status at a glance

- **Phase:** P0 complete (awaiting first commit) → P1 next
- **Practice-set score:** n/a. The released practice changes include no expected outputs. Hand traces for 5 changes are in `docs/evaluation.md`; the engine is not built yet.
- **Works now:** `pnpm ingest` validates the workbook (60/107/600/36/6 rows). `pnpm typecheck && pnpm lint && pnpm test` pass (9 tests).
- **Blockers:** none
- **Next 3 tasks:** P1 `rules.ts` (R2/R4 + severity) → `analyze.ts` traversal with cycle test → hand-trace tests

## Decisions needing review

1. **`Data incompatible` accepted as a change type.** It isn't in the practice sheet, but R2 lists Data as a matchable type, so a held-out change might use it. Rejecting it would crash a valid jury file.
2. **SheetJS installed from the official CDN tarball (0.20.3)**, not npm (`xlsx@0.18.5` on npm is unmaintained and has published advisories).
3. **Pinned TypeScript ~6.0.3** (typescript-eslint 8 supports < 6.1) and **eslint ~10.15** (10.16.0 was published under 24 hours ago and fails pnpm's minimum-release-age policy).
4. **Self-dependency edges are allowed** at validation time (treated as a cycle the traversal handles) rather than rejected.
5. **`data/normalized/dataset.json` will be committed**, so a fresh clone runs without re-ingesting. It's regenerated with `pnpm ingest`.

## Log

### 2026-11-28 11:52 IST: P0 setup complete

- Done: repo at `~/before-it-breaks`; pack downloaded and unzipped; gate check with ambiguities resolved (Schema → Data + Event, High > Degraded > Uncertain, root excluded, direction locked). Workspace + tooling; engine model; data package; ingest; tests; docs (data-notes, architecture, checkpoint-1, evaluation with 5 hand traces); README Assumptions; plan.md.
- Files: `package.json`, `pnpm-workspace.yaml`, `tsconfig*.json`, `eslint.config.js`, `vitest.config.ts`, `packages/engine/**`, `packages/data/**`, `scripts/ingest-xlsx.ts`, `data/normalized/dataset.json`, `docs/*.md`, `README.md`, `plan.md`, `progress.md`
- Tests: typecheck ✓, lint ✓, vitest 9/9 ✓
- Next: Aditya reviews and commits; then P1 `rules.ts`.
