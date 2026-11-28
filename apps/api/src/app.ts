import express, { type Request } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import {
  MAX_WORKBOOK_BYTES,
  RESULT_HEADERS,
  parseJuryInput,
  readSheets,
  toCsv,
  toResultRows,
  toSummaryRows,
  toXlsx,
} from '@bib/data';
import {
  CHANGE_TYPES,
  analyzeChange,
  analyzeRelease,
  buildGraph,
  edgeRisk,
  findDatasetProblems,
  outcomesToPairs,
  pairKey,
  planChange,
  prioritize,
  runBenchmark,
  scoreBatch,
  telemetryInsights,
  type ChangeOutcome,
  type Dataset,
} from '@bib/engine';
import { discover, readZip } from '@bib/discovery';
import { requireAuth, type AuthUser, type VerifyToken } from './auth.js';
import { errorHandler, HttpProblem } from './problem.js';

const analyzeBody = z.object({
  componentId: z.string().trim().toUpperCase(),
  changeType: z.enum(CHANGE_TYPES),
  includeRoot: z.boolean().optional(),
});

const benchmarkJsonBody = z.object({
  changes: z
    .array(
      z.object({
        id: z.string().min(1).optional(),
        componentId: z.string().trim().toUpperCase(),
        changeType: z.enum(CHANGE_TYPES),
      }),
    )
    .min(1)
    .max(1000),
  includeRoot: z.boolean().optional(),
});

const releaseBody = z
  .object({
    changes: z
      .array(
        z.object({
          componentId: z.string().trim().toUpperCase(),
          changeType: z.enum(CHANGE_TYPES),
        }),
      )
      .min(1)
      .max(10),
  })
  .refine(
    (b) =>
      new Set(b.changes.map((c) => `${c.componentId}|${c.changeType}`)).size === b.changes.length,
    { error: 'the same change is listed twice', path: ['changes'] },
  );

/**
 * Zipped repositories: the web app slims them in the browser first (sources only), so uploads are
 * usually a few MB; this cap is for direct API use. Decompressed contents are capped separately.
 */
const MAX_REPO_ZIP_BYTES = 100 * 1024 * 1024;

const formatQuery = z.enum(['json', 'csv', 'xlsx']).default('json');

