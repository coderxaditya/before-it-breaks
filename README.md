# Before It Breaks

INNOVEDAM 2026, track **PS-04**: change-impact analysis. Given a proposed change to one component (it becomes unavailable, or ships an incompatible contract), this tool shows which other components are exposed, through which dependency paths, with what risk label, and why.

It is a **simulation of risk exposure** over synthetic data (rule R6). It does **not** predict real outages.

> Status: P0 (setup, ingest, rules locked). Engine, API, CLI and UI follow; see `plan.md` and `progress.md`.

## Setup

Requires Node ≥ 24 and pnpm.

```bash
pnpm install
pnpm ingest        # data/raw/PS04_Before_It_Breaks.xlsx -> data/normalized/dataset.json (validated)
pnpm typecheck
pnpm lint
pnpm test
```

## Repository

```
packages/engine   pure TS domain model + (P1) traversal, risk rules, explanations, scorer
packages/data     SheetJS workbook reading + Zod validation
scripts/          ingest-xlsx.ts (and later the jury batch CLI)
data/raw          released participant pack (synthetic)
data/normalized   generated, validated JSON
docs/             data-notes, architecture, checkpoint-1, evaluation
```

## Rules implemented (from the workbook's Rules sheet)

| Rule | Text                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------- |
| R1   | Dependency direction: consumer relies on provider; impact traverses provider to consumer.                           |
| R2   | Unavailable affects all first-hop contract types. Incompatible affects matching type only (API, Data, Event, Auth). |
| R3   | After first hop, all downstream contract types may be exposed.                                                      |
| R4   | Hard confirmed/observed = High; Unknown or Inferred = Uncertain; Soft confirmed/observed = Degraded.                |
| R5   | Path risk is weakest link; strongest path wins; root High. Cycles must terminate.                                   |
| R6   | Outputs are simulated risk exposure, not real outage predictions.                                                   |

**Direction convention:** a Dependencies row `consumer_id → provider_id` means the consumer relies on the provider. A change to X propagates to X's consumers, then to their consumers, and so on.

## Assumptions

The Rules sheet leaves a few things open. Each choice below is one setting in the engine, so it can be flipped quickly.

1. **`Schema incompatible` exposes first-hop `Data` and `Event` edges.** R2 names API, Data, Event and Auth as matchable contract types, and no edge has a `Schema` contract type. Schema changes typically break both data consumers and event consumers, because event payloads have schemas too. The dataset also injects its conditions deliberately; mapping Schema to Data alone would make two of the five practice Schema changes (CH017, CH021) empty even though their component has exposed Event consumers.
2. **Severity order for R5 is High > Degraded > Uncertain.** "Weakest link" means that any Uncertain edge on a path makes the path Uncertain.
3. **"root High" seeds the path.** The changed component is the root, with risk High. Each path's risk is the weakest of High and its edges. The changed component itself is **not** listed among the affected components (a flag can include it).
4. **No depth limit.** Traversal terminates because a path never revisits a component and a component is only re-expanded when its risk improves.
5. **`Data incompatible` is accepted** even though the practice changes never use it, because R2 lists Data as a matchable type. It exposes first-hop `Data` edges.
6. **Telemetry and `urgency` don't change risk labels.** No rule mentions them. Telemetry is used as evidence (observed call volume, error statuses) and for ordering only.

## Disclosure

Third-party libraries: TypeScript, Zod, SheetJS (`xlsx`, from the official SheetJS CDN), Vitest, tsx, ESLint, typescript-eslint, Prettier. More are added as they come in.

AI-assisted development: this project is built with **Claude Code** (Anthropic) as a coding agent, directed and reviewed by Aditya Bahuguna.

Data: only the released INNOVEDAM 2026 participant pack (synthetic).
