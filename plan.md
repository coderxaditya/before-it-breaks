# Plan: Before It Breaks (INNOVEDAM 2026, PS-04)

## Goal and scope

A deterministic, explainable change-impact simulator for the PS-04 workbook. Given a change (component + change type), it returns every exposed downstream component with a risk label (High / Degraded / Uncertain), its path(s), the deciding rule and the evidence. It also offers mitigation/test suggestions. Benchmark mode ingests the jury's held-out input sheet and exports results. Simulation only, with no outage prediction. Team of five (Aditya Bahuguna, Prapti Bhandari, Avdhesh Rawat, Komakshi Janwani, Prishita Tanwar), local demo.

## Confirmed rules (details: `docs/data-notes.md`)

- **Direction (locked):** `consumer_id → provider_id` = consumer relies on provider. Impact goes provider → consumer.
- **R2 first hop:** Unavailable exposes all contract types. `<X> incompatible` exposes contract X only. **Schema → Data + Event** (locked, single mapping). Data incompatible is accepted.
- **R3:** after hop 1, all contract types propagate.
- **R4 edge risk:** Unknown strength or Inferred evidence → Uncertain; otherwise Hard → High, Soft → Degraded.
- **R5:** path risk = weakest link (High > Degraded > Uncertain), seeded with High at the root. A component's risk = its strongest path. The root is excluded from the output (flag). No depth cap; paths never revisit nodes.
- Telemetry/urgency: evidence and ordering only, never labels.

## Architecture and data model

See `docs/architecture.md`. pnpm workspaces: `packages/engine` (pure), `packages/data` (xlsx + Zod), `scripts/`, `apps/api` (P2), `apps/web` (P3).

## Tasks

### P0: Setup

- [x] Download and unzip the participant pack; read the workbook
- [x] Gate check → `docs/data-notes.md`; ambiguities resolved with Aditya
- [x] pnpm workspace, strict TS, ESLint (engine purity rules), Prettier, Vitest
- [x] Engine domain model (exact enums, Zod) + referential validation
- [x] `packages/data` workbook reader + `scripts/ingest-xlsx.ts` → `data/normalized/dataset.json`
- [x] Tests: real workbook counts and orientation; bad enum, unknown id, missing sheet, duplicate id
- [x] `docs/architecture.md`, `docs/checkpoint-1.md`, `docs/evaluation.md` (5 hand traces), README with Assumptions
- [x] First commit

### P1: Engine

- [x] `rules.ts`: R2 match table (single config incl. Schema mapping), R4 edge risk, severity order + tests per rule
- [x] `graph.ts`: build consumer index (provider → incoming edges) + tests
- [x] `analyze.ts`: R2 first hop + R3/R5 best-path search, cycle-safe, deterministic tie-breaking (shortest path, then edge id) + synthetic cycle test
- [x] Explanations: depth, all strongest paths (capped), deciding edge/rule, evidence (declared + telemetry)
- [x] Hand-trace tests: CH036, CH003, CH007, CH026 (+ CH027 contrast), CH032
- [x] `score.ts`: pair P/R/F1 + component-only F1, both-empty = 1 + tests
- [x] Differential test: commit the reference tracer's outputs for all 36 practice changes as a fixture; the engine must match
- [x] Practice-set run summary in `progress.md`

### P2: API + CLI

- [x] Jury-input parser: accept a workbook/CSV containing at least a Changes-schema sheet; graph from the bundled dataset unless provided
- [x] `scripts/analyze-cli.ts --input --out` (CSV/XLSX/JSON)
- [x] Express app: health, graph, analyze, benchmark (upload), telemetry-insights; Zod-validated, problem+json errors
- [x] Supertest tests incl. malformed upload, unknown component, unknown change type

### P3: Web core

- [x] Vite + React + Tailwind + TanStack Query shell
- [x] Graph explorer (React Flow + elkjs, domain colours, edge styles by strength)
- [x] Change simulator (hop-by-hop animation, risk banner, sorted list, paths, rule, graph/table toggle)
- [x] Benchmark mode (upload → table → export)

