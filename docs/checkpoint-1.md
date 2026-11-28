# Checkpoint 1: Before It Breaks (PS-04)

Rubric: problem understanding 3 · approach 3 · architecture 2 · feasibility 2.

## 1. Problem understanding

An engineer wants to change one component of a 60-service system: make it **unavailable**, or ship an **incompatible API / Data / Event / Auth / Schema** contract. Before deploying, they need to know which other components are exposed, through which dependency paths, and how confident that assessment is.

What makes it hard (all of it present in the released data):

- **Direction.** Edges are `consumer → provider`. Impact travels the _other_ way, from provider to consumer (rule R1). Getting this backwards silently breaks every answer.
- **Contract matching.** An incompatible Event contract only hurts consumers of that contract at the first hop (R2). After that, anything can propagate (R3).
- **Uncertainty.** 12 edges have _Unknown_ strength and 24 are only _Inferred_. These must be reported as **Uncertain**, not guessed as safe or broken (R4).
- **Indirect impact and cycles.** Risk weakens along a path (weakest link) and the strongest path wins (R5). The released graph **contains cycles**, so traversal must terminate.
- **Scope.** This is a **simulation of risk exposure**, not outage prediction (R6). We never claim a component _will_ fail.

How we're scored: the jury runs unseen changes and compares our **(component, risk)** pairs with a hidden key using F1 (an empty prediction against an empty key counts as correct). They also inspect our paths and check that cycles terminate.

## 2. Approach

1. **Implement the workbook's six rules literally** in a pure, deterministic TypeScript engine. Every rule maps to code and to a test. AI never decides a risk label.
2. **Lock the interpretation choices** and document each one (`docs/data-notes.md`, README "Assumptions"): Schema → Data + Event, severity order High > Degraded > Uncertain, the root is not listed in the output.
3. **Algorithm:** filter first-hop edges by R2, then run a best-path search over consumers. Each component keeps its strongest path risk, where a path's risk is its weakest edge. A component is re-expanded only when its risk improves, and paths never revisit a node. That guarantees termination on cycles, and the result is the same regardless of edge order.
4. **Explain every result:** the risk label, direct vs indirect, the path(s), the rule that decided it, and the evidence (declared strength/evidence plus telemetry: observed call volume and error statuses).
5. **Benchmark mode as a feature:** upload the jury's input sheet (same schema), get a results table, export CSV/XLSX/JSON. The same code runs from a CLI.
6. **Validation:** a hand-built scorer (precision/recall/F1 over pairs, both-empty = 1). The practice set has no answer key, so correctness is shown with hand traces (`docs/evaluation.md`), rule-by-rule unit tests, and a cross-check against an independently written reference tracer.

## 3. Architecture

```
PS04 .xlsx ──► packages/data (SheetJS read + Zod validation + referential checks)
                    │
                    ▼
             packages/engine  (pure TS: graph, R1–R5 traversal, explanations, scorer, mitigations)
             ▲        ▲        ▲
   apps/api (Express) │   scripts/ CLI (jury batch → CSV/XLSX/JSON)
        ▲             │
   apps/web (React + React Flow + elkjs): graph explorer, change simulator, benchmark mode, telemetry insights
```

The UI, CLI and tests all call the same engine, so they can't disagree. The data is 60 nodes and 107 edges, which fits in memory; there's no database, queue or container. See `docs/architecture.md`.

## 4. Feasibility

- **Already done (P0):** the workbook ingests and validates (60 / 107 / 600 / 36 / 6 rows, matching the Readme). Every rule ambiguity was found and resolved before writing traversal code. Five practice changes have been hand-traced. Typecheck, lint and tests pass.
- **Small core:** the traversal plus rules is about 150 lines of TypeScript, and the scorer is about 30.
- **Risks and mitigations:** if an interpretation choice is wrong, it's one config value to flip (Schema mapping, include-root flag). The UI comes only after benchmark mode works end to end (CLI first).
- **Team:** Aditya Bahuguna (lead), Prapti Bhandari, Avdhesh Rawat, Komakshi Janwani, Prishita Tanwar. Local demo.
