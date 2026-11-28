# Data notes: `PS04_Before_It_Breaks.xlsx`

Source: `data/raw/INNOVEDAM_2026_Participant_Pack.zip` (released participant data, synthetic). Row counts below exclude the header row and match the Readme tab.

## Sheets

| Sheet        | Rows | Columns                                                                                                     |
| ------------ | ---- | ----------------------------------------------------------------------------------------------------------- |
| Readme       | —    | purpose, data policy, time convention (ISO local, IST), "blanks mean unknown or not applicable", row counts |
| Components   | 60   | `component_id` (S001–S060), `name`, `domain`, `type`, `criticality`, `version`, `owner`                     |
| Dependencies | 107  | `edge_id` (L001–L107), `consumer_id`, `provider_id`, `contract_type`, `strength`, `evidence`                |
| Telemetry    | 600  | `observation_id`, `timestamp`, `consumer_id`, `provider_id`, `calls`, `status`, `latency_ms`                |
| Changes      | 36   | `change_id` (CH001–CH036), `component_id`, `change_type`, `description`, `urgency`                          |
| Rules        | 6    | `rule`, `description` (R1–R6)                                                                               |

## Enums (exact values)

- `domain`: Identity, Commerce, Fulfillment, Billing, Analytics, Platform (10 each)
- `type`: Gateway, API, Worker, Database, Cache, Queue, Adapter, Scheduler, Reporting, Policy (6 each)
- `criticality`: Tier 0 (19), Tier 1 (16), Tier 2 (25)
- `owner`: Team A–F
- `contract_type`: API (43), Auth (22), Data (18), Event (24)
- `strength`: Hard (67), Soft (28), Unknown (12)
- `evidence`: Confirmed (34), Observed (49), Inferred (24)
- Telemetry `status`: OK (199), Timeout (206), Retry (195)
- `change_type`: Unavailable, API incompatible, Event incompatible, Auth incompatible, **Schema incompatible**
- `urgency`: Planned, Emergency

## Rules (verbatim: the complete Rules sheet, cells A1–B7; no hidden columns, comments or defined names)

| Rule | Text                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------- |
| R1   | Dependency direction: consumer relies on provider; impact traverses provider to consumer.                           |
| R2   | Unavailable affects all first-hop contract types. Incompatible affects matching type only (API, Data, Event, Auth). |
| R3   | After first hop, all downstream contract types may be exposed.                                                      |
| R4   | Hard confirmed/observed = High; Unknown or Inferred = Uncertain; Soft confirmed/observed = Degraded.                |
| R5   | Path risk is weakest link; strongest path wins; root High. Cycles must terminate.                                   |
| R6   | Outputs are simulated risk exposure, not real outage predictions.                                                   |

## Direction convention (LOCKED 2026-11-28, Aditya)

Each row is an edge `consumer_id → provider_id`, meaning "the consumer depends on the provider". A change to component X affects the rows where `provider_id = X`, and impact then moves to those rows' `consumer_id`, repeating hop by hop (R1). This matches the book's scenario, where changing Identity exposes Checkout, its consumer.

## Example rows (first 3 of each sheet)

**Changes**: `change_id | component_id | change_type | description | urgency`

```
CH001 | S036 | Unavailable         | Proposed change to S036: Unavailable.         | Planned
CH002 | S033 | API incompatible    | Proposed change to S033: API incompatible.    | Emergency
CH003 | S002 | Event incompatible  | Proposed change to S002: Event incompatible.  | Planned
```

All 36 descriptions follow the template `Proposed change to <component>: <change_type>.`. **The Changes sheet has no contract or interface column.** A change targets a component, and R2 matches on the edge's `contract_type`.

**Dependencies**: `edge_id | consumer_id | provider_id | contract_type | strength | evidence`

```
L001 | S001 | S010 | Event | Hard | Inferred
L002 | S001 | S006 | Data  | Soft | Observed
L003 | S001 | S002 | Data  | Soft | Confirmed
```

**Telemetry**: `observation_id | timestamp | consumer_id | provider_id | calls | status | latency_ms`

```
OBS001 | 2026-10-21 23:36:00 | S047 | S042 | 45  | OK      | 298
OBS002 | 2026-08-08 15:06:00 | S017 | S016 | 170 | OK      | 647
OBS003 | 2026-10-07 15:22:00 | S032 | S037 | 332 | Timeout | 506
```

