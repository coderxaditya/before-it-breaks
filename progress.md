# Progress

## Status at a glance

- **Phase:** P0–P5 complete. P6 deferred by Aditya (2026-11-28): revisit only with a Gemini key and spare hours.
- **Practice-set score:** no official key is released. Engine vs independent reference tracer: **36/36 changes identical (90 pairs, 20 empty)**, so self-consistency F1 = 1.00. Hand traces 6/6 match `docs/evaluation.md`.
- **Works now:** everything in the demo script (`docs/checkpoint-2.md`). `pnpm dev` + `pnpm dev:web`; `pnpm analyze`; 114 Vitest + 4 Playwright pass; typecheck, lint, format clean.
- **Blockers:** none. To try login live: put the Supabase URL and anon key in `.env`. Waiting on the organisers: rule readings, checkpoint times, submission deadline.
- **Next 3 tasks:** Aditya asks the organisers the rule questions and logistics → flip any corrected setting and re-run tests → rehearse the demo

## Decisions confirmed by Aditya (2026-11-28 13:40 IST)

- **Rule readings** (Schema → Data + Event; High > Degraded > Uncertain; root left out of the output): keep until the organisers answer, then flip whatever they correct. Each is one setting: `FIRST_HOP_CONTRACTS` and `RISKS` order in `packages/engine`, and the `includeRoot` option.
- **`Data incompatible`** accepted as a change type: keep (defensive against held-out input).
- **P6** (AI narrative, hosted deploy): not now. The demo stays local, which avoids network risk in the live slot.
- **Event logistics:** Aditya gets the checkpoint times and deadline from the organisers along with the rules answers.

## Decisions needing review

0. **Uploads are sent as the raw request body** (octet-stream / text/csv), not multipart, which avoids a multer dependency. The web app sends `file` directly with fetch.

