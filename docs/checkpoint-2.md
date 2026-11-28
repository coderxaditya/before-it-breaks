# Checkpoint 2: Before It Breaks (PS-04)

Rubric: core functionality 6 · technical implementation 5 · integration 4 · testing 3 · contribution 2.

## Core functionality (demo order, ~3 min)

> Before the live slot: set `AUTH_DISABLED=true` in `.env` unless you are showing login, so venue Wi-Fi can't block the demo. To show login, keep it `false` and sign in first (open with the sign-in screen, which takes 10 seconds).

1. **Simulate** `S034 Unavailable` (practice CH036). The blast radius lights up hop by hop: three High direct consumers and one Degraded indirect consumer. Click S037 to show its path `S034 → S032 → S037`, the deciding edge L062 (Soft), each rule that fired, and the telemetry on each edge. Point out that the S032 ⇄ S037 cycle is cut.
2. **Simulate** `S060 Auth incompatible` (CH027). One Unknown first-hop edge makes the whole subtree **Uncertain**, even though S052 → S059 is a High edge: the weakest-link rule (R5) in one picture. The plan says _confirm L094 with its owner_.
3. **Simulate** `S052 Auth incompatible` (CH032). The result is empty, and the UI explains why: three consumers, none on Auth.
4. **Benchmark** tab: upload the workbook (or `data/samples/hand-traced-with-key.xlsx`, which scores F1 = 1.000 against a hand-traced key) and export CSV.
5. **Combined release:** add `S006 Unavailable` and `S024 Auth incompatible`, then simulate. S027 is only Degraded under S006 alone, but High in the release because of S024, and it's flagged where the changes compound.
6. **Import codebase** (optional, about 40 s): _Try the sample shop repo_ → 11 services and 16 dependencies found, each with its source line → _Analyze this graph_ → simulate `orders-db Unavailable`: orders, analytics and gateway High, notifications Uncertain.
7. **Evidence** tab: 105 declared edges are confirmed by telemetry and 2 are never observed. 33 Uncertain edges do carry traffic and are worth confirming first.

## Technical implementation

- A pure TypeScript engine (no I/O, clock or randomness, enforced by lint) implements the six workbook rules literally. The traversal is a best-first widest-path search: each component is settled once at its strongest path, so it terminates on cycles and the output doesn't depend on row order.
- Zod validates every boundary: workbook rows, uploaded files, API bodies, and the normalized dataset when it loads.
- The test & mitigation plan (M0–M7) is deterministic. Traffic only orders results and never changes a label.

## Integration

The engine is shared by three front ends: CLI (`pnpm analyze`), API (Express) and web (React). They call the same functions, so they can't disagree. Jury input works the same way through the CLI, the API and an upload in the UI.

## Testing

127 Vitest tests (rules, traversal, cycles, hand traces, a 36-change differential test against an independent Python tracer, an exhaustive all-paths check over all 360 possible changes, the scorer, parsing and export, and the API with Supertest) plus 5 Playwright browser flows. See `docs/evaluation.md`.

## Contribution

Team of five: Aditya Bahuguna (lead: product and rule decisions, review), Prapti Bhandari, Avdhesh Rawat, Komakshi Janwani and Prishita Tanwar; individual roles are in the README. Claude Code was used as a coding agent and is disclosed in the README.