## Direction check

| Convention                                                   | Changes with zero first-hop edges | Zero after R2 matching (Schema → Data; with Data + Event: 20 / 36) |
| ------------------------------------------------------------ | --------------------------------- | ------------------------------------------------------------------ |
| **Ours** (R1: affected = consumers of the changed component) | 14 / 36                           | 22 / 36                                                            |
| Reversed (affected = providers of the changed component)     | 17 / 36                           | 26 / 36                                                            |

- R1 states the direction explicitly: "consumer relies on provider; impact traverses provider to consumer". The Dependencies columns are named `consumer_id` and `provider_id`.
- The Readme has no worked scenario. The only example is the book's Identity → Checkout diagram, and it agrees with R1.
- Telemetry uses the same `consumer_id`/`provider_id` columns (there are no caller/callee names). All 600 observations line up with a declared edge in the **same orientation** (0 observed pairs are undeclared or reversed). 2 declared edges are never observed. So telemetry agrees with the declared orientation, but it can't independently prove which side initiates the call.

## Schema incompatible: effect of the mapping on the 5 practice changes

| Change | Component | First-hop contract types    | Schema → Data | Schema → Data + Event |
| ------ | --------- | --------------------------- | ------------- | --------------------- |
| CH007  | S002      | Data, Event, API            | S001          | S001, S003            |
| CH017  | S044      | API, Event, Event, API, API | (empty)       | S043, S047            |
| CH021  | S040      | Event ×3                    | (empty)       | S031, S037, S039      |
| CH024  | S046      | API, API                    | (empty)       | (empty)               |
| CH028  | S059      | (no consumers)              | (empty)       | (empty)               |

## Edge risk (R4): every combination in the data

| strength \ evidence | Confirmed     | Observed      | Inferred       |
| ------------------- | ------------- | ------------- | -------------- |
| Hard                | High (21)     | High (29)     | Uncertain (17) |
| Soft                | Degraded (11) | Degraded (13) | Uncertain (4)  |
| Unknown             | Uncertain (2) | Uncertain (7) | Uncertain (3)  |

All 9 combinations are covered. "Unknown **or** Inferred" overrides strength.

## Structural facts (probed)

- **The graph contains cycles** (R5 "cycles must terminate" is a real case, not just a hypothetical one).
- There are no self-loops and no duplicate consumer/provider pairs.
- 14 of the 36 practice changes hit a component with **no consumers**. After R2 contract matching (with Schema → Data + Event, the locked mapping), 20 of 36 have no exposed first hop and so return an empty result (both-empty scores as correct).
- Telemetry: every observed consumer/provider pair is a declared edge (0 observed-only). 2 declared edges are never observed. Telemetry is not mentioned in any rule, so it feeds evidence and explanation only.
- `urgency` is not used by any rule.
- **The practice changes include no expected outputs.** We cannot compute a practice F1 from released data. The scorer will be tested on hand-built fixtures, and the practice set is used for regression snapshots.

## Ambiguities: status

1. **[decided: Schema → Data + Event, single config mapping]** "Schema incompatible" (5 practice changes: CH007, CH017, CH021, CH024, CH028). R2 names API/Data/Event/Auth as matchable types and there is no `Schema` contract type. Schema breaks typically hit both data and event consumers (event payloads have schemas too), and the dataset injects deliberate conditions, so a Schema change that only ever matched Data would make CH017/CH021 empty. Reasoning is also recorded in README "Assumptions".
2. **[decided: High > Degraded > Uncertain]** Severity order for "weakest link / strongest path" (R5). The rules never order High, Degraded and Uncertain. Is it High > Degraded > Uncertain, or High > Uncertain > Degraded?
3. **[decided: exclude root from output; flag kept]** "root High" (R5). Either the changed component itself is listed in the output as High, or the path risk simply starts at High before taking the minimum over edges. This decides whether every non-empty result contains one extra (root, High) pair.
4. **[default]** Max depth. No limit is stated. The default is unbounded, terminated by a visited set.
5. **[decided]** `Data incompatible` is accepted as a change type even though the practice sheet never uses it, because R2 explicitly lists Data as a matchable type and a held-out change may use it. It matches first-hop `Data` edges only.