### P4: Innovation

- [x] Telemetry evidence per edge (calls, Timeout/Retry share) + insights screen
- [x] Traffic-weighted ordering (never changes labels)
- [x] Deterministic test & mitigation plan by risk × change type × contract

### P4b: Combined release (Aditya, 2026-11-28)

- [x] Engine `analyzeRelease` (strongest single-change label per component, attribution, compounding) + tests
- [x] `POST /api/release` + tests
- [x] Release builder and panel in Simulate, multi-root graph, `?release=` deep link, E2E

### P4c: Supabase login (Aditya, 2026-11-28; overrides brief §5.10/§11 "no login")

- [x] API: Zod config, `requireAuth` middleware with Supabase `getClaims`, `/api/me`, 401/503 problem+json, fail-safe startup, `AUTH_DISABLED` bypass + tests
- [x] Web: supabase-js client, AuthProvider, sign-in / create-account screen, email-confirmation notice, sign-out, token on every API call, setup screen when keys missing
- [x] E2E: login flows against a mocked Supabase on a preview build (:5174); demo flows forced to `AUTH_DISABLED`

### P4d: Codebase discovery MVP (Aditya, 2026-11-28)

- [x] `packages/discovery`: guarded in-memory zip reader; compose, manifest folders, env URLs, code calls (strength from try/catch fallback or circuit breaker), Kafka topics, CODEOWNERS; merge to the engine's Dataset with sources
- [x] Sample repo `data/samples/shop-microservices` + hand-traced expected graph (11 components, 16 edges) as a test
- [x] `POST /api/discover`, `/api/discover/sample`, `pnpm discover` CLI
- [x] Web Import tab: upload or sample → review/edit → download JSON or analyse; engine runs in the browser on imported graphs
- [x] Tests: discovery 16, API +4, E2E +3

### P4e: Real-repo import (Aditya, 2026-11-28)

- [x] Drop zone (click or drag), auto-scan on choose, clear errors, import kept across tab switches, graph JSON re-upload
- [x] Browser-side slimming (≤ 1.5 GB zip → sources only), server cap 100 MB, entry vs source-file limits, lockfiles and macOS artifacts skipped
- [x] Module mode for single applications (imports, aliases, Python packages, SDK externals, fan-in criticality); monorepo-gated nested services
- [x] Verified on a real 567 MB repo; tests: discovery 23, E2E 13

### P5: Hardening & docs

- [x] Error states and edge cases (unknown ids, isolated nodes, empty results, cycles) in UI/API
- [x] `docs/evaluation.md`: normal + failure scenarios, metrics, limitations
- [x] README final: setup from a fresh clone, disclosure complete

### P6: Optional

- [ ] AI narrative report from engine JSON (env-flagged, never changes labels)

## Risks and open questions

- No answer key in the released data, so practice F1 can't be measured. Mitigation: rule tests, hand traces, independent reference tracer.
- Interpretation risk (Schema mapping, root inclusion, severity order): each is one setting.
- Jury input format unknown beyond "same schema as practice tabs": accept a Changes-only sheet as well as a full workbook.
- Open (asked of organisers by Aditya): rule readings, checkpoint 1/2 times, submission deadline.

## Plan changes

- 2026-11-28 13:40 IST: Aditya confirmed: keep the current rule readings until the organisers answer; keep `Data incompatible`; defer P6 (local demo only).

- 2026-11-28 13:25 IST: Added Playwright E2E using the installed Chrome (no browser download) and rehearsal samples (`data/samples/`) for the unseen-test moment. P6 (AI narrative, hosted deploy) left optional: the brief makes it last priority and the app is complete without it.

- 2026-11-28 11:52 IST: Initial plan. Schema → Data + Event and direction locked by Aditya. Added a differential test against the reference tracer (P1) because the practice set has no expected outputs. Evaluation traces 5 changes (one per change type) instead of 4.