function validationProblem(error: z.ZodError): HttpProblem {
  return new HttpProblem(
    400,
    'Validation failed',
    'The request does not match the expected shape.',
    {
      problems: error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`),
    },
  );
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw validationProblem(result.error);
  return result.data;
}

const isSpreadsheetUpload = (req: Request) =>
  req.is(['application/octet-stream', 'text/csv', 'application/vnd.*']) !== false;

export interface AppOptions {
  /** Supabase token check; omit to run without login (AUTH_DISABLED, tests). */
  verifyToken?: VerifyToken;
  /** Bundled sample repository zip, served by POST /api/discover/sample for one-click demos. */
  sampleRepoZip?: Uint8Array;
  /** Browser origins allowed to call the API cross-origin (web app hosted elsewhere). */
  corsOrigins?: string[];
}

/** Builds the HTTP app around one dataset. No listen() here, so tests drive it in-process. */
export function createApp(dataset: Dataset, options: AppOptions = {}): express.Express {
  const graph = buildGraph(dataset);
  const insights = telemetryInsights(graph);
  const app = express();

  app.disable('x-powered-by');
  // The web app may be hosted on another origin (Vercel web + Render API). Allow only the exact
  // origins configured; auth is a Bearer header, not cookies, so credentials are not enabled.
  const corsOrigins = new Set(options.corsOrigins ?? []);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: corsOrigins.size > 0 ? 'cross-origin' : 'same-origin' },
    }),
  );
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin !== undefined && corsOrigins.has(origin)) {
      res.vary('Origin');
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });
  app.use(express.json({ limit: '256kb' }));
  app.use(
    express.raw({
      type: ['application/octet-stream', 'text/csv', 'application/vnd.*'],
      limit: MAX_WORKBOOK_BYTES,
    }),
  );

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', auth: options.verifyToken === undefined ? 'disabled' : 'supabase' });
  });

  // Everything below /api/health needs a signed-in user when login is enabled.
  if (options.verifyToken !== undefined) app.use('/api', requireAuth(options.verifyToken));

  app.get('/api/me', (_req, res) => {
    const user = res.locals.user as AuthUser | undefined;
    res.json({ user: user ?? null });
  });

  app.get('/api/graph', (_req, res) => {
    res.json({
      components: dataset.components,
      dependencies: dataset.dependencies.map((d) => ({
        ...d,
        edgeRisk: edgeRisk(d),
        telemetry: graph.telemetryByEdge.get(pairKey(d.consumerId, d.providerId)) ?? null,
      })),
      changes: dataset.changes,
      rules: dataset.rules,
      changeTypes: CHANGE_TYPES,
    });
  });

  app.post('/api/analyze', (req, res) => {
    const body = parse(analyzeBody, req.body);
    const component = graph.components.get(body.componentId);
    if (component === undefined) {
      throw new HttpProblem(404, 'Unknown component', `No component with id ${body.componentId}.`);
    }
    const results = analyzeChange(graph, body, { includeRoot: body.includeRoot ?? false });
    res.json({
      change: { componentId: body.componentId, changeType: body.changeType },
      component,
      results,
      plan: planChange(graph, body, results),
    });
  });

  // Several changes shipped together: per component, the strongest label any one change gives.
  app.post('/api/release', (req, res) => {
    const body = parse(releaseBody, req.body);
    const unknown = body.changes.find((c) => !graph.components.has(c.componentId));
    if (unknown !== undefined) {
      throw new HttpProblem(
        404,
        'Unknown component',
        `No component with id ${unknown.componentId}.`,
      );
    }
    const analysis = analyzeRelease(graph, body.changes);
    const ownersToNotify = [
      ...new Set(
        analysis.results
          .map((r) => graph.components.get(r.componentId)?.owner)
          .filter((o) => o !== undefined),
      ),
    ].sort();
    res.json({ ...analysis, testFirst: prioritize(graph, analysis.results), ownersToNotify });
  });

  app.post('/api/benchmark', (req, res) => {
    const format = parse(formatQuery, req.query.format);
    let outcomes: ChangeOutcome[];
    let meta: Record<string, unknown>;

    if (req.is('application/json') !== false) {
      const body = parse(benchmarkJsonBody, req.body);
      const changes = body.changes.map((c, i) => ({
        ...c,
        id: c.id ?? `C${String(i + 1).padStart(3, '0')}`,
      }));
      outcomes = runBenchmark(graph, changes, { includeRoot: body.includeRoot ?? false });
      meta = { graphSource: 'bundled', skipped: [], score: null };
    } else if (isSpreadsheetUpload(req) && Buffer.isBuffer(req.body)) {
      if (req.body.length === 0) throw new HttpProblem(400, 'Empty upload');
      const input = parseJuryInput(readSheets(new Uint8Array(req.body)), dataset);
      const inputGraph = input.graphSource === 'bundled' ? graph : buildGraph(input.dataset);
      outcomes = runBenchmark(inputGraph, input.changes, {
        includeRoot: req.query.includeRoot === 'true',
      });
      meta = {
        graphSource: input.graphSource,
        skipped: input.skipped,
        score:
          input.expected === null ? null : scoreBatch(outcomesToPairs(outcomes), input.expected),
      };
    } else {
      throw new HttpProblem(
        415,
        'Unsupported media type',
        'Send JSON {changes:[...]} or the spreadsheet file as the request body (application/octet-stream or text/csv).',
      );
    }

    if (format === 'csv') {
      res
        .type('text/csv')
        .attachment('results.csv')
        .send(toCsv(toResultRows(outcomes), RESULT_HEADERS));
      return;
    }
    if (format === 'xlsx') {
      res
        .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .attachment('results.xlsx')
        .send(Buffer.from(toXlsx(outcomes)));
      return;
    }
    res.json({ ...meta, summary: toSummaryRows(outcomes), outcomes });
  });

  // Codebase discovery: a zipped repository in, a graph in the engine's Dataset format out.
  // The zip is read in memory, nothing is written to disk and no uploaded code is executed.
  app.post(
    '/api/discover',
    express.raw({
      type: ['application/zip', 'application/x-zip-compressed'],
      limit: MAX_REPO_ZIP_BYTES,
    }),
    (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new HttpProblem(
          415,
          'Unsupported media type',
          'Send the repository as a .zip file body with content-type application/zip.',
        );
      }
      const { files, skipped } = readZip(new Uint8Array(req.body));
      const result = discover(files);
      const problems = findDatasetProblems(result.dataset);
      if (problems.length > 0) {
        throw new HttpProblem(
          422,
          'Could not build a valid graph',
          'The discovered graph failed validation.',
          { problems },
        );
      }
      res.json({ ...result, skipped });
    },
  );

  app.post('/api/discover/sample', (_req, res) => {
    if (options.sampleRepoZip === undefined)
      throw new HttpProblem(404, 'No sample repository bundled');
    const { files, skipped } = readZip(options.sampleRepoZip);
    res.json({ ...discover(files), skipped });
  });

  app.get('/api/telemetry-insights', (_req, res) => {
    res.json(insights);
  });

  app.use('/api', (_req, _res, next) => {
    next(new HttpProblem(404, 'Not found'));
  });
  app.use(errorHandler);
  return app;
}
