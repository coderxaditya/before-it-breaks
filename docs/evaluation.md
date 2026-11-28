# Evaluation

How we know the engine is right, how it behaves on bad input, and where it stops.

## Metrics

**Why there's no "practice F1":** the released workbook has no expected outputs, so a real F1 against the jury's key can't be measured before evaluation. Correctness is established four independent ways instead:

| Check                        | What it shows                                                                                                                                                                                | Result                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Rule unit tests              | Each of R1–R5 in isolation, on synthetic graphs (direction, first-hop filtering, weakest link, strongest path, 3 cycle shapes including a 12-node complete graph, order independence)        | all pass                                             |
| Hand traces (below)          | 6 practice changes traced by hand, step by step, from the rule text                                                                                                                          | 6 / 6 match                                          |
| Independent reference tracer | `scripts/reference/trace_reference.py`, written separately in Python with a different algorithm (label-correcting relaxation instead of best-first search), run over all 36 practice changes | **36 / 36 identical (90 pairs)**; enforced by a test |
| Scorer on a hand-built key   | `data/samples/hand-traced-with-key.xlsx` (key from the hand traces, not from the engine)                                                                                                     | pair F1 = 1.000, component F1 = 1.000                |

**Practice-set output** (36 changes, 90 exposed pairs: 14 High, 39 Degraded, 37 Uncertain; 20 changes have an empty result):

| Change type         | Changes | Pairs | Empty |
| ------------------- | ------- | ----- | ----- |
| Unavailable         | 6       | 27    | 3     |
| API incompatible    | 7       | 2     | 5     |
| Event incompatible  | 10      | 37    | 4     |
| Auth incompatible   | 8       | 12    | 6     |
| Schema incompatible | 5       | 12    | 2     |

**Scoring we implement** (`packages/engine/src/score.ts`): precision, recall and F1 = 2PR/(P+R) over (component, risk) pairs, with an empty prediction against an empty key scoring 1. We report it pooled over all pairs (micro), averaged per change (macro), and on components only (a diagnostic that separates "wrong set" from "wrong label").

**Speed** (Apple Silicon laptop, Node 26): all 36 practice changes in **0.22 ms** total. On synthetic graphs: 500 nodes / 1,500 edges in 6 ms per change, 2,000 nodes / 6,000 edges in **33 ms**. The search frontier is a binary heap, so a change costs O(E log E); before that change, re-sorting the frontier at every step took 1.5 s at 2,000 nodes.

**Tests:** 166 Vitest tests (engine 93, data 19, API 31, discovery 23) plus 15 Playwright browser flows. Typecheck and lint run with zero warnings.

## Normal scenarios

| Scenario                                                        | Where                          | Expected behaviour (verified by)                                                                        |
| --------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Unavailable provider with hard and soft dependents, and a cycle | CH036                          | 3 High direct, 1 Degraded indirect; S032⇄S037 cycle cut (engine test, E2E)                              |
| Incompatible contract that only some consumers use              | CH003, CH026                   | only matching-contract consumers exposed; a hard API dependent of an Event change is not (engine tests) |
| Unknown first-hop edge pulls a whole subtree to Uncertain       | CH027                          | S052, S057, S058, S059 all Uncertain even though S052→S059 is a High edge (engine test)                 |
| Wide blast radius                                               | CH013 (22 exposed)             | staged-rollout action M6, several owners to notify (plan test)                                          |
| Batch of held-out changes                                       | Benchmark tab / `pnpm analyze` | per-change table plus CSV/XLSX/JSON export (API test, E2E)                                              |

## Failure scenarios

| Input                                                                       | Behaviour (verified by)                                                                                     |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Change on a component with no consumers                                     | empty result, explained as "no consumers" (engine, E2E)                                                     |
| Consumers exist but none use the broken contract                            | empty result listing each consumer's contract (CH032; E2E)                                                  |
| Unknown component id in a batch                                             | that change gets `status: error`; the rest still run (API test, CLI)                                        |
| Unknown change type, duplicate change id                                    | row skipped and reported with row number and column (data tests, `data/samples/messy-input.csv`)            |
| Lower case, extra spaces, `api_incompatible`                                | normalized to the workbook spelling (data test)                                                             |
| File with no Changes sheet, or not a spreadsheet                            | 400 problem+json listing the problems; UI shows them (API test, E2E)                                        |
| Upload over 5 MB                                                            | 413 (API test)                                                                                              |
| Wrong content type, malformed JSON                                          | 415 / 400, no stack traces (API tests)                                                                      |
| Uploaded graph with dangling edge endpoints or bad enums                    | rejected as a whole, because a broken graph would make every answer wrong (data tests)                      |
| Request without a session, or with an invalid/expired token (login enabled) | 401 problem+json; Supabase unreachable → 503; health check stays open (API tests, E2E with mocked Supabase) |
| Cell text starting with `=`, `+`, `-`, `@` in exports                       | prefixed so spreadsheet apps keep it as text (data test)                                                    |
| Graph cycles, self-loops, a complete graph                                  | terminate, and every path is simple (engine tests)                                                          |

## Codebase discovery (sample repository)