1. **`Data incompatible` accepted as a change type.** It isn't in the practice sheet, but R2 lists Data as a matchable type, so a held-out change might use it. Rejecting it would crash a valid jury file.
2. **Deterministic tie-break**: equal-risk paths prefer fewer hops, then lexicographic edge ids. Does not affect labels, only which path is shown first.
3. **SheetJS installed from the official CDN tarball (0.20.3)**, not npm (`xlsx@0.18.5` on npm is unmaintained and has published advisories).
4. **Pinned TypeScript ~6.0.3** (typescript-eslint 8 supports < 6.1) and **eslint ~10.15** (10.16.0 was published under 24 hours ago and fails pnpm's minimum-release-age policy).
5. **Self-dependency edges are allowed** at validation time (treated as a cycle the traversal handles) rather than rejected.
6. **`data/normalized/dataset.json` will be committed**, so a fresh clone runs without re-ingesting. It's regenerated with `pnpm ingest`.

## Log

### 2026-11-29 03:00 IST: Vercel deployment config (Aditya: deploy with Vercel Services)

- Done: `vercel.json` with two services (web: Vite build of apps/web; api: Express) and rewrites `/api/(.*)` → api, `/(.*)` → web, per Vercel's Services docs (services beta, read 2026-11-29). Both install from the repo root with `npx pnpm@12.3.4 install --frozen-lockfile`. `apps/api/src/vercel.ts` exports the app (Vercel's Express entry convention); `pnpm --filter @bib/api bundle` (esbuild) makes one self-contained ESM file with the dataset and sample zip embedded, because Vercel does not bundle applications and workspace packages ship as TypeScript source. Node pinned to 24.x per app. Friendlier 413 message for the 4.5 MB hosted body limit. README deploy steps.
- Verified locally: the bundle runs with plain Node in an isolated folder (health, graph, analyze, benchmark CSV/XLSX, sample discovery all 200; refuses to start without config); a fresh copy installs from the lockfile and builds both services with the pinned pnpm. Not verifiable from here: the Vercel build itself (needs the user's Vercel account).
- Tests: 166 Vitest ✓, 17 Playwright ✓.

### 2026-11-29 02:45 IST: Dark mode toggle

- Done: `src/theme/ThemeProvider.tsx` (system default, remembered choice with guarded localStorage, live system changes), header and login toggles, inline script in index.html that applies the theme before React (no flash). index.css redefines the tokens under `:root[data-theme='dark']`: inverted graphite scale, dark-tinted pastel panels, brighter violet and risk colours; new fixed `ink` tokens keep the FAQ band and footer dark in both themes. Graph colours (edges, markers, minimap, node borders, canvas grid) come from per-theme palettes because SVG markers need raw colours; React Flow follows the theme. Remaining fixed reds moved to tokens.
- Verified: screenshots of Home, Simulate, Import, Evidence in dark mode.
- Tests: 166 Vitest ✓, 17 Playwright ✓ (new: system default; toggle + reload persistence + canvas colour).

### 2026-11-29 02:10 IST: New UI from the team's design brief (New_UI/)

- Done: design tokens in `apps/web/src/index.css` (graphite scale, violet, pastel panels, DM Sans display face self-hosted, type scale, card/pill/input radii, field and frame shadows) and component classes (`btn-primary`, `btn-secondary`, `field`, `card`, `chip`, `eyebrow`, `link`). Whole app re-tinted from slate to graphite; capsule buttons, pill fields, 24px cards, capsule badges, pastel/graphite risk banners, graph node chrome, login card, styled file pickers. New Home page: hero with quick-simulate pill, four pastel showcase cards, rules split, graphite FAQ accordion and footer; plain visits land on Home, deep links still open their screen.
- Decisions: the brief is a style reference extracted from another company's site, so its visual language is used but no name or branding (tokens renamed, e.g. violet). Lufga is commercial → documented substitute DM Sans, bundled locally for offline demos. Spacing tokens not imported (they would redefine Tailwind's p-4 etc. to 4px). Risk colours kept semantic (the brief has no red).
- Incident: a repo-wide Prettier run reformatted the untracked New_UI/ files; all four restored to their exact original bytes (verified by size and spot lines) and New_UI/ added to .prettierignore.
- Verified: screenshots of every screen; quick-simulate default fixed (it was disabled while the graph loaded); no horizontal scroll at 390 px on any screen.
- Tests: 166 Vitest ✓, 15 Playwright ✓ (new: Home quick-simulate and tool links).

### 2026-11-29 00:40 IST: Imported-graph view fixes (Aditya's screenshots)

- Problems: no practice-change picker on imported graphs; imported graph unreadably small (a 9-level import chain laid out left-to-right is ~2,100 px wide); zoom-to-fit cut off nodes; duplicate React keys in the review; favicon 404.
- Root causes: practice changes exist only in the workbook; fixed left-to-right layout; the Simulator grid grew taller than the window with the left panel, so the graph pane extended below the screen; React Flow 13 reads a numeric fitView padding as pixels (0.2 → 0 px); the same import statement could be cited twice.
- Fixed: engine `suggestChanges` (riskiest changes by blast radius) shown as "Or try one of the riskiest changes"; layout computed in both directions, closest to the pane's shape wins, handles follow; grid locked to the viewport with scrolling side panels; percentage padding and a one-frame delay before fitting; imports deduplicated per statement; favicon; React Flow attribution shown again.
- Verified on the real PitchkastDashboard repo (17 modules, 64 imports) and CH013/CH036/CH010: every highlighted node inside the pane.
- Tests: 166 Vitest ✓ (engine 93), 14 Playwright ✓ (new: suggestions + blast radius fits on screen).

### 2026-11-28 19:10 IST: Real-repo import fixes (Aditya's screenshots)

