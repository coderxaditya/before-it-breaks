# Technical defence: Q&A cheat sheet

Short answers, each pointing to where the proof lives in the repo. Practise saying them aloud. The 8-minute demo script is in `docs/checkpoint-2.md`.

## The 30-second pitch

> Before an engineer changes a service, our tool shows which other services are exposed, how badly, and why. It builds a map of who depends on whom, follows the damage outward from the changed service using the workbook's six rules exactly, and explains every label with a path and the rule that set it. Then it tells you what to test first. It is a deterministic engine with no guessing, and it handles the jury's unseen changes in one upload.

## Problem and approach

**What is the problem?**
A change to one service (switching it off, or breaking its API/Data/Event/Auth/Schema contract) can break services that depend on it, directly or through a chain. We have to find which ones and label each High, Degraded or Uncertain _before_ the change ships.

**Which way does impact flow?**
From provider to consumer. A Dependencies row "consumer → provider" means the consumer relies on the provider, so a change to the provider hits the consumer (rule R1). This is checked against the column names and the book's Identity → Checkout example. _Proof:_ `docs/data-notes.md`, "Direction check".

**Walk me through one change.** (Use CH036: S034 Unavailable.)

1. First hop: "Unavailable" exposes every contract type, so S032, S038 and S039 are hit (R2).
2. Each of those edges is Hard + Confirmed/Observed, so they are High (R4).
3. Next hop: S037 depends on S032 through a Soft edge, so its path is High → Degraded = **Degraded** (R5, weakest link).
4. S037 → S032 would loop back, so that path stops: the cycle is cut.
   _Proof:_ `docs/evaluation.md` trace 1; `packages/engine/test/practice.test.ts`.

**Why do incompatible changes only hit some consumers?**
R2: an incompatible contract only breaks consumers of _that_ contract at the first hop. In CH003 (S002 Event incompatible), S057 is a **hard** dependent but uses the API contract, so it is not exposed. After the first hop, every contract type carries impact (R3).

**What does "weakest link, strongest path wins" mean?**
A path is only as strong as its weakest edge. If several paths reach a service, we keep the strongest. Example, CH027: one Unknown first-hop edge makes the whole subtree Uncertain, even though S052 → S059 is a High edge.

## Correctness

**There's no answer key. How do you know it's right?**
Three independent checks:

1. Rule-by-rule unit tests on small synthetic graphs.
2. Six practice changes traced by hand from the rule text (`docs/evaluation.md`).
3. A second program, written separately in Python with a different algorithm (`scripts/reference/trace_reference.py`), agrees on **all 36 practice changes (90 pairs)**. A test enforces this.
4. Exhaustive enumeration of every simple path for **every possible change** on the graph (360 changes, 768 pairs) finds zero label errors (`scripts/reference/brute_force_check.py`). The jury's unseen changes run on this graph, so every one of them is already covered.

**How do cycles terminate?**
Each service is settled once, at its strongest path. Path risk can only fall as a path grows, so once a service is settled no later path can beat it. A path also never revisits a service. Tested on a loop back to the root, a loop away from the root, a self-loop, and a 12-node graph where every node connects to every other. _Proof:_ `packages/engine/test/analyze.test.ts`.

**Is the output deterministic?**
Yes. The engine has no I/O, no clock and no randomness, and lint enforces that. Edges are processed in id order, and the search breaks ties deterministically (fewer hops, then edge ids). A test shuffles the input rows and gets identical output.

**Direct or indirect: how do you decide?**
Direct means the component consumes the changed component through an edge the change actually breaks (R2). If a direct consumer is reached more strongly through a longer path, R5 says the stronger path sets the label: we keep the label, still call it direct, and the reasons give both paths. Example: under S005 Unavailable, S003 consumes S005 through soft edge L006 (Degraded), but S005 → S002 → S003 is all hard, so S003 is High and still marked direct.

**How fast is it?**
All 36 practice changes take 0.22 ms in total. A synthetic 2,000-node graph takes 33 ms per change, because the search queue is a binary heap.

## Design choices

**Why no AI or machine learning?**
The data encodes deterministic rules, and the jury scores exact (service, risk) pairs. Code that implements the rules exactly beats a model that approximates them, and it can justify every label. AI never decides a risk.

**Why no database?**
60 services and 107 dependencies fit in memory and never change at runtime. A database would add failure points and no capability.

**Why TypeScript end to end?**
One engine is shared by the CLI, the API and the web app, so they can't disagree. Zod validates every boundary: workbook rows, uploads, API requests, and the stored dataset.

**What does telemetry do?**
It is evidence, not a rule, because no workbook rule mentions it. It shows which dependencies carry real traffic (105 of them), which were never observed (2), and which Uncertain links do carry calls (33, so confirm those first). It orders "test first". It **never** changes a label.

