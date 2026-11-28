# Evaluation

> Status: **P0**. This file holds hand-traced practice changes that the engine must reproduce. Metrics, normal/failure scenarios and limitations are added in P5.

## Hand-traced practice changes

These are traced by hand from `PS04_Before_It_Breaks.xlsx` using the rules exactly as written (see `docs/data-notes.md`). They were cross-checked against a small independent reference tracer (Python, written separately from the TypeScript engine). In P1 each of them becomes an engine test.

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
