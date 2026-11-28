import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';
import { analyzeChange, buildGraph, datasetSchema, findDatasetProblems } from '@bib/engine';
import { discover, readZip, ZipError, type RepoFiles } from '../src/index.js';

const SAMPLE = resolve(import.meta.dirname, '../../../data/samples/shop-microservices');

function readDir(root: string): RepoFiles {
  const files: RepoFiles = new Map();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.set(relative(root, path), readFileSync(path, 'utf8'));
    }
  };
  walk(root);
  return files;
}

const edges = (files: RepoFiles) =>
  discover(files).dataset.dependencies.map(
    (d) => `${d.consumerId}->${d.providerId} ${d.contractType} ${d.strength} ${d.evidence}`,
  );

describe('discover on the sample shop repo', () => {
  const result = discover(readDir(SAMPLE));

  it('finds every service and infrastructure component, classified', () => {
    expect(
      result.dataset.components.map((c) => `${c.id}:${c.type}:${c.domain}:${c.criticality}`),
    ).toEqual([
      'analytics:Reporting:Analytics:Tier 2',
      'auth:API:Identity:Tier 0',
      'cache:Cache:Platform:Tier 1',
      'gateway:Gateway:Platform:Tier 0',
      'inventory:API:Fulfillment:Tier 1',
      'kafka:Queue:Platform:Tier 1',
      'notifications:Worker:Platform:Tier 2',
      'orders:API:Commerce:Tier 1',
      'orders-db:Database:Commerce:Tier 0',
      'payments:API:Billing:Tier 0',
      'users-db:Database:Identity:Tier 0',
    ]);
    expect(result.dataset.components.find((c) => c.id === 'orders')).toMatchObject({
      version: '3.1.0',
      owner: 'team-commerce',
    });
  });

  it('matches the hand-traced dependency graph', () => {
    // Traced by hand from docker-compose.yml and the service code before the scanner existed.
    expect(edges(readDir(SAMPLE))).toEqual([
      'analytics->kafka Event Hard Confirmed',
      'analytics->orders Event Soft Inferred', // consumes topic order-created
      'analytics->orders-db Data Hard Confirmed', // shared database
      'auth->users-db Data Hard Confirmed',
      'gateway->auth Auth Hard Confirmed',
      'gateway->orders API Hard Confirmed',
      'inventory->cache Data Hard Confirmed',
      'notifications->kafka Event Hard Confirmed',
      'notifications->orders Event Soft Inferred',
      'notifications->payments Event Soft Inferred', // consumes payment-captured
      'orders->inventory API Soft Confirmed', // try/catch falls back to a cached level
      'orders->kafka Event Hard Confirmed',
      'orders->orders-db Data Hard Confirmed',
      'orders->payments API Hard Confirmed', // a failed charge throws
      'payments->auth Auth Hard Confirmed',
      'payments->kafka Event Hard Confirmed',
    ]);
  });

  it('cites a source for every edge and reports external calls', () => {
    for (const d of result.dataset.dependencies)
      expect(result.sources[d.id]?.length).toBeGreaterThan(0);
    const softEdge = result.dataset.dependencies.find(
      (d) => d.consumerId === 'orders' && d.providerId === 'inventory',
    );
    expect(result.sources[softEdge?.id ?? '']).toContain(
      'docker-compose › orders.environment.INVENTORY_URL',
    );
    expect(result.warnings).toEqual([
      'external dependency not modelled: api.stripe.example (called from payments)',
    ]);
  });

  it('produces a dataset that passes the same validation as the released workbook', () => {
    expect(datasetSchema.safeParse(result.dataset).success).toBe(true);
    expect(findDatasetProblems(result.dataset)).toEqual([]);
  });

  it('feeds the unchanged engine: taking orders-db down reaches the gateway', () => {
    const results = analyzeChange(buildGraph(result.dataset), {
      componentId: 'orders-db',
      changeType: 'Unavailable',
    });
    expect(results.map((r) => `${r.componentId}:${r.risk}`)).toEqual([
      'analytics:High',
      'orders:High',
      'gateway:High',
      'notifications:Uncertain',
    ]);
  });
});