**What does "Uncertain" mean for a user?**
"We cannot tell." The link's strength is Unknown or it was only inferred. The plan names exactly which links to confirm with their owners.

**What if several changes ship together?**
Combined release: each change is analysed with the rules on its own, and every component keeps the strongest label any single change gives it, credited to that change. We don't mix paths across changes, so every label still has one rule-backed path behind it. Components hit by two or more changes are flagged as compounding. Example: S027 is Degraded under S006 Unavailable alone, but High once S024's Auth change ships too. _Proof:_ `packages/engine/test/release.test.ts`.

## Assumptions (be upfront)

| Our reading                                        | Why                                                                         | Change it in                                            |
| -------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------- |
| Schema incompatible exposes Data + Event consumers | No "Schema" contract type exists; schema breaks hit data and event payloads | `FIRST_HOP_CONTRACTS` in `packages/engine/src/rules.ts` |
| Severity order High > Degraded > Uncertain         | Uncertain comes from Unknown/Inferred links, the weakest evidence           | `RISKS` order in `packages/engine/src/model.ts`         |
| The changed service is not listed in the output    | "Root High" seeds the path risk; the jury scores _affected_ components      | `includeRoot` option                                    |
| "Data incompatible" accepted                       | R2 names Data as a matchable type, even though practice never uses it       | `CHANGE_TYPES`                                          |

## Robustness

**What if the jury's file is messy?**
Only a Changes sheet is needed, found by tab name or by headers; CSV works too. Spelling is normalised (`api_incompatible` → `API incompatible`). A bad row is skipped and reported with its row number and column. An unknown service fails only that change. Demo it with `pnpm analyze --input data/samples/messy-input.csv`.

**Security and safety?**
Input is validated with Zod, uploads are capped at 5 MB, errors never include stack traces, helmet sets the security headers, exported cells are protected against spreadsheet formula injection, and the UI never renders uploaded data as HTML.

**Does it only work on the hackathon data?**
No. _Import codebase_ takes a zipped repository and discovers the graph: services from docker-compose or service folders, dependencies from compose `depends_on` and connection URLs (Confirmed), code that calls other services (Inferred), Kafka topics (Event edges) and shared databases. Strength comes from the code: a call inside try/catch with a fallback, or behind a circuit breaker, is Soft. The result is the same JSON format the engine already uses, so the rules and analysis are unchanged. Every edge shows the file and line it came from, and a reviewer can fix it. For a single app (no separate services) it switches to module mode: top-level folders are components and imports between them are dependencies, plus the external SDKs it uses. Large repos are slimmed in the browser first: a real 567 MB zip uploaded as 1.2 MB. Honest limit: static scanning can't see URLs built at runtime, so code-only edges stay Uncertain.

**Is there a login? Why Supabase?**
Yes: email/password sign-up and sign-in through Supabase Auth, a hosted, free-tier auth service, so we don't store passwords ourselves. The API checks the Supabase access token on every request except the health check (401 without one, 503 if Supabase is unreachable). For the live demo, `AUTH_DISABLED=true` turns login off completely, so venue Wi-Fi can't break the demo. The server refuses to start with login enabled but no keys, so it never runs unprotected by accident.

**Testing?**
166 Vitest tests (engine, data parsing, API) and 14 Playwright browser flows. CI runs format, typecheck, lint, tests and the web build on every push.

## Limits and honesty

- **Do you predict outages?** No. This is simulated risk exposure on synthetic data (R6).
- **Limitations:** three rule readings are our own interpretation; there's no answer key before evaluation; results are only as complete as the declared dependencies; telemetry does not upgrade an Uncertain link.
- **What would you do next?** Confirm the rule readings with the organisers; let telemetry propose undeclared links for review; compare two alternative changes side by side.

## Contribution

Team: Aditya Bahuguna (lead: problem analysis, rule-interpretation decisions, product scope, review of all code and docs), Prapti Bhandari, Avdhesh Rawat, Komakshi Janwani and Prishita Tanwar (roles listed in the README). Claude Code (an AI coding agent) wrote code, tests and docs under the team's direction, and the README discloses this. Each member should be ready to explain their own part. The running app uses no AI.

## Questions to ask the organisers (send before Checkpoint 1)

1. "Schema incompatible": no dependency has contract type Schema. Which first-hop contracts does it break? We assume Data and Event.
2. Rule R5 "weakest link": is the severity order High > Degraded > Uncertain?
3. Rule R5 "root High": should the changed component itself appear in the output as a (component, High) pair?
4. Held-out input: only a Changes sheet, or Components/Dependencies too?
5. Timings for Checkpoint 1, Checkpoint 2 and the final deadline, and how to submit the repo (public link or added collaborators)?
