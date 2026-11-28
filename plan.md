# Plan: Before It Breaks (INNOVEDAM 2026, PS-04)

## Goal and scope

A deterministic, explainable change-impact simulator for the PS-04 workbook. Given a change (component + change type), it returns every exposed downstream component with a risk label (High / Degraded / Uncertain), its path(s), the deciding rule and the evidence. It also offers mitigation/test suggestions. Benchmark mode ingests the jury's held-out input sheet and exports results. Simulation only, with no outage prediction. Solo team, local demo.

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
- [ ] First commit (Aditya)

### P1: Engine

- [ ] `rules.ts`: R2 match table (single config incl. Schema mapping), R4 edge risk, severity order + tests per rule
- [ ] `graph.ts`: build consumer index (provider → incoming edges) + tests
- [ ] `analyze.ts`: R2 first hop + R3/R5 best-path search, cycle-safe, deterministic tie-breaking (shortest path, then edge id) + synthetic cycle test
- [ ] Explanations: depth, all strongest paths (capped), deciding edge/rule, evidence (declared + telemetry)
- [ ] Hand-trace tests: CH036, CH003, CH007, CH026 (+ CH027 contrast), CH032
- [ ] `score.ts`: pair P/R/F1 + component-only F1, both-empty = 1 + tests
- [ ] Differential test: commit the reference tracer's outputs for all 36 practice changes as a fixture; the engine must match
- [ ] Practice-set run summary in `progress.md`

### P2: API + CLI

- [ ] Jury-input parser: accept a workbook/CSV containing at least a Changes-schema sheet; graph from the bundled dataset unless provided
- [ ] `scripts/analyze-cli.ts --input --out` (CSV/XLSX/JSON)
- [ ] Express app: health, graph, analyze, benchmark (upload), telemetry-insights; Zod-validated, problem+json errors
- [ ] Supertest tests incl. malformed upload, unknown component, unknown change type

### P3: Web core

- [ ] Vite + React + Tailwind + TanStack Query shell
- [ ] Graph explorer (React Flow + elkjs, domain colours, edge styles by strength)
- [ ] Change simulator (hop-by-hop animation, risk banner, sorted list, paths, rule, graph/table toggle)
- [ ] Benchmark mode (upload → table → export)

### P4: Innovation

- [ ] Telemetry evidence per edge (calls, Timeout/Retry share) + insights screen
- [ ] Traffic-weighted ordering (never changes labels)
- [ ] Deterministic test & mitigation plan by risk × change type × contract

### P5: Hardening & docs

- [ ] Error states and edge cases (unknown ids, isolated nodes, empty results, cycles) in UI/API
- [ ] `docs/evaluation.md`: normal + failure scenarios, metrics, limitations
- [ ] README final: setup from a fresh clone, disclosure complete

### P6: Optional

- [ ] AI narrative report from engine JSON (env-flagged, never changes labels)

## Risks and open questions

- No answer key in the released data, so practice F1 can't be measured. Mitigation: rule tests, hand traces, independent reference tracer.
- Interpretation risk (Schema mapping, root inclusion, severity order): each is one setting.
- Jury input format unknown beyond "same schema as practice tabs": accept a Changes-only sheet as well as a full workbook.
- Open (non-blocking): checkpoint 1/2 times, submission deadline, Gemini key availability.

## Plan changes

- 2026-11-28 11:52 IST: Initial plan. Schema → Data + Event and direction locked by Aditya. Added a differential test against the reference tracer (P1) because the practice set has no expected outputs. Evaluation traces 5 changes (one per change type) instead of 4.