The sample `data/samples/shop-microservices` was traced by hand before the scanner was written: 11 components and 16 dependencies, with the expected contract, strength and evidence for each. The scanner reproduces all 16 exactly (`packages/discovery/test/discover.test.ts`), including the soft `orders → inventory` call (try/catch with a cached fallback), the hard `orders → payments` call (a failed charge throws), the Kafka topic edges and the shared `orders-db`. It also flags the external payment provider instead of inventing a component. Zip safety is tested: wrapper-folder stripping, `node_modules`/`.git`/`..` skipped, zip bomb and file-count limits refused, non-zip input rejected.

**Real-world run.** A real 567 MB Next.js repository zip (64,145 entries, mostly `node_modules` and `.git`) was slimmed in the browser to a 1.2 MB upload of 404 source files and scanned end to end in about 1.5 s. Being a single application, it ran in module mode: 8 modules, 10 import dependencies; an API change to `lib` exposes 5 modules, all High. Two defects found on it were fixed: macOS `__MACOSX/` entries (they also broke wrapper-folder detection) and nested tooling `package.json` files being mistaken for services (now only counted in a declared monorepo).

## Limitations

- **Discovery is heuristic.** Static scanning misses dependencies built at runtime (dynamic URLs, service registries) and guesses strength from code shape. Code-only edges are therefore marked Inferred, which the rules label Uncertain, and the review step lets a person correct them. Imported graphs have no telemetry.

- **Interpretation risk.** Three rule readings are our choice (README "Assumptions"): Schema → Data + Event, severity order High > Degraded > Uncertain, and the changed component left out of the output. If the jury's key reads them differently, those pairs will miss. Each is a single setting (`FIRST_HOP_CONTRACTS`, `RISKS` order, `includeRoot`).
- **No answer key before evaluation.** Agreement with the reference tracer proves the code matches _our reading_ of the rules, not that the reading is the jury's.
- **Telemetry is evidence only.** No rule uses it, so it never changes a label. It flags 33 Uncertain edges that do carry traffic, but it doesn't upgrade them.
- **Simulation, not prediction (R6).** Labels describe exposure through declared dependencies of synthetic data, not real outage likelihood.
- **Scale.** Fine for thousands of nodes (33 ms at 2,000). Each candidate copies its path (a short array), so very deep graphs would use more memory than storing parent pointers would.
- **Hop-count ties.** The search settles each component at its strongest path and prefers fewer hops among the candidates it compares; on unusual graphs a longer equal-risk path could be shown. Labels are never affected. On the released graph the exhaustive check confirms every reported path is the shortest at its risk.
- **Direct vs indirect.** A component is `direct` when it consumes the changed component through an exposed first-hop edge. In 8 of the 360 possible changes, a direct consumer's label comes from a stronger 2-hop path; it is reported as direct, with the label's path and both reasons.
- **Alternate paths** are capped at 3 per component and only include paths found before the component was settled.

## Hand-traced practice changes

These are traced by hand from `PS04_Before_It_Breaks.xlsx` using the rules exactly as written (see `docs/data-notes.md`). They were cross-checked against a small independent reference tracer (Python, written separately from the TypeScript engine). Each is an engine test in `packages/engine/test/practice.test.ts`.

Five traces cover every change type, not just four. They include a **cycle** (CH036) and an **empty result** (CH032).

### Rules in play

- **R1**: an edge `consumer → provider` means the consumer relies on the provider. Impact moves **provider → consumer**.
- **R2, first hop only**: `Unavailable` exposes every first-hop contract type. `<X> incompatible` exposes only first-hop edges whose `contract_type` is X. `Schema incompatible` exposes **Data and Event** edges (our locked assumption).
- **R3**: after the first hop, every contract type can carry impact.
- **R4, edge risk**: Hard + Confirmed/Observed = **High**; Soft + Confirmed/Observed = **Degraded**; Unknown strength **or** Inferred evidence = **Uncertain**.
- **R5**: a path's risk is its weakest edge (High > Degraded > Uncertain), starting from **High** at the root. A component's risk is its strongest path. Paths never revisit a component, so cycles terminate. The changed component itself is **not** listed in the output.

Notation: `L058 S032 ← S034 [Data, Hard, Observed] = High` means edge L058 (S032 consumes S034), with its contract type, strength and evidence, gives an edge risk of High.

---

### 1. CH036: S034 `Unavailable` (contains a cycle)

**Hop 1 (R2: Unavailable, so every contract type passes)**

| Edge | Consumer ← provider | Contract, strength, evidence | R4 edge risk | Path risk (R5)             |
| ---- | ------------------- | ---------------------------- | ------------ | -------------------------- |
| L058 | S032 ← S034         | Data, Hard, Observed         | High         | min(High, High) = **High** |
| L066 | S038 ← S034         | Auth, Hard, Confirmed        | High         | **High**                   |
| L070 | S039 ← S034         | Event, Hard, Confirmed       | High         | **High**                   |

**Hop 2 (R3: any contract type)**