- Problems seen: Scan button disabled until a file was picked and the file input looked like plain text; a real repo zip hit the 20 MB cap; the import was lost on tab switch.
- Done: drop zone + "Choose a file…" button, scan starts on choose/drop, phase text, client-side checks; Import stays mounted; graph `.json` can be loaded back. Browser slims zips (≤ 1.5 GB) to source/config files before upload; server cap 100 MB; zip limits split into total entries (300k) and kept source files (5k); lockfiles, `.min.js`, maps, `__MACOSX`, `._*` skipped. New module mode for single applications; nested manifests count as services only in a declared monorepo; placeholder hosts ignored; external-host notes capped.
- Verified: real 567 MB Next.js repo → 1.2 MB upload → module graph (8 modules, 10 imports) in ~1.5 s through browser + API; screenshots of drop zone, review and simulation.
- Tests: 163 Vitest ✓ (discovery 23), 13 Playwright ✓.

### 2026-11-28 17:30 IST: Codebase discovery MVP (zip upload)

- Done: `packages/discovery` (readZip with zip-bomb, file-count, `..` and node_modules guards; discover: compose/manifests → components, compose + env URLs → Confirmed edges, code env/URL use → Inferred edges with Soft/Hard from try/catch fallback or circuit breaker, topics → Event edges, CODEOWNERS owners; merge with sources). Sample repo + zip. `POST /api/discover` (20 MB, application/zip), `/api/discover/sample`, `pnpm discover`. Web Import tab with review/edit/download/analyse; `graphSource.ts` runs the engine in the browser for imported graphs; per-graph layout cache.
- Verified: scanner output equals the hand-traced sample graph (16/16 edges); output passes the workbook's schemas and referential checks; screenshots of review and imported simulation.
- Tests: 156 Vitest ✓ (engine 90, data 19, API 31, discovery 16), 10 Playwright ✓.

### 2026-11-28 16:10 IST: Supabase login/sign-up (requested by Aditya)

- Decision: login with a demo bypass (`AUTH_DISABLED=true`), overriding the brief's "no login" guidance at Aditya's request; keys in a git-ignored root `.env` (`.env.example` committed).
- Done: `apps/api/src/{config,auth}.ts` (Zod-validated env, refuses to start with login on but no keys; Bearer token verified with Supabase `getClaims`; 401/503 problem+json; `/api/health` open and reports auth mode; `/api/me`). Web `src/auth/*` (supabase-js client, session provider, sign-in / create-account screen, confirmation notice, sign-out clears cached data, token attached to every API call and export). Vite reads only the three public variables from the root `.env`.
- Tests: 136 Vitest ✓ (API 27 incl. 9 auth/config), 7 Playwright ✓ (2 login flows against mocked Supabase on a preview build, demo flows run with login disabled).

### 2026-11-28 15:20 IST: Final code review

- Verified: exhaustive all-simple-paths check over all 360 possible changes (60 × 6): 768 pairs, 0 label / depth / direct-flag errors (`scripts/reference/brute_force_check.py`, `data/samples/all-possible-changes.csv`).
- Fixed: `direct` flag (8/360 changes had direct consumers labelled via a stronger 2-hop path, shown as "indirect"; label unchanged, now reported as direct with both reasons; plan M1 uses it). `--expected` now accepts a key-only file. Numeric ids read as text. Ids kept exactly as given; changes matched to the graph case-insensitively; id pattern relaxed. Plan M0 now checks telemetry instead of asserting. Unexpected API errors logged server-side. Download URLs revoked after a tick.
- Tests: 127 Vitest ✓ (engine 90, data 19, API 18).

### 2026-11-28 14:40 IST: Combined release (brief §7 #4, chosen by Aditya)

- Done: `packages/engine/src/release.ts` (each change analysed alone; per component the strongest label, credited to its change; compounding components listed), `POST /api/release` (1–10 changes, duplicates 400, unknown 404), Simulate screen release builder + panel, multiple CHANGE roots on the graph, `?release=` deep link.
- Design: no cross-change path mixing, so every label keeps a single rule-backed path; benchmark output untouched.
- Tests: 122 Vitest ✓ (engine 88, data 16, API 18), 5 Playwright ✓.

### 2026-11-28 14:05 IST: Hardening after push

