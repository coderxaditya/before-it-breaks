# Before It Breaks

INNOVEDAM 2026, track **PS-04**: change-impact analysis. Given a proposed change to one component (it becomes unavailable, or ships an incompatible contract), this tool shows which other components are exposed, through which dependency paths, with what risk label, and why.

It is a **simulation of risk exposure** over synthetic data (rule R6). It does **not** predict real outages.

## Quick start

Requires Node ≥ 24 and pnpm (Google Chrome only for the optional browser tests).

```bash
pnpm install
cp .env.example .env   # then either add your Supabase keys, or set AUTH_DISABLED=true
pnpm dev               # API on http://localhost:3000 (loads data/normalized/dataset.json)
pnpm dev:web           # web app on http://localhost:5173 (proxies /api to :3000); open it
```

### Login (Supabase)

Users sign up and sign in with email and password through [Supabase Auth](https://supabase.com/docs/guides/auth). One `.env` at the repo root configures both the API and the web app:

| Variable            | Meaning                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------- |
| `SUPABASE_URL`      | Supabase project URL (Settings → API)                                                    |
| `SUPABASE_ANON_KEY` | the project's **anon / public** key. Never use the `service_role` key here               |
| `AUTH_DISABLED`     | `true` runs with no login at all (demo bypass for offline or if Supabase is unreachable) |

- **Web:** signed-out users see the sign-in / create-account screen. After sign-up, Supabase sends a confirmation email (if confirmation is on in the project). The header shows the user's email and a _Sign out_ button. If login is enabled but the keys are missing, the app shows setup instructions instead of failing.
- **API:** every endpoint except `GET /api/health` requires `Authorization: Bearer <Supabase access token>`, verified with Supabase `getClaims` (locally against the project's JWKS for asymmetric signing keys; via the Auth server otherwise). Missing or invalid token → 401, Supabase unreachable → 503, all as problem+json. `GET /api/me` returns the signed-in user.
- **Fail safe:** the API refuses to start if login is enabled but the keys are missing; it never silently runs unprotected. `/api/health` reports `auth: "supabase"` or `"disabled"`.
- Only the three variables above are exposed to the browser (Vite `envPrefix` lists them exactly), so a secret added to `.env` later can't leak into the bundle.

`data/normalized/dataset.json` is committed. Run `pnpm ingest` to rebuild it from `data/raw/PS04_Before_It_Breaks.xlsx`.

### Benchmark mode (held-out jury input)

- **Web:** Benchmark tab → choose the .xlsx/.csv → _Run benchmark_ → _Export CSV / XLSX / JSON_.
- **CLI:**
  ```bash
  pnpm analyze --input <jury.xlsx|.csv> --out results.csv      # or .xlsx / .json
  pnpm analyze --input data/samples/hand-traced-with-key.xlsx  # file has an Expected sheet → prints F1
  pnpm analyze --input jury.xlsx --expected key.csv            # score against a separate key (change_id, component_id, risk)
  ```

The input only needs a `Changes` sheet (`change_id, component_id, change_type`). The tab is found by its name or by its headers, and CSV works too. If the file also contains `Components` and `Dependencies`, its own graph is used instead of the released one. Bad rows are skipped and listed with their row number and column. An unknown component is reported for that change only, and the rest of the batch still runs.

Deep link to a simulation: `http://localhost:5173/?component=S034&change=Unavailable&focus=S037`.

### Import a codebase (discovery)

Instead of the hackathon spreadsheet, the graph can be **discovered from a real repository**:

- **Web:** _Import codebase_ tab → drop a `.zip` of a repo on the drop zone (or click it, or _Try the sample shop repo_); scanning starts immediately → review the discovered graph, correct any edge → _Download graph JSON_ or _Analyze this graph_. The Simulate screen then runs on the imported graph until you click _Back to hackathon data_. A downloaded graph `.json` can be dropped back in later.
- **Big repos:** zips up to 1.5 GB are opened **in the browser**, which keeps only source and config files (no `node_modules`, `.git`, build output, binaries, lockfiles, macOS `__MACOSX`) and uploads those. A real 567 MB Next.js repo became a 1.2 MB upload and was scanned in about 1.5 s.
- **CLI:** `pnpm discover --input repo.zip --out graph.json`
- **API:** `POST /api/discover` (body: the zip, `content-type: application/zip`, max 100 MB).

What is scanned (`packages/discovery`):

| Source                                                                                     | Gives                                                                                                                   |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.yml` services, images                                                      | components; Database / Cache / Queue from the image                                                                     |
| service folders with `package.json`, `requirements.txt`, `go.mod`, `pom.xml`, `Dockerfile` | components without compose                                                                                              |
| compose `depends_on` and connection URLs in `environment`                                  | dependencies, evidence **Confirmed**                                                                                    |
| code reading those env vars or calling `http://<service>`                                  | dependencies, evidence **Inferred**; **Soft** if inside `try/catch` with a fallback or a circuit breaker, else **Hard** |
| Kafka-style topics (`producer.send('x')`, `subscribe`, `KafkaConsumer('x')`)               | consumer → producer **Event** edges                                                                                     |
| `CODEOWNERS`, `package.json` version                                                       | owner, version                                                                                                          |

**Two modes, chosen automatically:**

- **services**: two or more deployable services (docker-compose, or service folders in a declared monorepo: npm/yarn workspaces, pnpm, turbo, nx, lerna, go.work). Uses the table above.
- **modules**: one application (e.g. a Next.js or Django app). Each top-level area (`app/dashboard`, `components/ui`, `lib`) is a component; an **import** between areas is a Confirmed, Hard dependency (a lazy `import()` is Soft), resolving `@/` and tsconfig `paths`, relative paths and Python packages. SDK imports become external components (Supabase, Prisma/Postgres, Redis, Stripe, auth providers, LLM APIs, email…). Criticality comes from fan-in: a module imported by 5+ others is Tier 0.

On the Simulate screen an imported graph has no practice changes, so it offers **its riskiest changes** instead: every component is analysed as Unavailable and ranked by blast radius, plus the incompatible change of the contract most of its consumers use. The graph layout is computed left-to-right and top-to-bottom and the one that best fits the screen is used, so long import chains stay readable.

The output is the engine's own `Dataset` format, validated by the same schemas as the workbook, so analysis is unchanged; imported graphs are analysed by the same engine running in the browser. Every component and edge keeps the file and line it came from. The zip is read **in memory**: no uploaded code is executed or stored, `..` paths and `node_modules` are skipped, and size and file-count limits are checked before decompressing (zip-bomb guard). Calls to hosts outside the repo (e.g. a payment provider) are listed as notes. Type, domain and criticality are guessed from names, so the review step matters.

Sample: `data/samples/shop-microservices/` (7 services, 2 Postgres, Redis, Kafka) and its zip, regenerated by `pnpm samples`.

### Checks

```bash
pnpm typecheck && pnpm lint && pnpm test   # 166 Vitest tests (engine, data, API incl. auth, discovery)
pnpm e2e                                    # 17 Playwright flows in the installed Chrome (login against a mocked Supabase, codebase import)
pnpm format:check
```

## Deploy (Vercel)

One Vercel project, two services (`vercel.json`): `web` (the Vite app, served at `/`) and `api` (Express, served at `/api/*`). Both install from the repo root with the pinned pnpm. The API is bundled by esbuild into one self-contained file (`apps/api/dist/server.mjs`) with the released dataset and the sample repository zip embedded, so the function reads no files at runtime.

1. Push to GitHub, then in Vercel: **Add New → Project →** import the repo; keep **Root Directory `./`** and the **Services** preset (it reads `vercel.json`).
2. **Environment Variables** (all environments):
   - `SUPABASE_URL` and `SUPABASE_ANON_KEY` (login on), or
   - `AUTH_DISABLED` = `true` (no login).
     The API refuses to start without one of the two, so a misconfigured deploy fails loudly.
3. Deploy. Check `https://<project>.vercel.app/api/health`: it reports `auth: "supabase"` or `"disabled"`.
4. With login on: in Supabase → Authentication → URL Configuration, set **Site URL** to the Vercel URL and add it to **Redirect URLs**, so confirmation emails link back to the deployed site.

Hosting limits (Vercel Hobby): request bodies up to 4.5 MB (benchmark files and slimmed repository zips are usually far smaller; the app says so if one is not). Changing an env var needs a redeploy, because the web build embeds the public Supabase settings.

### Alternative: API on Render, web on Vercel

`render.yaml` is a Render Blueprint for the API alone (a long-running Node server, `pnpm --filter @bib/api start`, health check `/api/health`). The web app calls it through `VITE_API_URL`; the API accepts the browser calls only from origins listed in `CORS_ORIGINS`.

1. Render → **New → Blueprint** → pick the repo. Fill in `CORS_ORIGINS` = `https://<project>.vercel.app` (exact origin, no trailing slash; comma-separate several), and either both Supabase keys or `AUTH_DISABLED` = `true`. Leave unused ones empty.
2. Wait for **Live**, then open `https://<api>.onrender.com/api/health`.
3. Vercel → Settings → Environment Variables: `VITE_API_URL` = `https://<api>.onrender.com`, then **redeploy** (Vite embeds it at build time).

Render's free plan sleeps after 15 idle minutes; the first request after that can take up to a minute (the app says so if it times out). Open `/api/health` a minute before a demo.

## Interface

The web app follows the team's design brief (`New_UI/`): graphite type on a white canvas, DM Sans display headings, capsule buttons and pill fields, 24px cards, violet reserved for links and selected states, flat pastel panels (gold, lavender, mist, apricot) and graphite bands for the FAQ and footer. Tokens live in `apps/web/src/index.css` (`@theme`), with small component classes (`btn-primary`, `btn-secondary`, `field`, `card`, `chip`). Risk keeps its meaning: High red, Degraded gold, Uncertain violet; result banners use graphite for High and the pastel panels otherwise. **Dark mode:** the sun/moon button in the header (and on the login screen) switches themes. It follows the system setting until you choose, remembers the choice, and is applied before the app loads, so there is no flash. Dark mode redefines the same tokens under `html[data-theme='dark']`: the graphite scale inverts, the pastel panels become dark tints, violet and the risk colours brighten, and the FAQ/footer bands stay dark. A plain visit opens **Home** (hero with a quick-simulate field, a card per tool, the rules, FAQ); deep links (`?component=`, `?release=`, `?tab=`) open the right screen directly.

## Repository

```
packages/engine   pure TS: model (Zod), rules R2/R4/R5, graph, analyze (traversal + explanations),
                  plan (tests & mitigations), release (combined changes), insights (telemetry), score (F1), benchmark runner
packages/data     SheetJS workbook reading, jury-input parsing, CSV/XLSX export, bundled dataset loader
packages/discovery  codebase zip → dependency graph (compose, folders, env URLs, code calls, topics)
apps/api          Express 5: /api/health, /api/me, /api/graph, /api/analyze, /api/release, /api/benchmark, /api/telemetry-insights, /api/discover; Supabase token check
apps/web          React + React Flow + elkjs + Motion + TanStack Query + supabase-js: Home, login, Simulate, Benchmark, Evidence, Import codebase
scripts/          ingest-xlsx, analyze-cli, discover-cli, make-samples; reference/ (independent Python tracer + exhaustive path check)
e2e/              Playwright browser flows
data/             raw (released workbook), normalized (validated JSON), samples (rehearsal inputs)
docs/             data-notes, architecture, checkpoint-1, checkpoint-2, evaluation
```

Architecture and data model: `docs/architecture.md`. Defence Q&A: `docs/defence-qa.md`. Evaluation, metrics and limitations: `docs/evaluation.md`.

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

## How a change is analysed

1. **First hop (R1, R2):** take every Dependencies row whose `provider_id` is the changed component. Keep all of them for `Unavailable`. For `<X> incompatible`, keep only rows with `contract_type` X (Schema keeps Data and Event).
2. **Edge risk (R4):** if strength is Unknown or evidence is Inferred → Uncertain. Otherwise Hard → High and Soft → Degraded.
3. **Propagation (R3, R5):** a best-first ("widest path") search from the changed component through consumers, following every contract type after the first hop. A path's risk is its weakest edge. Each component is settled once, at its strongest path, so the search terminates on cycles and no reported path repeats a component.
4. **Explain:** for each exposed component, report the risk, direct vs indirect, the path, the edge that decided the label, the rule-by-rule reasons, any equally strong alternate paths, and telemetry for every edge on the path.
5. **Combined release:** several changes analysed together. Each change follows the rules on its own, and a component keeps the strongest label any single change gives it, credited to that change. Components exposed by two or more changes are flagged as compounding. Deep link: `?release=S034:Unavailable;S024:Auth%20incompatible`.
6. **Plan (never changes labels):** deterministic actions M0–M7 (contract tests, fallback checks, end-to-end paths, degradation checks, confirming uncertain links, staged rollout, owners to notify). The test-first order is risk, then criticality tier, then observed traffic.

## Disclosure

**Team and roles:**

| Member           | Role                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------- |
| Aditya Bahuguna  | Team lead: product, scope and rule-interpretation decisions; review of all code and docs |
| Prapti Bhandari  | _to be filled_                                                                           |
| Avdhesh Rawat    | _to be filled_                                                                           |
| Komakshi Janwani | _to be filled_                                                                           |
| Prishita Tanwar  | _to be filled_                                                                           |

**AI-assisted development:** built with **Claude Code** (Anthropic, Claude Opus 5.5) as a coding agent under the team's direction. The agent wrote code, tests and docs, and every rule interpretation was decided by Aditya. The app itself uses **no AI model at runtime**: every risk label comes from the deterministic engine.

**Third-party libraries and services:** Supabase Auth (`@supabase/supabase-js`), fflate (zip), yaml, DM Sans (OFL, self-hosted via `@fontsource-variable/dm-sans`), TypeScript, Zod, SheetJS `xlsx` 0.20.3 (official CDN build), Express 5, helmet, React 19, @xyflow/react (React Flow), elkjs, Motion, TanStack Query, Tailwind CSS 4, Vite, Vitest, Supertest, Playwright, tsx, ESLint + typescript-eslint, Prettier.

**Ideas borrowed (no code reused):** Nx "affected" (changed thing → dependents → highlight the affected subgraph); OpenTelemetry service-graph connector (edges derived from observed calls); Backstage catalog graph (component dependency views); Harness IaC blast-radius view (risk banner, risk-sorted list, graph/table toggle); Collina et al. 2023, _Evaluating the Risk of Changes in a Microservices Architecture_ (traffic-weighted risk, used here only for ordering); MICROSCOPE (ICSE 2025, find impacted interfaces to test first).

**Data:** only the released INNOVEDAM 2026 participant pack (synthetic, fictional). All commits fall inside the event window.
