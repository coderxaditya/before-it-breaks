# Architecture

## Components

```mermaid
flowchart LR
  X[(PS04 .xlsx<br/>or jury input)] --> D[packages/data<br/>SheetJS read<br/>Zod row schemas<br/>referential checks]
  D --> N[(data/normalized/<br/>dataset.json)]
  N --> E[packages/engine<br/>pure TS]
  D --> E
  E --> API[apps/api<br/>Express]
  E --> CLI[scripts/analyze-cli<br/>batch → CSV/XLSX/JSON]
  API --> WEB[apps/web<br/>React · React Flow · elkjs]
```

| Part                     | Responsibility                                                                                                                              | I/O?                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `packages/engine`        | Domain model (Zod schemas, exact workbook enums), referential validation; P1 adds graph, R1–R5 traversal, explanations, scorer, mitigations | **none**. Lint forbids fs/net, `Math.random`, `Date.now` |
| `packages/data`          | Read `.xlsx`/`.csv` into rows, map workbook columns to model fields, validate, and report every problem with sheet + row                    | file buffers only                                        |
| `scripts/ingest-xlsx.ts` | Raw workbook → `data/normalized/dataset.json`                                                                                               | fs                                                       |
| `apps/api` (P2)          | Thin HTTP layer: `/api/health`, `/api/graph`, `/api/analyze`, `/api/benchmark`, `/api/telemetry-insights`                                   | HTTP                                                     |
| `apps/web` (P3)          | Graph explorer, change simulator, benchmark mode, telemetry insights                                                                        | browser                                                  |

## Data model

- `Component { id, name, domain, type, criticality, version, owner }`
- `Dependency { id, consumerId, providerId, contractType: API|Data|Event|Auth, strength: Hard|Soft|Unknown, evidence: Confirmed|Observed|Inferred }`
- `TelemetryObservation { id, timestamp, consumerId, providerId, calls, status: OK|Timeout|Retry, latencyMs }`
- `ChangeRequest { id, componentId, changeType: Unavailable | <API|Data|Event|Auth|Schema> incompatible, description?, urgency? }`
- `ImpactResult` (P1) `{ componentId, risk: High|Degraded|Uncertain, depth, paths, rule, evidence }`

## Direction convention (locked)

The edge `consumerId → providerId` means "the consumer relies on the provider" (R1). A change to X is propagated along **reverse** edges: X → each consumer of X → each of their consumers, and so on.

## Codebase discovery

`packages/discovery` turns a zipped repository into a `Dataset`: `readZip` (in memory, guarded) → `discover` (services from compose and manifest folders; dependencies from compose `depends_on` and env URLs, code that uses those env vars or service URLs, and producer/consumer topics) → merge into one edge per (consumer, provider, contract) with the strongest evidence and a strength from the code (Soft if the call survives failure). Output is validated by the engine's schemas and referential checks, so the engine is unchanged. The web app runs the engine in the browser on an imported graph (`apps/web/src/graphSource.ts`); the hackathon graph keeps using the API.

## Authentication

Supabase Auth (email + password). The browser signs in with `supabase-js` and sends the access token as a Bearer token; the API verifies it with `getClaims` in a middleware (`apps/api/src/auth.ts`) before every route except `/api/health`. The verifier is injected into `createApp`, so tests use a fake one and never call Supabase. `AUTH_DISABLED=true` removes the middleware and the login screen for offline demos; without it the API refuses to start unless the Supabase keys are set. Users live in Supabase; the app stores nothing about them.

## Why no database / queue / container

60 components and 107 edges fit in memory. The data is read-only at runtime, so a database would add failure modes and no capability. The engine is the product; everything else is a thin shell around it.