| From | Edge | Consumer | Edge risk                 | Path               | Path risk                          | Effect                               |
| ---- | ---- | -------- | ------------------------- | ------------------ | ---------------------------------- | ------------------------------------ |
| S032 | L062 | S037     | Soft, Observed → Degraded | S034 → S032 → S037 | min(High, Degraded) = **Degraded** | new: S037 = Degraded                 |
| S032 | L068 | S038     | Hard, Observed → High     | S034 → S032 → S038 | High                               | S038 already High (direct path kept) |

**Hop 3**

| From | Edge | Consumer | Edge risk                  | Path                          | Path risk                            | Effect                                                               |
| ---- | ---- | -------- | -------------------------- | ----------------------------- | ------------------------------------ | -------------------------------------------------------------------- |
| S037 | L056 | S032     | Hard, Inferred → Uncertain | S034 → S032 → S037 → **S032** | —                                    | **cycle**: S032 is already on this path, so the path stops here (R5) |
| S037 | L067 | S038     | Hard, Observed → High      | S034 → S032 → S037 → S038     | min(High, Degraded, High) = Degraded | weaker than S038's High, so ignored ("strongest path wins")          |

S038 and S039 have no consumers, so traversal ends.

**Expected result**

| Component | Risk     | Depth        | Path               | Deciding rule                                                                  |
| --------- | -------- | ------------ | ------------------ | ------------------------------------------------------------------------------ |
| S032      | High     | direct       | S034 → S032        | R4 Hard+Observed                                                               |
| S038      | High     | direct       | S034 → S038        | R4 Hard+Confirmed; the 2-hop path is also High, the direct path is shown first |
| S039      | High     | direct       | S034 → S039        | R4 Hard+Confirmed                                                              |
| S037      | Degraded | indirect (2) | S034 → S032 → S037 | R5 weakest link = L062 Soft                                                    |

The S032 ⇄ S037 cycle (L062 / L056) is visited once and cut.

---

### 2. CH003: S002 `Event incompatible` (R2 filtering)

**Hop 1 (R2: only `Event` edges pass)**

| Edge | Consumer ← provider | Contract, strength, evidence | Passes R2?        | Edge risk |
| ---- | ------------------- | ---------------------------- | ----------------- | --------- |
| L003 | S001 ← S002         | Data, Soft, Confirmed        | no (Data ≠ Event) | —         |
| L007 | S003 ← S002         | Event, Hard, Observed        | **yes**           | High      |
| L102 | S057 ← S002         | API, Hard, Observed          | no (API ≠ Event)  | —         |

S003 has no consumers.

**Expected result:** `S003 High` (direct, path S002 → S003).

S057 is a **hard** dependent of S002 but is **not** exposed, because an incompatible Event contract doesn't touch an API dependency.

---

### 3. CH007: S002 `Schema incompatible` (Schema → Data + Event)

Same component and edges as CH003. Only the R2 filter changes.

| Edge | Consumer | Contract              | Passes R2 (Data or Event)? | Edge risk → path risk |
| ---- | -------- | --------------------- | -------------------------- | --------------------- |
| L003 | S001     | Data, Soft, Confirmed | **yes**                    | Degraded              |
| L007 | S003     | Event, Hard, Observed | **yes**                    | High                  |
| L102 | S057     | API, Hard, Observed   | no                         | —                     |

Neither S001 nor S003 has consumers.

**Expected result:** `S003 High` (direct), `S001 Degraded` (direct).

Under the rejected Schema → Data mapping, the result would be only `S001 Degraded`.

---

### 4. CH026: S060 `API incompatible` (a first-hop filter prunes a whole subtree)

**Hop 1 (R2: only `API` edges pass)**

| Edge | Consumer | Contract, strength, evidence | Passes R2? | Edge risk |
| ---- | -------- | ---------------------------- | ---------- | --------- |
| L092 | S051     | API, Hard, Observed          | **yes**    | High      |
| L094 | S052     | Auth, Unknown, Confirmed     | no         | —         |

S051 has no consumers. S052 is never entered, so its consumers (S057 via L101, S058 via L104, S059 via L106) stay unexposed.

**Expected result:** `S051 High` (direct).

**Contrast with CH027** (S060 `Auth incompatible`). There L094 passes, and S052 = Uncertain (strength Unknown). R3 then exposes every type downstream, and the weakest link pulls everything below to Uncertain: S057 = min(Uncertain, Hard+Inferred → Uncertain), S058 = min(Uncertain, Soft+Observed → Degraded) = **Uncertain**, S059 = min(Uncertain, Hard+Confirmed → High) = **Uncertain**.

---

### 5. CH032: S052 `Auth incompatible` (empty result)

**Hop 1 (R2: only `Auth` edges pass)**

| Edge | Consumer | Contract | Passes R2? |
| ---- | -------- | -------- | ---------- |
| L101 | S057     | API      | no         |
| L104 | S058     | Data     | no         |
| L106 | S059     | Event    | no         |

**Expected result:** empty. S052 has three consumers, but none of them consumes its Auth contract. Under the benchmark's scoring, an empty prediction against an empty key scores 1.0.

(14 of the 36 practice changes are empty for a simpler reason: the changed component has no consumers at all, as in CH002/S033.)