describe('scanner heuristics', () => {
  it('works without docker-compose: folders with manifests are services, URLs in code are edges', () => {
    const files: RepoFiles = new Map([
      ['services/web/package.json', '{"name":"web","version":"1.0.0"}'],
      ['services/web/index.js', "const r = await fetch('http://catalog-service:3000/items');"],
      ['services/catalog/package.json', '{"name":"catalog"}'],
      ['services/catalog/index.js', 'export const items = [];'],
    ]);
    expect(edges(files)).toEqual(['web->catalog API Hard Inferred']);
  });

  it('Python except with a fallback is Soft; re-raising is Hard', () => {
    const files: RepoFiles = new Map([
      ['a/requirements.txt', ''],
      [
        'a/app.py',
        [
          'def get():',
          '    try:',
          '        return requests.get(os.environ["B_URL"])',
          '    except Exception:',
          '        return None',
        ].join('\n'),
      ],
      ['c/requirements.txt', ''],
      [
        'c/app.py',
        [
          'def get():',
          '    try:',
          '        return requests.get(os.environ["B_URL"])',
          '    except Exception:',
          '        raise',
        ].join('\n'),
      ],
      ['b/requirements.txt', ''],
    ]);
    expect(edges(files)).toEqual(['a->b API Soft Inferred', 'c->b API Hard Inferred']);
  });

  it('a circuit breaker makes the dependency Soft', () => {
    const files: RepoFiles = new Map([
      ['a/package.json', '{}'],
      ['a/x.ts', "const breaker = new CircuitBreaker(() => fetch(process.env.B_URL + '/x'));"],
      ['b/package.json', '{}'],
    ]);
    expect(edges(files)).toEqual(['a->b API Soft Inferred']);
  });

  it('ignores test files', () => {
    const files: RepoFiles = new Map([
      ['a/package.json', '{}'],
      ['a/x.test.ts', "await fetch('http://b:80/')"],
      ['b/package.json', '{}'],
    ]);
    expect(edges(files)).toEqual([]);
  });

  it('returns an empty graph, not an error, for a repo with no services', () => {
    const result = discover(new Map([['README.md', '# hi']]));
    expect(result.dataset.components).toEqual([]);
    expect(findDatasetProblems(result.dataset)).toEqual([]);
  });

  it('reports invalid compose YAML instead of throwing', () => {
    const result = discover(new Map([['docker-compose.yml', 'services: [unclosed']]));
    expect(result.warnings[0]).toMatch(/not valid YAML/);
  });
});

describe('readZip safety', () => {
  const zip = (entries: Zippable) => zipSync(entries);

  it('reads text files and strips a single wrapping folder (GitHub zips)', () => {
    const { files } = readZip(
      zip({ 'repo-main/a/app.py': strToU8('x = 1'), 'repo-main/logo.png': new Uint8Array([1, 2]) }),
    );
    expect([...files.keys()]).toEqual(['a/app.py']);
  });

  it('skips node_modules, .git and parent-directory paths', () => {
    const { files, skipped } = readZip(
      zip({
        'a/node_modules/x/index.js': strToU8('x'),
        'a/.git/config': strToU8('x'),
        '../evil.js': strToU8('x'),
        'a/ok.js': strToU8('x'),
      }),
    );
    expect([...files.keys()]).toEqual(['a/ok.js']);
    expect(skipped).toBe(3);
  });

  it('refuses archives that expand beyond the size limit (zip bomb)', () => {
    const big = new Uint8Array(200_000); // compresses to almost nothing
    expect(() =>
      readZip(zip({ 'a.txt': big, 'b.txt': big }), {
        maxEntries: 100,
        maxFiles: 10,
        maxFileBytes: 300_000,
        maxTotalBytes: 300_000,
      }),
    ).toThrow(ZipError);
  });

  it('refuses archives with too many source files or entries', () => {
    const entries: Zippable = {};
    for (let i = 0; i < 20; i += 1) entries[`f${i}.txt`] = strToU8('x');
    const limits = { maxEntries: 100, maxFiles: 10, maxFileBytes: 1000, maxTotalBytes: 10_000 };
    expect(() => readZip(zip(entries), limits)).toThrow(/more than 10 source files/);
    expect(() => readZip(zip(entries), { ...limits, maxEntries: 15, maxFiles: 100 })).toThrow(
      /more than 15 entries/,
    );
  });

  it('only counts kept files: a big node_modules does not hit the source-file limit', () => {
    const entries: Zippable = { 'a/index.js': strToU8('x'), 'a/package-lock.json': strToU8('{}') };
    for (let i = 0; i < 50; i += 1) entries[`a/node_modules/p${i}/index.js`] = strToU8('x');
    const { files, skipped } = readZip(zip(entries), {
      maxEntries: 1000,
      maxFiles: 5,
      maxFileBytes: 1000,
      maxTotalBytes: 10_000,
    });
    // Every entry sits under a/, so it is stripped like a GitHub wrapper folder.
    expect([...files.keys()]).toEqual(['index.js']);
    expect(skipped).toBe(51);
  });

  it('rejects something that is not a zip', () => {
    expect(() => readZip(strToU8('definitely not a zip'))).toThrow('not a readable .zip file');
  });
});