- Engine frontier is now a binary heap (`packages/engine/src/heap.ts`): 2,000-node graph 1,496 ms → 33 ms per change; all 36 practice changes still identical to the reference tracer.
- GitHub Actions CI (`.github/workflows/ci.yml`): format, typecheck, lint, test, web build on every push to main.
- Phone width (390 px) verified with Playwright: no page-level horizontal scroll; minimap hidden below desktop width.
- Tests: 114 Vitest ✓, 4 Playwright ✓.

### 2026-11-28 13:25 IST: P5 hardening + docs complete

- Done: Playwright E2E (simulate, empty result, benchmark upload + CSV export, bad file); accessible view toggle; `pnpm samples` (hand-traced key → F1 1.000; messy CSV exercising every failure path); README (quick start, benchmark mode, method, disclosure); `docs/evaluation.md` (metrics, normal/failure scenarios, limitations, measured speed); `docs/checkpoint-2.md` (demo script).
- Tests: 114 Vitest ✓, 4 Playwright ✓.

### 2026-11-28 13:05 IST: P3 web + P4 innovation complete

- Done: web app (React Flow + elkjs left-to-right, Motion hop-by-hop reveal, zoom to blast radius, graph/table toggle, empty-result explanation, deep links). Engine `plan.ts`: deterministic actions M0–M6 (contract tests, fallback checks, E2E along hard indirect paths, graceful degradation, confirm uncertain edges with telemetry hints, staged rollout for ≥5 exposed or Tier 0) + owners to notify (M7); test-first ordering = risk → tier → observed traffic (never overrides labels). Telemetry insights screen.
- Verified visually with headless Chrome screenshots (CH036, CH010, CH027 deep links).
- Tests: 112/112 ✓.

### 2026-11-28 12:40 IST: P2 CLI + API complete

- Done: `parseJuryInput` (Changes sheet found by tab name or headers; enum spelling normalized; bad rows skipped with row + column; duplicates; optional own graph, validated strictly; optional Expected key). Exports CSV/XLSX/JSON with formula-injection guard. Express 5 app with helmet, Zod-validated bodies, problem+json errors (400/404/413/415), 5 MB upload cap, graceful shutdown. Telemetry insights (declared+observed 105, declared-only 2, observed-only 0).
- Tests: 103/103 ✓ (15 Supertest).
- Next: P3 web.

### 2026-11-28 12:20 IST: P1 engine complete

- Done: `rules.ts` (R2 table incl. Schema → Data + Event, R4, R5 order), `graph.ts` (consumer index sorted by edge id, telemetry per edge), `analyze.ts` (best-first widest-path search; each node settled once, root never re-entered → cycles terminate; explanations with path, deciding edge, reasons, telemetry), `score.ts`. Python reference tracer (`scripts/reference/trace_reference.py`, different algorithm) → `packages/engine/test/fixtures/practice-reference.json`.
- Tests: 79/79 ✓ (rules, direction, R2/R3, weakest/strongest, 3 cycle shapes incl. 12-node complete graph, include-root, unknown id, order-independence, 6 hand traces, 36 differential, explainability invariants, scorer).
- Next: P2 CLI.

### 2026-11-28 11:52 IST: P0 setup complete

- Done: repo at `~/before-it-breaks`; pack downloaded and unzipped; gate check with ambiguities resolved (Schema → Data + Event, High > Degraded > Uncertain, root excluded, direction locked). Workspace + tooling; engine model; data package; ingest; tests; docs (data-notes, architecture, checkpoint-1, evaluation with 5 hand traces); README Assumptions; plan.md.
- Files: `package.json`, `pnpm-workspace.yaml`, `tsconfig*.json`, `eslint.config.js`, `vitest.config.ts`, `packages/engine/**`, `packages/data/**`, `scripts/ingest-xlsx.ts`, `data/normalized/dataset.json`, `docs/*.md`, `README.md`, `plan.md`, `progress.md`
- Tests: typecheck ✓, lint ✓, vitest 9/9 ✓
- Next: Aditya reviews and commits; then P1 `rules.ts`.
