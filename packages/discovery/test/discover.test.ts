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
        maxFiles: 10,
        maxFileBytes: 300_000,
        maxTotalBytes: 300_000,
      }),
    ).toThrow(ZipError);
  });

  it('refuses archives with too many files', () => {
    const entries: Zippable = {};
    for (let i = 0; i < 20; i += 1) entries[`f${i}.txt`] = strToU8('x');
    expect(() =>
      readZip(zip(entries), { maxFiles: 10, maxFileBytes: 1000, maxTotalBytes: 10_000 }),
    ).toThrow(/more than 10 files/);
  });

  it('rejects something that is not a zip', () => {
    expect(() => readZip(strToU8('definitely not a zip'))).toThrow('not a readable .zip file');
  });
});