describe('module mode (one application, no separate services)', () => {
  // A small Next.js-style app: alias imports, a lazy import, an SDK, tooling to ignore.
  const app: RepoFiles = new Map([
    ['package.json', '{"name":"shop","dependencies":{"@supabase/supabase-js":"2","stripe":"14"}}'],
    [
      'tsconfig.json',
      '{ // comments are allowed\n "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
    ],
    [
      'src/lib/db.ts',
      "import { createClient } from '@supabase/supabase-js';\nexport const db = createClient('u', 'k');",
    ],
    [
      'src/lib/pay.ts',
      "import Stripe from 'stripe';\nimport { db } from './db';\nexport const pay = () => db;",
    ],
    [
      'src/app/checkout/page.tsx',
      "import { pay } from '@/lib/pay';\nimport {\n  Button,\n} from '@/components/ui/button';\nexport default pay;",
    ],
    [
      'src/app/dashboard/page.tsx',
      "import { db } from '@/lib/db';\nconst Chart = await import('@/components/charts');\nexport default db;",
    ],
    ['src/components/ui/button.tsx', 'export const Button = 1;'],
    ['src/components/charts/index.tsx', "import { db } from '../../lib/db';\nexport default db;"],
    ['src/app/checkout/page.test.tsx', "import { db } from '@/lib/db';"],
    ['tools/package.json', '{"name":"not-a-service"}'],
    ['.claude/skills/x/package.json', '{}'],
    ['__MACOSX/._package.json', 'junk'],
  ]);
  const result = discover(app);
  const edgeList = result.dataset.dependencies.map(
    (d) => `${d.consumerId}->${d.providerId} ${d.contractType} ${d.strength}`,
  );

  it('switches to module mode and says why', () => {
    expect(result.mode).toBe('modules');
    expect(result.warnings[0]).toMatch(/no separate services found.*mapped its modules/);
  });

  it('maps modules, resolving the @/ alias, relative paths and index files', () => {
    expect(result.dataset.components.map((c) => c.id)).toEqual([
      'app.checkout',
      'app.dashboard',
      'components.charts',
      'components.ui',
      'ext.payments-provider',
      'ext.supabase',
      'lib',
    ]);
    expect(edgeList).toEqual([
      'app.checkout->components.ui API Hard',
      'app.checkout->lib API Hard',
      'app.dashboard->components.charts API Soft', // lazy import()
      'app.dashboard->lib API Hard',
      'components.charts->lib API Hard',
      'lib->ext.payments-provider API Hard',
      'lib->ext.supabase Data Hard', // a database SDK → Data contract
    ]);
  });

  it('ranks shared modules as critical by fan-in', () => {
    const tier = (id: string) => result.dataset.components.find((c) => c.id === id)?.criticality;
    expect(tier('lib')).toBe('Tier 1'); // imported by 3 modules
    expect(tier('components.ui')).toBe('Tier 2');
  });

  it('feeds the engine: a change to lib reaches every page that imports it', () => {
    const graph = buildGraph(result.dataset);
    const hit = analyzeChange(graph, { componentId: 'lib', changeType: 'API incompatible' });
    expect(hit.map((r) => `${r.componentId}:${r.risk}`)).toEqual([
      'app.checkout:High',
      'app.dashboard:High',
      'components.charts:High',
    ]);
    expect(findDatasetProblems(result.dataset)).toEqual([]);
  });

  it('resolves Python package and relative imports', () => {
    const py = discover(
      new Map([
        ['requirements.txt', 'django'],
        [
          'shop/orders/views.py',
          'from ..billing.charges import charge\nfrom shop.catalog import models\n',
        ],
        ['shop/billing/charges.py', 'import redis\n'],
        ['shop/catalog/models.py', 'from django.db import models\n'],
      ]),
    );
    expect(
      py.dataset.dependencies.map((d) => `${d.consumerId}->${d.providerId} ${d.contractType}`),
    ).toEqual([
      'shop.billing->ext.redis Data',
      'shop.catalog->ext.database Data',
      'shop.orders->shop.billing API',
      'shop.orders->shop.catalog API',
    ]);
  });

  it('treats nested manifests as services only in a declared monorepo', () => {
    const repo = (extra: [string, string][]): RepoFiles =>
      new Map([
        ['package.json', '{"name":"root"}'],
        ['apps/web/package.json', '{"name":"web"}'],
        ['apps/web/index.js', "await fetch('http://api:80/')"],
        ['apps/api/package.json', '{"name":"api"}'],
        ...extra,
      ]);
    expect(discover(repo([])).mode).toBe('modules');
    expect(discover(repo([['pnpm-workspace.yaml', 'packages: [apps/*]']])).mode).toBe('services');
  });
});
